// Deleting a picture or a chat: what goes from the disk, and what has to stay.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { TestServer, addAccount, openTestDb, removeDir, tempDir, until, type Visitor } from "./server";

describe("deleting pictures", () => {
  const dir = tempDir();
  const holdFiles = path.join(dir, "hold-files");
  let server: TestServer;
  let db: DatabaseSync;
  let ana: Visitor;
  before(async () => {
    // A database from before pictures could be deleted.
    db = openTestDb(dir);
    db.exec("ALTER TABLE artifacts DROP COLUMN deleted_at");
    await addAccount(db, "ana");
    await addAccount(db, "ben");
    server = await TestServer.start(dir, { FREE_PHOTOS_USD: "5", FAKE_HOLD_FILES: holdFiles });
    ana = await server.signedIn("ana");
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  const files = () => ["media", "uploads"].flatMap((d) => fs.readdirSync(path.join(dir, d)).map((f) => `${d}/${f}`)).sort();
  const listed = async (v: Visitor) =>
    ((await (await v.send("GET", "/api/images")).json()).images as { id: string }[]).map((i) => i.id);
  const remove = (v: Visitor, id: string) => v.send("DELETE", `/api/media/${id}`);
  /** Makes one picture and waits until its file is saved. */
  const make = async (v: Visitor, extra: Record<string, unknown> = {}) => {
    const { conversationId: chat } = await (await v.chat("a cup", extra)).json();
    const turn = await v.settled(chat, "completed");
    const id = (turn.snapshot as { artifacts: { id: string }[] }).artifacts[0].id;
    await until("the file to be saved", () => files().some((f) => f.includes(id)));
    return { chat, id };
  };

  it("removes the file and every way to reach it, and nothing else", async () => {
    const kept = await make(ana);
    const { chat, id } = await make(ana);
    const edit = await make(ana, { conversationId: chat, artifactRefs: [id] });
    const earlier = files();
    assert.equal((await remove(ana, id)).status, 200);

    assert.deepEqual(files(), earlier.filter((f) => !f.includes(id)));
    assert.equal(earlier.length - files().length, 1);
    for (const url of [`/api/media/${id}`, `/api/media/${id}?download=1`]) {
      assert.equal((await ana.send("GET", url, undefined, { "if-none-match": `"${id}"` })).status, 404);
    }
    assert.deepEqual(await listed(ana), [edit.id, kept.id]);
    const dto = await ana.conversation(chat);
    assert.equal(dto.turns.length, 2);
    assert.deepEqual(dto.deletedPictures, [id]);
    assert.deepEqual((await ana.conversation(kept.chat)).deletedPictures, []);
    const row = db.prepare("SELECT local_path, remote_url FROM artifacts WHERE fal_artifact_id = ?").get(id)!;
    assert.deepEqual({ ...row }, { local_path: null, remote_url: null });
    assert.equal((await ana.chat("again", { conversationId: chat, artifactRefs: [id] })).status, 400);
    assert.equal((await remove(ana, id)).status, 404);

    // The chat goes on, and its thumbnail is one that's left.
    await make(ana, { conversationId: chat });
    const chats = await (await ana.send("GET", "/api/conversations")).json();
    assert.ok(chats.every((c: { thumbnailUrl: string }) => !c.thumbnailUrl.includes(id)));
  });

  it("does nothing for someone else, or for an added photo", async () => {
    const { id } = await make(ana);
    const { attachmentId } = await (await ana.upload()).json();
    const earlier = files();
    for (const v of [await server.signedIn("ben"), server.visitor()]) assert.equal((await remove(v, id)).status, 404);
    assert.equal((await remove(ana, attachmentId)).status, 404);
    assert.equal((await remove(ana, "..%2F..%2Fapp.db")).status, 404);
    assert.deepEqual(files(), earlier);
    assert.equal((await ana.send("GET", `/api/media/${id}`)).status, 200);
  });

  it("leaves no file behind when a picture is deleted while it's being saved", async () => {
    const earlier = files();
    fs.writeFileSync(holdFiles, "");
    const { conversationId } = await (await ana.chat("a cup")).json();
    const turn = await ana.settled(conversationId, "completed");
    const id = (turn.snapshot as { artifacts: { id: string }[] }).artifacts[0].id;
    assert.equal((await remove(ana, id)).status, 200);
    fs.rmSync(holdFiles);
    await new Promise((r) => setTimeout(r, 1000));
    assert.deepEqual(files(), earlier);
    assert.ok(!(await listed(ana)).includes(id));
  });

  it("never removes a file outside the picture folders", async () => {
    const { id } = await make(ana);
    db.prepare("UPDATE artifacts SET local_path = '../app.db' WHERE fal_artifact_id = ?").run(id);
    await remove(ana, id);
    db.prepare("UPDATE artifacts SET local_path = 'app.db', deleted_at = NULL WHERE fal_artifact_id = ?").run(id);
    await remove(ana, id);
    assert.ok(fs.existsSync(path.join(dir, "app.db")));
  });

  it("deletes a chat with its pictures and the photos added to it", async () => {
    const other = await make(ana);
    const earlier = files();
    const { attachmentId } = await (await ana.upload()).json();
    const { chat, id } = await make(ana, { attachmentIds: [attachmentId] });
    assert.equal(files().length, earlier.length + 2);
    assert.equal((await ana.send("DELETE", `/api/conversations/${chat}`)).status, 200);
    assert.deepEqual(files(), earlier);
    for (const gone of [id, attachmentId]) assert.equal((await ana.send("GET", `/api/media/${gone}`)).status, 404);
    assert.equal((await ana.send("GET", `/api/media/${other.id}`)).status, 200);
  });

  it("doesn't give a visitor another free photo, and still moves the chat when they sign in", async () => {
    const v = server.visitor("9.0.0.3");
    const { chat, id } = await make(v);
    assert.equal((await remove(v, id)).status, 200);
    assert.equal((await v.config()).freePhoto, "used");
    assert.equal((await v.chat("another")).status, 403);
    // Even a day later, this chat can't be used to edit the picture the agent still remembers.
    db.prepare("UPDATE free_photos SET created_at = created_at - 90000000").run();
    assert.equal((await v.chat("make it red", { conversationId: chat })).status, 403);
    await v.signIn("ana");
    assert.deepEqual((await v.conversation(chat)).deletedPictures, [id]);
  });
});
