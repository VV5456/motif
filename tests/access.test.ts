// Who can reach what. Every API action is tried signed out, as the wrong person and as the owner.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { setPassword } from "../lib/db/accounts";
import { hashPassword } from "../lib/auth/password";
import { PNG, TestServer, addAccount, openTestDb, removeDir, tempDir, type Visitor } from "./server";

/** What one user owns. */
interface Things {
  chat: string;
  run: string;
  question: string;
  askChat: string;
  askRun: string;
  image: string;
  upload: string;
}

type Expect = "own-list" | "not-found" | "own-account" | "open";
interface Action {
  /** What someone else gets. "own-list" and "own-account" only ever show the caller's own data. */
  others: Expect;
  send: (v: Visitor, t: Things) => Promise<Response>;
}

/** Every action in app/api. A route without an entry here fails the first test. */
const ACTIONS: Record<string, Action> = {
  "POST /api/auth/login": { others: "open", send: (v) => v.send("POST", "/api/auth/login", {}) },
  "POST /api/auth/logout": { others: "own-account", send: (v) => v.send("POST", "/api/auth/logout") },
  "GET /api/config": { others: "own-account", send: (v) => v.send("GET", "/api/config") },
  "GET /api/conversations": { others: "own-list", send: (v) => v.send("GET", "/api/conversations") },
  "POST /api/uploads": { others: "own-account", send: (v) => v.upload() },
  "GET /api/conversations/[id]": {
    others: "not-found",
    send: (v, t) => v.send("GET", `/api/conversations/${t.chat}`),
  },
  "GET /api/media/[id]": { others: "not-found", send: (v, t) => v.send("GET", `/api/media/${t.image}`) },
  "GET /api/responses/[id]/cost": {
    others: "not-found",
    send: (v, t) => v.send("GET", `/api/responses/${t.run}/cost`),
  },
  "GET /api/responses/[id]/stream": {
    others: "not-found",
    send: (v, t) => v.send("GET", `/api/responses/${t.run}/stream`),
  },
  "POST /api/responses/[id]/answer": {
    others: "not-found",
    send: (v, t) =>
      v.send("POST", `/api/responses/${t.askRun}/answer`, {
        inputRequestId: t.question,
        answer: { kind: "approval", decision: "approve" },
        idempotencyKey: crypto.randomUUID(),
      }),
  },
  "POST /api/responses/[id]/cancel": {
    others: "not-found",
    send: (v, t) => v.send("POST", `/api/responses/${t.askRun}/cancel`),
  },
  "POST /api/chat": { others: "not-found", send: (v, t) => v.chat("make it red", { conversationId: t.chat }) },
  "PATCH /api/conversations/[id]": {
    others: "not-found",
    send: (v, t) => v.send("PATCH", `/api/conversations/${t.chat}`, { title: "Renamed" }),
  },
  "DELETE /api/conversations/[id]": {
    others: "not-found",
    send: (v, t) => v.send("DELETE", `/api/conversations/${t.askChat}`),
  },
};

function actionsInCode(): string[] {
  const api = path.resolve(import.meta.dirname, "../app/api");
  return (fs.readdirSync(api, { recursive: true }) as string[])
    .filter((file) => path.basename(file).startsWith("route."))
    .flatMap((file) => {
      const url = `/api/${path.dirname(file).replaceAll("\\", "/")}`;
      const code = fs.readFileSync(path.join(api, file), "utf8");
      const found = [...code.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b/g)];
      assert.ok(found.length > 0, `No actions found in ${file}`);
      return found.map((m) => `${m[1]} ${url}`);
    });
}

describe("access", () => {
  const dir = tempDir();
  let server: TestServer;
  let db: DatabaseSync;
  let ana: Visitor;
  let ben: Visitor;
  let things: Things;
  let guestChat = "";

  before(async () => {
    server = await TestServer.start(dir);
    db = openTestDb(dir);
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  it("has a test for every API action", () => {
    assert.deepEqual(actionsInCode().sort(), Object.keys(ACTIONS).sort());
  });

  it("without accounts, is open but only makes sample pictures, even with a key", async () => {
    const guest = server.visitor();
    assert.deepEqual(await (await guest.send("GET", "/api/config")).json(), { mode: "mock", username: null });
    assert.equal((await guest.send("GET", "/")).status, 200);
    const sent = await (await guest.chat("a red bicycle")).json();
    assert.equal(sent.mode, "mock");
    guestChat = sent.conversationId;
    await guest.settled(guestChat, "completed");
  });

  it("gives earlier chats to the first account only, and closes the app to visitors", async () => {
    assert.equal(await addAccount(db, "ana"), 1);
    assert.equal(await addAccount(db, "ben"), 0);
    assert.equal((await server.visitor().send("GET", "/api/conversations")).status, 401);
    ana = await server.signedIn("ana");
    ben = await server.signedIn("ben");
    const list = async (v: Visitor) => (await (await v.send("GET", "/api/conversations")).json()) as { id: string }[];
    assert.deepEqual((await list(ana)).map((c) => c.id), [guestChat]);
    assert.deepEqual(await list(ben), []);
  });

  it("sets a cookie that scripts can't read and stores no password or session code", async () => {
    const v = server.visitor();
    const res = await v.signIn("ANA");
    const cookie = res.headers.getSetCookie()[0];
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=lax/i);
    assert.doesNotMatch(cookie, /Secure/i);
    const https = await server.visitor().signIn("ana", undefined, { "x-forwarded-proto": "https" });
    assert.match(https.headers.getSetCookie()[0], /Secure/i);
    const stored = JSON.stringify([db.prepare("SELECT * FROM sessions").all(), db.prepare("SELECT * FROM users").all()]);
    assert.ok(!stored.includes(v.cookie.split("=")[1]));
    assert.ok(!stored.includes("correct horse"));
  });

  it("makes things to protect", async () => {
    const done = await (await ana.chat("a red bicycle")).json();
    assert.equal(done.mode, "live");
    const turn = await ana.settled(done.conversationId, "completed");
    const waiting = await (await ana.chat("[ask] first")).json();
    await ana.settled(waiting.conversationId, "waiting");
    const upload = await (await ana.upload()).json();
    things = {
      chat: done.conversationId,
      run: done.responseId,
      image: (turn.snapshot as { artifacts: { id: string }[] }).artifacts[0].id,
      askChat: waiting.conversationId,
      askRun: waiting.responseId,
      question: waiting.snapshot.pending_inputs[0].id,
      upload: upload.attachmentId,
    };
  });

  it("refuses every action when signed out or with a bad session", async () => {
    const expired = await server.signedIn("ana");
    const hash = db.prepare("SELECT token_hash FROM sessions ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!;
    db.prepare("UPDATE sessions SET expires_at = 1 WHERE token_hash = ?").run(hash.token_hash as string);
    const madeUp = server.visitor();
    madeUp.cookie = `motif_session=${"A".repeat(43)}`;
    const left = await server.signedIn("ana");
    const oldCookie = left.cookie;
    assert.equal((await left.send("POST", "/api/auth/logout")).status, 200);
    left.cookie = oldCookie;

    for (const [who, visitor] of Object.entries({ "signed out": server.visitor(), expired, madeUp, left })) {
      for (const [name, action] of Object.entries(ACTIONS)) {
        if (action.others === "open") continue;
        const res = await action.send(visitor, things);
        assert.equal(res.status, 401, `${name} while ${who}`);
        assert.equal((await res.json()).code, "signed_out", `${name} while ${who}`);
      }
      for (const page of ["/", `/c/${things.chat}`]) {
        const res = await visitor.send("GET", page);
        assert.equal(res.status, 307, `${page} while ${who}`);
        assert.equal(res.headers.get("location"), "/login");
      }
    }
  });

  it("tells another user that nothing of someone else's exists, and changes nothing", async () => {
    const snapshot = async () => JSON.stringify([await ana.conversation(things.chat), await ana.conversation(things.askChat)]);
    const earlier = await snapshot();
    for (const [name, action] of Object.entries(ACTIONS)) {
      if (action.others !== "not-found") continue;
      const res = await action.send(ben, things);
      assert.equal(res.status, 404, name);
      const text = await res.text();
      assert.ok(!text.includes("bicycle"), name);
    }
    assert.equal((await ben.send("GET", `/api/media/${things.upload}`)).status, 404);
    assert.equal((await ben.send("GET", `/api/media/${things.image}?download=1`)).status, 404);
    // The browser may still hold a copy, so its "has it changed?" question has to be refused too.
    const cached = await ben.send("GET", `/api/media/${things.image}`, undefined, { "if-none-match": `"${things.image}"` });
    assert.equal(cached.status, 404);
    assert.equal((await ben.chat("use it", { attachmentIds: [things.upload] })).status, 400);
    assert.equal((await ben.chat("use it", { artifactRefs: [things.image] })).status, 400);
    assert.deepEqual(await (await ben.send("GET", "/api/conversations")).json(), []);
    assert.equal(await snapshot(), earlier);
  });

  it("lets the owner do all of it", async () => {
    const image = await ana.send("GET", `/api/media/${things.image}`);
    assert.equal(image.headers.get("content-type"), "image/png");
    assert.match(image.headers.get("cache-control")!, /no-cache/);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), PNG);
    const again = await ana.send("GET", `/api/media/${things.image}`, undefined, { "if-none-match": `"${things.image}"` });
    assert.equal(again.status, 304);
    assert.equal((await ana.send("GET", `/api/media/${things.upload}`)).status, 200);

    for (const name of [
      "GET /api/config",
      "GET /api/conversations",
      "GET /api/conversations/[id]",
      "GET /api/responses/[id]/cost",
      "GET /api/responses/[id]/stream",
      "POST /api/uploads",
      "PATCH /api/conversations/[id]",
      "POST /api/responses/[id]/answer",
    ]) {
      const res = await ACTIONS[name].send(ana, things);
      assert.equal(res.status, 200, `${name}: ${await res.clone().text()}`);
      await res.text();
    }
    await ana.settled(things.askChat, "completed");
    const second = await (await ana.chat("[ask] again")).json();
    await ana.settled(second.conversationId, "waiting");
    const mine = { ...things, askRun: second.responseId, askChat: second.conversationId };
    assert.equal((await ACTIONS["POST /api/responses/[id]/cancel"].send(ana, mine)).status, 200);
    await ana.settled(second.conversationId, "cancelled");
    assert.equal((await ACTIONS["DELETE /api/conversations/[id]"].send(ana, mine)).status, 200);
    assert.equal((await ana.send("GET", `/api/conversations/${second.conversationId}`)).status, 404);
    assert.equal((await ACTIONS["POST /api/chat"].send(ana, things)).status, 200);
    await ana.settled(things.chat, "completed");
    assert.equal((await ana.conversation(things.chat)).conversation.title, "Renamed");
  });

  it("refuses changes sent by another website", async () => {
    const headers = { "sec-fetch-site": "cross-site" };
    for (const [method, url] of [
      ["POST", "/api/auth/login"],
      ["POST", "/api/auth/logout"],
      ["POST", "/api/chat"],
      ["POST", "/api/uploads"],
      ["PATCH", `/api/conversations/${things.chat}`],
      ["DELETE", `/api/conversations/${things.chat}`],
      ["POST", `/api/responses/${things.run}/answer`],
      ["POST", `/api/responses/${things.run}/cancel`],
    ]) {
      assert.equal((await ana.send(method, url, {}, headers)).status, 403, `${method} ${url}`);
    }
  });

  it("signs an account out everywhere when its password changes", async () => {
    const ben2 = await server.signedIn("ben");
    const id = db.prepare("SELECT id FROM users WHERE username = 'ben'").get()!.id as string;
    setPassword(db, id, await hashPassword("a different password"));
    for (const v of [ben, ben2]) assert.equal((await v.send("GET", "/api/config")).status, 401);
    assert.equal((await server.visitor().signIn("ben")).status, 401);
    assert.equal((await server.visitor().signIn("ben", "a different password")).status, 200);
    assert.equal((await ana.send("GET", "/api/config")).status, 200);
  });
});
