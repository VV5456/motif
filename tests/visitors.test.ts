// What someone can do without signing in: one free photo, inside a budget all visitors share.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { noteFor } from "../lib/agent/preferences";
import { TestServer, addAccount, openTestDb, removeDir, tempDir, until, type Visitor } from "./server";

const freeSpent = (db: DatabaseSync) =>
  db.prepare("SELECT COALESCE(SUM(COALESCE(cost_usd, held_usd)), 0) AS usd FROM spending WHERE user_id LIKE 'guest-%'").get()!
    .usd as number;
const chats = async (v: Visitor) =>
  ((await (await v.send("GET", "/api/conversations")).json()) as { id: string }[]).map((c) => c.id);
const approve = (v: Visitor, sent: { responseId: string; snapshot: { pending_inputs: { id: string }[] } }) =>
  v.send("POST", `/api/responses/${sent.responseId}/answer`, {
    inputRequestId: sent.snapshot.pending_inputs[0].id,
    answer: { kind: "approval", decision: "approve" },
    idempotencyKey: crypto.randomUUID(),
  });
/** Uses up an address's free photos, each from a new browser. */
const useUp = async (send: () => Promise<Response>) => {
  for (let i = 0; i < 5; i++) assert.equal((await send()).status, 200, `photo ${i}`);
};
const refused = async (res: Response, message: RegExp) => {
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.code, "sign_in");
  assert.match(body.error, message);
};

describe("the free photo", () => {
  const dir = tempDir();
  let server: TestServer;
  let db: DatabaseSync;
  before(async () => {
    server = await TestServer.start(dir, { FREE_PHOTOS_USD: "5" });
    db = openTestDb(dir);
    await addAccount(db, "ana", 1);
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  it("is one real picture, which can be opened and downloaded", async () => {
    const v = server.visitor("1.0.0.1");
    assert.deepEqual(await v.config(), { mode: "live", username: null, freePhoto: "available", canAddPhotos: false });
    const sent = await (await v.chat("a cup")).json();
    assert.equal(sent.mode, "live");
    const turn = await v.settled(sent.conversationId, "completed");
    const image = (turn.snapshot as { artifacts: { id: string }[] }).artifacts[0].id;
    assert.equal((await v.send("GET", `/api/media/${image}`)).status, 200);
    assert.equal((await v.send("GET", `/api/media/${image}?download=1`)).status, 200);
    assert.equal((await v.config()).freePhoto, "used");
    await refused(await v.chat("another"), /free photo has been used/);
    await refused(await v.chat("make it red", { conversationId: sent.conversationId }), /free photo has been used/);
    await refused(await v.chat("make it red", { conversationId: sent.conversationId, artifactRefs: [image] }), /Sign in to edit/);
    await refused(await v.upload(), /Sign in to add/);
    await refused(await server.visitor("1.0.0.2").upload(), /Sign in to add/);
    await refused(await server.visitor("1.0.0.2").chat("use it", { attachmentIds: ["x"] }), /Sign in to edit/);

    // A day later there's another, but not for changing this one.
    db.prepare("UPDATE free_photos SET created_at = created_at - 90000000").run();
    assert.equal((await v.config()).freePhoto, "available");
    await refused(await v.chat("make it red", { conversationId: sent.conversationId }), /Sign in to edit/);
    assert.equal((await v.chat("a bowl")).status, 200);
  });

  it("is one for each browser, wherever it connects from", async () => {
    const first = server.visitor("1.0.0.10");
    const second = server.visitor("1.0.0.10");
    assert.equal((await first.chat("a cup")).status, 200);
    assert.equal((await second.chat("a cup")).status, 200);
    await refused(await first.chat("a cup"), /photo has been used/);
    const moved = server.visitor("1.0.0.11");
    moved.visitorCookie = first.visitorCookie;
    await refused(await moved.chat("a cup"), /photo has been used/);
  });

  it("is limited to 5 for one address, counting nearby IPv6 addresses as the same", async () => {
    let host = 0;
    await useUp(() => server.visitor(`2001:db8:1:2::${++host}`).chat("a cup"));
    assert.equal((await server.visitor("2001:db8:1:2::1").config()).freePhoto, "shared");
    await refused(await server.visitor("2001:db8:1:2:ffff::9").chat("a cup"), /for this connection/);
    await refused(await server.visitor("9.9.9.9, 2001:db8:1:2::1").chat("a cup"), /for this connection/);
    assert.equal((await server.visitor("2001:db8:1:3::1").config()).freePhoto, "available");
  });

  it("can't be had more often by sending several at once", async () => {
    const statuses = async (visitors: Visitor[]) =>
      (await Promise.all(visitors.map((v) => v.chat("a cup")))).map((r) => r.status).sort();
    const newBrowsers = Array.from({ length: 7 }, () => server.visitor("1.0.0.3"));
    assert.deepEqual(await statuses(newBrowsers), [200, 200, 200, 200, 200, 403, 403]);

    const v = server.visitor("1.0.0.12");
    assert.equal((await v.chat("a cup")).status, 200);
    db.prepare("UPDATE free_photos SET created_at = created_at - 90000000").run();
    assert.deepEqual(await statuses([v, v, v]), [200, 403, 403]);
  });

  it("includes answering the agent's question", async () => {
    const v = server.visitor("1.0.0.4");
    const sent = await (await v.chat("[ask] first")).json();
    assert.equal((await approve(v, sent)).status, 200);
    await v.settled(sent.conversationId, "completed");
    assert.equal((await v.config()).freePhoto, "used");
  });

  it("isn't used up by one that failed or was stopped before anything was made", async () => {
    const v = server.visitor("1.0.0.5");
    assert.equal((await v.chat("[refuse] this")).status, 502);
    assert.equal((await v.config()).freePhoto, "available");
    const slow = await (await v.chat("[slow] one")).json();
    assert.equal((await v.config()).freePhoto, "used");
    await v.send("POST", `/api/responses/${slow.responseId}/cancel`);
    await until("it to be given back", async () => (await v.config()).freePhoto === "available");
    assert.equal((await v.chat("a cup")).status, 200);
  });

  it("asks the agent for one picture only", () => {
    const context = { hasEarlierImages: false, refMode: null, shape: null, again: false };
    assert.match(noteFor({ ...context, onlyOne: true }), /Just one new image/);
    assert.doesNotMatch(noteFor({ ...context, onlyOne: false }), /Just one new image/);
  });

  it("is private to the visitor who made it", async () => {
    const a = server.visitor("1.0.0.6");
    const b = server.visitor("1.0.0.7");
    const mine = await (await a.chat("a cup")).json();
    const turn = await a.settled(mine.conversationId, "completed");
    const image = (turn.snapshot as { artifacts: { id: string }[] }).artifacts[0].id;
    assert.equal((await b.chat("a bowl")).status, 200);
    assert.ok(!(await chats(b)).includes(mine.conversationId));
    for (const url of [`/api/conversations/${mine.conversationId}`, `/api/media/${image}`, `/api/responses/${mine.responseId}/stream`]) {
      assert.equal((await b.send("GET", url)).status, 404, url);
    }
    assert.equal((await b.send("DELETE", `/api/conversations/${mine.conversationId}`)).status, 404);
  });

  it("moves into the account they sign in to, but not onto its bill", async () => {
    const v = server.visitor("1.0.0.8");
    const sent = await (await v.chat("a cup")).json();
    const turn = await v.settled(sent.conversationId, "completed");
    const image = (turn.snapshot as { artifacts: { id: string }[] }).artifacts[0].id;
    await until("the picture to be saved", () =>
      !!db.prepare("SELECT local_path FROM artifacts WHERE fal_artifact_id = ?").get(image)!.local_path);
    assert.equal((await v.signIn("ana")).status, 200);
    assert.deepEqual(await chats(v), [sent.conversationId]);
    assert.equal((await v.send("GET", `/api/media/${image}`)).status, 200);
    assert.equal(v.visitorCookie, "");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM spending WHERE user_id NOT LIKE 'guest-%'").get()!.n, 0);
    // It's a chat like any other now, so it can be edited.
    assert.equal((await v.chat("make it red", { conversationId: sent.conversationId })).status, 200);
    await v.settled(sent.conversationId, "completed");
    // It still counts towards the 5 for this address.
    await v.send("POST", "/api/auth/logout");
    for (let i = 0; i < 4; i++) assert.equal((await server.visitor("1.0.0.8").chat("a cup")).status, 200);
    assert.equal((await v.config()).freePhoto, "shared");
  });

  it("moves after it has finished, if they sign in while it's being made", async () => {
    const v = server.visitor("1.0.0.9");
    const sent = await (await v.chat("[slow] one")).json();
    assert.equal((await v.signIn("ana")).status, 200);
    assert.ok(!(await chats(v)).includes(sent.conversationId));
    const before = server.visitor("1.0.0.9");
    before.visitorCookie = v.visitorCookie;
    await before.send("POST", `/api/responses/${sent.responseId}/cancel`);
    await before.settled(sent.conversationId, "cancelled");
    assert.ok((await chats(v)).includes(sent.conversationId));
  });
});

describe("a host with its own header for the visitor's address", () => {
  const dir = tempDir();
  let server: TestServer;
  let db: DatabaseSync;
  before(async () => {
    server = await TestServer.start(dir, { FREE_PHOTOS_USD: "5", CLIENT_IP_HEADER: "X-Real-IP" });
    db = openTestDb(dir);
    await addAccount(db, "ana");
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });
  /** `forwarded` is the usual header, which here could say anything. */
  const chat = (real: string | null, forwarded: string) =>
    server.visitor(forwarded).send("POST", "/api/chat", { text: "a cup" }, real ? { "x-real-ip": real } : {});

  it("counts free photos by it, whatever the usual header says", async () => {
    let made = 0;
    await useUp(() => chat("4.0.0.1", `10.0.0.${++made}`));
    await refused(await chat("4.0.0.1", "10.0.0.9"), /for this connection/);
    assert.equal((await chat("4.0.0.2", "10.0.0.1")).status, 200);
  });

  it("doesn't fall back to the usual header when its own is missing", async () => {
    let made = 0;
    await useUp(() => chat(null, `10.0.2.${++made}`));
    await refused(await chat(null, "10.0.2.9"), /for this connection/);
  });

  it("counts wrong passwords by it too", async () => {
    const signIn = (real: string, forwarded: string, password?: string) =>
      server.visitor(forwarded).signIn("ana", password, { "x-real-ip": real });
    for (let i = 0; i < 5; i++) assert.equal((await signIn("5.0.0.1", `10.0.1.${i}`, "wrong")).status, 401);
    assert.equal((await signIn("5.0.0.1", "10.0.1.9")).status, 429);
    assert.equal((await signIn("5.0.0.2", "10.0.1.0")).status, 200);
  });
});

describe("the free photo budget", () => {
  const dir = tempDir();
  const unpriced = path.join(dir, "unpriced");
  let server: TestServer;
  let db: DatabaseSync;
  let next = 0;
  const visitor = () => server.visitor(`2.0.0.${++next}`);
  before(async () => {
    // $0.05 a picture and $0.07 held, so three fit and a fourth doesn't.
    server = await TestServer.start(dir, { FREE_PHOTOS_USD: "0.18", FAKE_UNPRICED_FLAG: unpriced });
    db = openTestDb(dir);
    await addAccount(db, "ana");
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  it("lets go of money held for a question nobody answered", async () => {
    const v = visitor();
    const w = visitor();
    const left = await (await v.chat("[ask] first")).json();
    assert.equal((await w.chat("[ask] first")).status, 200);
    assert.equal((await visitor().config()).freePhoto, "gone");
    db.prepare("UPDATE spending SET created_at = created_at - 4000000").run();
    assert.equal((await visitor().config()).freePhoto, "available");
    // Coming back to it holds the money again.
    assert.equal((await approve(v, left)).status, 200);
    await v.settled(left.conversationId, "completed");
    db.prepare("DELETE FROM spending").run();
  });

  it("is shared by all visitors, waits for prices, and never stops accounts", async () => {
    fs.writeFileSync(unpriced, "");
    for (let i = 0; i < 2; i++) {
      const v = visitor();
      const sent = await (await v.chat("a cup")).json();
      await v.settled(sent.conversationId, "completed");
    }
    await until("both to be recorded", () =>
      db.prepare("SELECT COUNT(*) AS n FROM spending WHERE finished_at IS NOT NULL").get()!.n === 2);
    await refused(await visitor().chat("a cup"), /have run out/);
    fs.rmSync(unpriced);
    // Prices are in, for other visitors' photos too.
    const third = visitor();
    const sent = await (await third.chat("a cup")).json();
    await third.settled(sent.conversationId, "completed");
    await until("the price", () => Math.abs(freeSpent(db) - 0.15) < 1e-6);
    assert.equal((await visitor().config()).freePhoto, "gone");
    await refused(await visitor().chat("a cup"), /have run out/);
    assert.equal((await (await server.signedIn("ana")).chat("a cup")).status, 200);
  });
});

describe("visitors while pictures are samples", () => {
  const dir = tempDir();
  let server: TestServer;
  let db: DatabaseSync;
  before(async () => {
    server = await TestServer.start(dir, { FAL_KEY: "" });
    db = openTestDb(dir);
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  it("can try everything on a copy with no key and no accounts", async () => {
    const v = server.visitor("3.0.0.1");
    assert.deepEqual(await v.config(), { mode: "mock", username: null, freePhoto: null, canAddPhotos: true });
    const photo = await (await v.upload()).json();
    const sent = await (await v.chat("make it red", { attachmentIds: [photo.attachmentId] })).json();
    assert.equal(sent.mode, "mock");
    await v.settled(sent.conversationId, "completed");
    const more = await v.chat("a cup");
    assert.equal(more.status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM free_photos").get()!.n, 0);
  });

  it("can make more than one once there are accounts, but not add photos", async () => {
    await addAccount(db, "ana");
    const v = server.visitor("3.0.0.2");
    assert.equal((await v.config()).canAddPhotos, false);
    await refused(await v.upload(), /Sign in to add/);
    for (let i = 0; i < 2; i++) assert.equal((await v.chat("a cup")).status, 200);
  });
});
