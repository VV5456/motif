/**
 * Creates and manages accounts. There is no sign-up page, so this is the only way in.
 *
 *   npm run account                           lists the accounts and what they have spent
 *   npm run account add <username> <limit>    creates one, and asks for its password
 *   npm run account password <username>       sets a new password and signs it out everywhere
 *   npm run account limit <username> <limit>  changes what it can spend
 *
 * <limit> is in US dollars for as long as the account exists, or "none".
 */
import { hashPassword, MIN_PASSWORD } from "../lib/auth/password";
import { addUser, findUser, listUsers, setPassword } from "../lib/db/accounts";
import { freeSpentUsd } from "../lib/db/guests";
import { openDatabase } from "../lib/db/open";
import { setSpendLimit, spentUsd } from "../lib/db/spending";

const USAGE = `Usage:
  npm run account
  npm run account add <username> <limit>
  npm run account password <username>
  npm run account limit <username> <limit>

<limit> is in US dollars, such as 1, or "none".`;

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

const limitText = (usd: number | null) => (usd === null ? "no spending limit" : `a $${usd.toFixed(2)} limit`);

/** Always asked for, so an account never gets unlimited spending by accident. */
function parseLimit(text: string | undefined): number | null {
  if (text === "none") return null;
  const usd = Number(text?.replace(/^\$/, "") || NaN);
  if (!Number.isFinite(usd) || usd < 0) throw new Problem('Give a limit in dollars, such as 1, or "none".');
  return usd;
}

async function main() {
  const [command = "list", username, limit] = process.argv.slice(2);
  const db = openDatabase();
  const existing = () => {
    const user = username ? findUser(db, username) : undefined;
    if (!user) throw new Problem(username ? `There's no account called ${username}.` : USAGE);
    return user;
  };

  if (command === "list") {
    const users = listUsers(db);
    if (users.length === 0) console.log("No accounts yet.");
    for (const u of users) {
      console.log(`${u.username}: spent $${spentUsd(db, u.id).toFixed(3)}, ${limitText(u.spend_limit_usd)}`);
    }
    console.log(`Free photos for visitors: spent $${freeSpentUsd(db).toFixed(3)} in total`);
  } else if (command === "add") {
    if (!username || !/^[\w.@-]{2,50}$/.test(username)) {
      throw new Problem("Pick a username of 2 to 50 letters, numbers, dots, dashes or underscores.");
    }
    if (findUser(db, username)) throw new Problem(`${username} already exists.`);
    const spendLimitUsd = parseLimit(limit);
    const chats = addUser(db, { username, passwordHash: await askPassword(), spendLimitUsd });
    console.log(`Created ${username} with ${limitText(spendLimitUsd)}.${chats ? ` It now owns the ${chats} chats made before there were accounts.` : ""}`);
  } else if (command === "password") {
    const user = existing();
    setPassword(db, user.id, await askPassword());
    console.log(`Changed the password for ${user.username} and signed it out everywhere.`);
  } else if (command === "limit") {
    const user = existing();
    const usd = parseLimit(limit);
    setSpendLimit(db, user.id, usd);
    console.log(`${user.username} now has ${limitText(usd)}.`);
  } else {
    throw new Problem(USAGE);
  }
}

main().catch((err) => {
  console.error(err instanceof Problem ? err.message : err);
  process.exitCode = 1;
});
