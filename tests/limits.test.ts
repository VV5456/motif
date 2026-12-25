// Rate limits, spending limits, and what happens when the fal key stops working.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { countFreeTry } from "../lib/rate-limit";
import { TestServer, addAccount, openTestDb, removeDir, tempDir, until, type Visitor } from "./server";

const spent = (db: DatabaseSync, username: string) =>
  db
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(cost_usd, held_usd)), 0) AS usd FROM spending
         WHERE user_id = (SELECT id FROM users WHERE username = ?)`,
    )
    .get(username)!.usd as number;
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `expected about ${expected}, got ${actual}`);

const answer = (v: Visitor, sent: { responseId: string; snapshot: { pending_inputs: { id: string }[] } }, decision: string) =>
  v.send("POST", `/api/responses/${sent.responseId}/answer`, {
    inputRequestId: sent.snapshot.pending_inputs[0].id,
    answer: { kind: "approval", decision },
    idempotencyKey: crypto.randomUUID(),
  });

describe("rate limits", () => {
  const dir = tempDir();
  let server: TestServer;
  let db: DatabaseSync;
  before(async () => {
    server = await TestServer.start(dir);
    db = openTestDb(dir);
    for (const name of ["ana", "ben", "cat", "dan"]) await addAccount(db, name);
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  it("stops password guessing after 5 wrong tries, for that username and address only", async () => {
    const from = (address: string) => ({ "x-forwarded-for": address });
    const v = server.visitor();
    for (let i = 0; i < 5; i++) assert.equal((await v.signIn("ana", "wrong", from("1.1.1.1"))).status, 401);
    const blocked = await v.signIn("ana", undefined, from("1.1.1.1"));
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).error, /Try again in 15 minutes/);
    // Adding made-up addresses in front doesn't get around it.
    assert.equal((await v.signIn("ana", undefined, from("9.9.9.9, 1.1.1.1"))).status, 429);
    assert.equal((await v.signIn("ben", undefined, from("1.1.1.1"))).status, 200);
    assert.equal((await v.signIn("ana", undefined, from("2.2.2.2"))).status, 200);
    const unknown = await v.signIn("nobody", "wrong", from("3.3.3.3"));
    assert.equal((await unknown.json()).error, "That username or password isn't right.");
  });

  it("forgets wrong tries after a right one", async () => {
    const v = server.visitor();
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 4; i++) assert.equal((await v.signIn("dan", "wrong")).status, 401);
      assert.equal((await v.signIn("dan")).status, 200);
    }
  });

  it("allows 3 runs at once per account, and Stop frees one", async () => {
    const ben = await server.signedIn("ben");
    const cat = await server.signedIn("cat");
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await (await ben.chat("[slow] one")).json());
    const refused = await ben.chat("[slow] one");
    assert.equal(refused.status, 429);
    assert.match((await refused.json()).error, /already have 3/);
    assert.equal((await cat.chat("a cup")).status, 200);
    assert.equal((await ben.send("POST", `/api/responses/${runs[0].responseId}/cancel`)).status, 200);
    await ben.settled(runs[0].conversationId, "cancelled");
    assert.equal((await ben.chat("[slow] one")).status, 200);
  });

  it("allows 10 messages and answers a minute, but always lets a user say no or stop", async () => {
    const dan = await server.signedIn("dan");
    const waiting = [];
    for (let i = 0; i < 4; i++) waiting.push(await (await dan.chat("[ask] first")).json());
    assert.equal((await answer(dan, waiting[0], "approve")).status, 200);
    for (let i = 0; i < 5; i++) assert.equal((await dan.chat("[ask] first")).status, 200, `message ${i}`);
    const slow = await dan.chat("[ask] first");
    assert.equal(slow.status, 429);
    assert.ok(Number(slow.headers.get("retry-after")) > 0);
    assert.equal((await answer(dan, waiting[1], "approve")).status, 429);
    assert.equal((await answer(dan, waiting[2], "reject")).status, 200);
    assert.equal((await dan.send("POST", `/api/responses/${waiting[3].responseId}/cancel`)).status, 200);
  });

  it("allows 15 tries at free photos a day from one address", () => {
    for (let i = 0; i < 15; i++) assert.equal(countFreeTry("1.1.1.1"), null, `try ${i}`);
    assert.ok(countFreeTry("1.1.1.1")! > 0);
    assert.equal(countFreeTry("2.2.2.2"), null);
  });

  it("allows 20 uploads a minute", async () => {
    const cat = await server.signedIn("cat");
    for (let i = 0; i < 20; i++) assert.equal((await cat.upload()).status, 200, `upload ${i}`);
    assert.equal((await cat.upload()).status, 429);
  });
});

describe("spending", () => {
  const dir = tempDir();
  const unpriced = path.join(dir, "unpriced");
  let server: TestServer;
  let db: DatabaseSync;
  before(async () => {
    server = await TestServer.start(dir, { FAKE_UNPRICED_FLAG: unpriced });
    db = openTestDb(dir);
    await addAccount(db, "owner", null);
    await addAccount(db, "small", 0.18);
    await addAccount(db, "late", 0.18);
    await addAccount(db, "asker", 0.1);
    await addAccount(db, "none", 0);
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  it("stops at the limit, and deleting chats doesn't reset it", async () => {
    const v = await server.signedIn("small");
    const chats: string[] = [];
    // $0.05 each: the third would need $0.07 set aside on top of $0.10, which still fits in $0.18.
    for (let i = 0; i < 3; i++) {
      const sent = await (await v.chat("a cup")).json();
      await v.settled(sent.conversationId, "completed");
      await until("the price", () => Math.abs(spent(db, "small") - 0.05 * (i + 1)) < 1e-6);
      chats.push(sent.conversationId);
    }
    for (const id of chats) assert.equal((await v.send("DELETE", `/api/conversations/${id}`)).status, 200);
    const refused = await v.chat("a cup");
    assert.equal(refused.status, 402);
    const body = await refused.json();
    assert.equal(body.code, "allowance");
    assert.doesNotMatch(body.error, /key|fal|\$/i);
    near(spent(db, "small"), 0.15);
    // It isn't moved to sample pictures.
    assert.equal((await (await v.send("GET", "/api/config")).json()).mode, "live");
  });

  it("has no limit for the owner, and none left for a limit of 0", async () => {
    const owner = await server.signedIn("owner");
    for (let i = 0; i < 5; i++) {
      const sent = await (await owner.chat("a cup")).json();
      await owner.settled(sent.conversationId, "completed");
    }
    assert.equal((await (await server.signedIn("none")).chat("a cup")).status, 402);
  });

  it("holds money for messages without a price, then prices them even if the chat is gone", async () => {
    const v = await server.signedIn("late");
    fs.writeFileSync(unpriced, "");
    for (let i = 0; i < 2; i++) {
      const sent = await (await v.chat("a cup")).json();
      await v.settled(sent.conversationId, "completed");
      await until("the run to be recorded", () =>
        db.prepare("SELECT COUNT(*) AS n FROM spending WHERE finished_at IS NOT NULL").get()!.n === i + 1);
      await v.send("DELETE", `/api/conversations/${sent.conversationId}`);
    }
    near(spent(db, "late"), 0.14);
    assert.equal((await v.chat("a cup")).status, 402);
    fs.rmSync(unpriced);
    // Prices are in, at $0.10 in total, so the next message fits again.
    assert.equal((await v.chat("a cup")).status, 200);
  });

  it("lets several sends at once take only what fits", async () => {
    const v = await server.signedIn("asker");
    const results = await Promise.all([v.chat("[ask] first"), v.chat("[ask] first"), v.chat("[ask] first")]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 402, 402]);
    const sent = await results.find((r) => r.status === 200)!.json();
    // Its own held money doesn't count against its answer, but going over in the meantime does.
    db.prepare("UPDATE users SET spend_limit_usd = 0.06 WHERE username = 'asker'").run();
    assert.equal((await answer(v, sent, "approve")).status, 402);
    db.prepare("UPDATE users SET spend_limit_usd = 0.07 WHERE username = 'asker'").run();
    assert.equal((await answer(v, sent, "approve")).status, 200);
    await v.settled(sent.conversationId, "completed");
  });

  it("charges nothing for a refused message or a run that was stopped first", async () => {
    const owner = await server.signedIn("owner");
    const earlier = spent(db, "owner");
    assert.equal((await owner.chat("[refuse] this")).status, 502);
    const waiting = await (await owner.chat("[ask] first")).json();
    await owner.send("POST", `/api/responses/${waiting.responseId}/cancel`);
    await owner.settled(waiting.conversationId, "cancelled");
    await until("the hold to go", () => Math.abs(spent(db, "owner") - earlier) < 1e-6);
  });
});

describe("a fal key that stops working", () => {
  const dir = tempDir();
  const log = path.join(dir, "requests.txt");
  const DEAD = "test-dead-key:test-dead-secret";
  let server: TestServer;
  let db: DatabaseSync;
  let realChat = "";
  before(async () => {
    server = await TestServer.start(dir, { FAKE_LOG: log });
    db = openTestDb(dir);
    await addAccount(db, "ana");
    await addAccount(db, "ben", 1);
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });
  const mode = async (v: Visitor) => (await (await v.send("GET", "/api/config")).json()).mode;
  const restart = async (env: Record<string, string>) => {
    await server.stop();
    server = await TestServer.start(dir, { FAKE_LOG: log, ...env });
  };

  it("doesn't switch because of one refused request", async () => {
    const ana = await server.signedIn("ana");
    const sent = await (await ana.chat("a cup")).json();
    realChat = sent.conversationId;
    await ana.settled(realChat, "completed");
    const refused = await ana.chat("[refuse] this");
    assert.equal((await refused.json()).code, "refused");
    assert.equal(await mode(ana), "live");
  });

  it("switches everyone after the first failure, and trying again gives a sample", async () => {
    await restart({ FAL_KEY: DEAD });
    const ana = await server.signedIn("ana");
    const ben = await server.signedIn("ben");
    assert.equal(await mode(ana), "live");
    const failed = await ana.chat("a cup");
    assert.equal(failed.status, 502);
    const body = await failed.json();
    assert.equal(body.code, "paused");
    assert.match(body.error, /Try again to see a sample/);
    assert.doesNotMatch(body.error, /key|fal\b|credit|billing/i);
    assert.equal(await mode(ana), "mock");
    assert.equal(await mode(ben), "mock");
    const again = await (await ana.chat("a cup", { conversationId: body.conversationId })).json();
    assert.equal(again.mode, "mock");
    await ana.settled(body.conversationId, "completed");
    near(spent(db, "ben"), 0);
  });

  it("keeps real chats and pictures, but they can't be continued", async () => {
    const ana = await server.signedIn("ana");
    const chat = await ana.conversation(realChat);
    assert.equal(chat.conversation.mode, "live");
    const image = chat.turns[0].snapshot.artifacts[0].id;
    assert.equal((await ana.send("GET", `/api/media/${image}`)).status, 200);
    const more = await ana.chat("make it red", { conversationId: realChat });
    assert.equal(more.status, 409);
    assert.equal((await more.json()).code, "wrong_mode");
  });

  it("never shows the key in the log or to users", () => {
    assert.match(server.output, /The key has stopped working/);
    assert.ok(!server.output.includes("test-dead"), server.output);
  });

  it("goes back to real pictures with a new key, and can continue the old chat", async () => {
    await restart({});
    const ana = await server.signedIn("ana");
    assert.equal(await mode(ana), "live");
    assert.equal((await (await ana.chat("make it red", { conversationId: realChat })).json()).mode, "live");
    await ana.settled(realChat, "completed");
  });

  it("also switches when credits run out during a run", async () => {
    const ana = await server.signedIn("ana");
    const sent = await (await ana.chat("[broke] half way")).json();
    const turn = await ana.settled(sent.conversationId, "failed");
    assert.doesNotMatch(String(turn.errorMessage), /key|credit|balance|billing/i);
    await until("the switch", async () => (await mode(ana)) === "mock");
  });

  it("with samples forced by us, sends nothing to fal", async () => {
    await restart({ AGENT_MODE: "mock" });
    fs.rmSync(log, { force: true });
    const ana = await server.signedIn("ana");
    const sent = await (await ana.chat("a cup")).json();
    assert.equal(sent.mode, "mock");
    await ana.settled(sent.conversationId, "completed");
    await ana.upload();
    assert.ok(!fs.existsSync(log));
  });
});

describe("a live connection", () => {
  const dir = tempDir();
  let server: TestServer;
  let db: DatabaseSync;
  before(async () => {
    server = await TestServer.start(dir);
    db = openTestDb(dir);
    await addAccount(db, "ana");
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  it("closes within 15 seconds of signing out, and the run carries on", async () => {
    const tab = await server.signedIn("ana");
    const sent = await (await tab.chat("[slow] one")).json();
    const stream = await tab.send("GET", `/api/responses/${sent.responseId}/stream`);
    const otherTab = server.visitor();
    otherTab.cookie = tab.cookie;
    assert.equal((await otherTab.send("POST", "/api/auth/logout")).status, 200);
    const start = Date.now();
    const text = await stream.text();
    assert.match(text, /event: signed_out/);
    assert.ok(Date.now() - start < 17_000);
    const back = await server.signedIn("ana");
    assert.equal((await back.conversation(sent.conversationId)).turns[0].status, "running");
  });
});
