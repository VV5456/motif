// The shape someone picks: what the agent is sent, and what's kept with the message.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { SHAPE_IDS } from "../lib/shapes";
import { TestServer, addAccount, openTestDb, removeDir, tempDir, type Visitor } from "./server";

describe("picture shapes", () => {
  const dir = tempDir();
  const sentFile = path.join(dir, "sent.jsonl");
  let server: TestServer;
  let db: DatabaseSync;
  let ana: Visitor;
  before(async () => {
    server = await TestServer.start(dir, { FAKE_SENT: sentFile });
    db = openTestDb(dir);
    await addAccount(db, "ana");
    ana = await server.signedIn("ana");
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  /** The settings and the text of the last message the agent got. */
  const lastSent = () => {
    const body = JSON.parse(fs.readFileSync(sentFile, "utf8").trim().split("\n").at(-1)!);
    const text = (body.input[0].content as { text?: string }[]).map((c) => c.text ?? "").join(" ");
    return { overrides: body.fal.generation_settings_overrides, text };
  };
  /** Sends a message, waits for it to finish and returns its chat. */
  const make = async (v: Visitor, extra: Record<string, unknown>): Promise<string> => {
    const res = await v.chat("a cup", extra);
    assert.equal(res.status, 200);
    const { conversationId } = await res.json();
    await v.settled(conversationId, "completed");
    return conversationId;
  };

  for (const shape of SHAPE_IDS) {
    it(`sends ${shape} to the agent and keeps it with the message`, async () => {
      const id = await make(ana, { shape });
      assert.deepEqual(lastSent().overrides, { preferences: { aspect_ratio: shape } });
      assert.ok(lastSent().text.includes(`I picked the ${shape} shape`));
      assert.equal((await ana.conversation(id)).turns[0].shape, shape);
    });
  }

  it("sends nothing about shape for Auto", async () => {
    for (const extra of [{}, { shape: null }]) {
      const id = await make(ana, extra);
      assert.equal(lastSent().overrides, undefined);
      assert.doesNotMatch(lastSent().text, /I picked the/);
      assert.equal((await ana.conversation(id)).turns[0].shape, null);
    }
  });

  it("applies to one message only", async () => {
    const conversationId = await make(ana, { shape: "9:16" });
    await make(ana, { conversationId });
    assert.equal(lastSent().overrides, undefined);
    const { turns } = await ana.conversation(conversationId);
    assert.deepEqual(turns.map((t: { shape: string | null }) => t.shape), ["9:16", null]);
  });

  it("refuses a shape that isn't offered, before anything is sent", async () => {
    const before = fs.readFileSync(sentFile, "utf8");
    for (const shape of ["21:9", "tall", "", 1]) assert.equal((await ana.chat("a cup", { shape })).status, 400);
    assert.equal(fs.readFileSync(sentFile, "utf8"), before);
  });

  it("works for a visitor's free photo", async () => {
    await make(server.visitor("9.0.0.1"), { shape: "16:9" });
    assert.deepEqual(lastSent().overrides, { preferences: { aspect_ratio: "16:9" } });
  });

  it("opens a message saved before shapes existed as Auto", async () => {
    const id = await make(ana, { shape: "1:1" });
    db.prepare("UPDATE turns SET input_json = json_remove(input_json, '$.shape') WHERE conversation_id = ?").run(id);
    assert.equal((await ana.conversation(id)).turns[0].shape, null);
  });
});
