// My images: which pictures are listed, in what order and how they're paged.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import type { ImageDTO, ImagesDTO } from "../lib/api-types";
import { TestServer, addAccount, openTestDb, removeDir, tempDir, type Visitor } from "./server";

describe("my images", () => {
  const dir = tempDir();
  let server: TestServer;
  let db: DatabaseSync;
  let ana: Visitor;
  before(async () => {
    server = await TestServer.start(dir, { FREE_PHOTOS_USD: "5" });
    db = openTestDb(dir);
    await addAccount(db, "ana");
    await addAccount(db, "ben");
    ana = await server.signedIn("ana");
  });
  after(async () => {
    db.close();
    await server.stop();
    removeDir(dir);
  });

  const list = async (v: Visitor, last?: ImageDTO): Promise<ImagesDTO> => {
    const query = last ? `?createdAt=${last.createdAt}&id=${last.id}` : "";
    const res = await v.send("GET", `/api/images${query}`);
    assert.equal(res.status, 200);
    return res.json();
  };
  const make = async (v: Visitor, text: string, extra = {}): Promise<string> => {
    const { conversationId } = await (await v.chat(text, extra)).json();
    await v.settled(conversationId, "completed");
    return conversationId;
  };

  it("lists pictures from every chat, newest first, and each can be opened and edited", async () => {
    assert.deepEqual(await list(ana), { images: [], more: false });
    const cup = await make(ana, "a cup");
    const bowl = await make(ana, "a bowl");
    await make(ana, "a blue cup", { conversationId: cup });
    const { images, more } = await list(ana);
    assert.equal(more, false);
    assert.deepEqual(
      images.map((i) => [i.conversationId, i.title, i.mode]),
      [
        [cup, "a cup", "live"],
        [bowl, "a bowl", "live"],
        [cup, "a cup", "live"],
      ],
    );
    assert.equal((await ana.send("GET", `/api/media/${images[1].id}`)).status, 200);
    await make(ana, "make it red", { conversationId: bowl, artifactRefs: [images[1].id] });
  });

  it("follows renamed and deleted chats", async () => {
    const id = await make(ana, "a vase");
    await ana.send("PATCH", `/api/conversations/${id}`, { title: "Vases" });
    assert.equal((await list(ana)).images[0].title, "Vases");
    await ana.send("DELETE", `/api/conversations/${id}`);
    assert.ok(!(await list(ana)).images.some((i) => i.conversationId === id));
  });

  it("pages through all of them once, even ones made at the same moment", async () => {
    const ben = await server.signedIn("ben");
    const chat = await make(ben, "a plate");
    const { turn_id } = db.prepare("SELECT turn_id FROM artifacts WHERE conversation_id = ?").get(chat)!;
    const add = db.prepare(
      `INSERT INTO artifacts (id, conversation_id, turn_id, fal_artifact_id, media_type, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (let i = 0; i < 69; i++) add.run(`row-${i}`, chat, turn_id, `art-${i}`, "image", 1000 + Math.floor(i / 20));
    add.run("row-video", chat, turn_id, "art-video", "video", 5000);

    const seen: ImageDTO[] = [];
    const sizes: number[] = [];
    for (let more = true; more; ) {
      const page = await list(ben, seen.at(-1));
      seen.push(...page.images);
      sizes.push(page.images.length);
      more = page.more;
    }
    assert.deepEqual(sizes, [30, 30, 10]);
    assert.equal(new Set(seen.map((i) => i.id)).size, 70);
    assert.ok(!seen.some((i) => i.id === "art-video"));
    const times = seen.map((i) => i.createdAt);
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
  });

  it("refuses a page it can't make sense of", async () => {
    for (const query of ["createdAt=1", "id=x", "createdAt=soon&id=x"]) {
      assert.equal((await ana.send("GET", `/api/images?${query}`)).status, 400, query);
    }
  });

  it("shows a visitor their free photo, and moves it when they sign in", async () => {
    const v = server.visitor("9.0.0.2");
    const chat = await make(v, "a spoon");
    assert.deepEqual((await list(v)).images.map((i) => i.conversationId), [chat]);
    assert.ok(!(await list(ana)).images.some((i) => i.conversationId === chat));
    await v.signIn("ana");
    assert.equal((await list(v)).images[0].conversationId, chat);
  });
});
