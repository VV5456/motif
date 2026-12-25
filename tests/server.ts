// Starts the built app on its own port with its own empty data folder.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { hashPassword } from "../lib/auth/password";
import { addUser } from "../lib/db/accounts";
import { openDatabase } from "../lib/db/open";

const ROOT = path.resolve(import.meta.dirname, "..");
export const PASSWORD = "correct horse battery";
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

export function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "motif-test-"));
}

/** Windows can hold a file for a moment after the server stops. */
export function removeDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

export function openTestDb(dir: string): DatabaseSync {
  process.env.DATA_DIR = dir;
  return openDatabase();
}

export async function addAccount(db: DatabaseSync, username: string, limit: number | null = null): Promise<number> {
  return addUser(db, { username, passwordHash: await hashPassword(PASSWORD), spendLimitUsd: limit });
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

export class TestServer {
  output = "";
  private constructor(
    readonly dir: string,
    readonly origin: string,
    private readonly child: ChildProcess,
  ) {
    const collect = (chunk: Buffer) => (this.output += chunk.toString());
    child.stdout!.on("data", collect);
    child.stderr!.on("data", collect);
  }

  static async start(dir: string, env: Record<string, string> = {}): Promise<TestServer> {
    const port = await freePort();
    const child = spawn(
      process.execPath,
      [path.join(ROOT, "node_modules/next/dist/bin/next"), "start", "-p", String(port), "-H", "127.0.0.1"],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          NODE_ENV: "production",
          NODE_OPTIONS: `--import=${pathToFileURL(path.join(ROOT, "tests/fake-fal.mjs")).href}`,
          DATA_DIR: dir,
          // Always set, so nothing is read from .env.local.
          FAL_KEY: "test-good-key:test-good-secret",
          AGENT_MODE: "auto",
          MOCK_SPEED: "0",
          MAX_UPLOAD_MB: "50",
          FAL_IMAGE_MODEL: "",
          FAL_EDIT_MODEL: "",
          FREE_PHOTOS_USD: "",
          CLIENT_IP_HEADER: "",
          ...env,
        },
      },
    );
    const server = new TestServer(dir, `http://127.0.0.1:${port}`, child);
    await until("the server to start", async () => {
      if (child.exitCode !== null) throw new Error(`The server stopped:\n${server.output}`);
      return fetch(`${server.origin}/icon.svg`).then((r) => r.ok, () => false);
    });
    return server;
  }

  stop(): Promise<void> {
    if (this.child.exitCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      this.child.once("exit", () => resolve());
      this.child.kill();
    });
  }

  /** A browser with its own cookies. `address` is where it connects from. */
  visitor(address?: string): Visitor {
    return new Visitor(this.origin, address);
  }

  async signedIn(username: string): Promise<Visitor> {
    const visitor = this.visitor();
    const res = await visitor.signIn(username);
    if (res.status !== 200) throw new Error(`Couldn't sign in as ${username}: ${res.status}`);
    visitor.account = username;
    return visitor;
  }
}

export class Visitor {
  /** The session cookie. */
  cookie = "";
  /** The cookie of someone who hasn't signed in. */
  visitorCookie = "";
  /** The account the page was opened with, which the app's own pages send along. */
  account: string | null = null;
  constructor(
    readonly origin: string,
    readonly address?: string,
  ) {}

  async send(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const isForm = body instanceof FormData;
    const res = await fetch(this.origin + url, {
      method,
      redirect: "manual",
      headers: {
        cookie: [this.cookie, this.visitorCookie].filter(Boolean).join("; "),
        ...(this.address ? { "x-forwarded-for": this.address } : {}),
        ...(this.account ? { "x-motif-signed-in": this.account } : {}),
        ...(body !== undefined && !isForm ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    for (const set of res.headers.getSetCookie()) {
      const cookie = set.split(";")[0];
      const kept = cookie.endsWith("=") ? "" : cookie;
      if (cookie.startsWith("motif_session=")) this.cookie = kept;
      if (cookie.startsWith("motif_visitor=")) this.visitorCookie = kept;
    }
    return res;
  }

  signIn(username: string, password = PASSWORD, headers?: Record<string, string>) {
    return this.send("POST", "/api/auth/login", { username, password }, headers);
  }

  async config() {
    return (await this.send("GET", "/api/config")).json();
  }

  chat(text: string, extra: Record<string, unknown> = {}) {
    return this.send("POST", "/api/chat", { text, ...extra });
  }

  upload() {
    const form = new FormData();
    form.append("file", new File([PNG], "photo.png", { type: "image/png" }));
    return this.send("POST", "/api/uploads", form);
  }

  async conversation(id: string) {
    return (await this.send("GET", `/api/conversations/${id}`)).json();
  }

  /** Waits for the newest message in a chat to reach one of these states. */
  async settled(conversationId: string, ...states: string[]) {
    const wanted = states.length ? states : ["completed", "failed", "cancelled"];
    let turn: { status: string; [key: string]: unknown } | undefined;
    await until(`the run to be ${wanted.join(" or ")}`, async () => {
      turn = (await this.conversation(conversationId)).turns.at(-1);
      return !!turn && wanted.includes(turn.status);
    });
    return turn!;
  }
}

export async function until(what: string, done: () => Promise<boolean> | boolean, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${what}.`);
}
