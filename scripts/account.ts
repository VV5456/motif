/**
 * Creates and manages accounts. There is no sign-up page, so this is the only way in.
 *
 *   npm run account                      lists the accounts
 *   npm run account add <username>       creates one, and asks for its password
 *   npm run account password <username>  sets a new password and signs it out everywhere
 */
import { hashPassword, MIN_PASSWORD } from "../lib/auth/password";
import { addUser, findUser, listUsers, setPassword } from "../lib/db/accounts";
import { openDatabase } from "../lib/db/open";

const USAGE = `Usage:
  npm run account
  npm run account add <username>
  npm run account password <username>`;

class Problem extends Error {}

/** Reads a line without showing it, so the password stays out of the screen and the shell history. */
function readHidden(prompt: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Problem("Run this in a terminal, so it can ask for the password.");
  stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          finish();
          return resolve(value);
        }
        if (char === "\u0003") {
          finish();
          return reject(new Problem("Cancelled."));
        }
        if (char === "\b" || char === "\u007f") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.on("data", onData);
    stdin.resume();
  });
}

async function askPassword(): Promise<string> {
  const password = await readHidden(`Password (at least ${MIN_PASSWORD} characters, not shown): `);
  if (password.length < MIN_PASSWORD) throw new Problem(`Use at least ${MIN_PASSWORD} characters.`);
  if (password.length > 200) throw new Problem("Use at most 200 characters.");
  if ((await readHidden("Same password again: ")) !== password) throw new Problem("Those didn't match. Nothing was changed.");
  return hashPassword(password);
}

async function main() {
  const [command = "list", username] = process.argv.slice(2);
  const db = openDatabase();
  const existing = () => {
    const user = username ? findUser(db, username) : undefined;
    if (!user) throw new Problem(username ? `There's no account called ${username}.` : USAGE);
    return user;
  };

  if (command === "list") {
    const users = listUsers(db);
    if (users.length === 0) console.log("No accounts yet, so the app is open and makes sample pictures only.");
    for (const u of users) console.log(u.username);
  } else if (command === "add") {
    if (!username || !/^[\w.@-]{2,50}$/.test(username)) {
      throw new Problem("Pick a username of 2 to 50 letters, numbers, dots, dashes or underscores.");
    }
    if (findUser(db, username)) throw new Problem(`${username} already exists.`);
    const chats = addUser(db, { username, passwordHash: await askPassword() });
    console.log(`Created ${username}.${chats ? ` It now owns the ${chats} chats made before there were accounts.` : ""}`);
  } else if (command === "password") {
    const user = existing();
    setPassword(db, user.id, await askPassword());
    console.log(`Changed the password for ${user.username} and signed it out everywhere.`);
  } else {
    throw new Problem(USAGE);
  }
}

main().catch((err) => {
  console.error(err instanceof Problem ? err.message : err);
  process.exitCode = 1;
});
