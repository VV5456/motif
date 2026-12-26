# Motif: an AI creative agent

A chat app where you describe an image and an agent built on the
[fal Agent SDK](https://fal.ai/agent) makes or edits it in the conversation. It picks the
model, asks only the questions that matter, asks before spending on slow or costly work,
and keeps every result in a chat you can come back to.

## Set up

Requires **Node 22.22 or later** (it uses Node's built-in SQLite). There's no database or other
service to install.

```bash
git clone https://github.com/VV5456/motif.git
cd motif
npm install
```

## Run the app

```bash
npm run dev
```

Open http://localhost:3000. Without a fal key, a scripted agent plays realistic runs with **sample
pictures**. No credits are used, and a "Sample pictures" badge at the top says so.

### Use the real agent

```bash
cp .env.example .env.local
```

Open `.env.local` and put your key after `FAL_KEY=` (it needs Agent access). Keep the key in that file
only: git ignores it, so it never reaches GitHub. Then restart `npm run dev` and make yourself an account,
because without one you get a single free photo:

```bash
npm run account add yourname none
```

It asks for a password without showing it. `none` means no spending limit.

`AGENT_MODE=mock` forces sample pictures even when a key is set, which is useful for UI work without
spending credits. Users have no such switch. A chat stays with the engine that made it: you can
always open it, but only continue it while that engine is in use.

### Accounts

There's no sign-up page. Whoever runs the server manages accounts from the terminal:

| Command | What it does |
| --- | --- |
| `npm run account` | Lists the accounts, what each has spent and its limit |
| `npm run account add <username> <limit>` | Creates one. The limit is in US dollars, or `none` |
| `npm run account password <username>` | Sets a new password and signs it out everywhere |
| `npm run account limit <username> <limit>` | Changes its spending limit |

If the database is from before accounts existed, a copy is saved next to it first. Those older chats stay
hidden until the first account is created, which takes them over.

### Without signing in

Anyone can open the home screen and make **one real photo a day**: a new image, with no edits, uploads or
Regenerate. Answering the agent's questions is part of it, and one that fails doesn't count. It's one for each
browser, and at most 5 a day for each internet address, which a home or office shares. All free photos together
can cost at most `FREE_PHOTOS_USD` ($0.25 in total, not per day), and then visitors are asked to sign in. Signing in
moves the photo into the account.

While pictures are samples there's no limit of one, because they're free.

### Other commands

| Command | What it does |
| --- | --- |
| `npm run build`, then `npm start` | Production build and server |
| `npm test` | Builds the app and tests accounts, visitors, limits, shapes, My images, deleting and the key switch (under a minute, no key needed) |
| `npm run typecheck`, `npm run lint` | TypeScript and ESLint checks |
| `npm run probe:live` | Sends one vague request with your key and saves the raw answers to `fixtures/` |

## Environment variables

Put these in `.env.local`. They're read on the server only.

**Required for the real agent:**

| Variable | Purpose |
| --- | --- |
| `FAL_KEY` | Your fal API key, with Agent access. Without it the app makes sample pictures. |

**Optional:**

| Variable | Default | Purpose |
| --- | --- | --- |
| `AGENT_MODE` | `auto` | `auto`, `mock` or `live`; auto means live only when `FAL_KEY` is set |
| `FREE_PHOTOS_USD` | `0.25` | What all free photos for visitors may cost together, in US dollars. `0` turns them off |
| `FAL_IMAGE_MODEL` | `fal-ai/flux/schnell` | Model to ask for when making new images |
| `FAL_EDIT_MODEL` | `google/nano-banana-2.1/edit` | Model to ask for when editing |
| `MOCK_SPEED` | `1` | Multiplies demo delays; `0` is instant |
| `DATA_DIR` | `./data` | SQLite file, saved pictures, uploads |
| `MAX_UPLOAD_MB` | `50` | Largest picture accepted |
| `CLIENT_IP_HEADER` | `X-Forwarded-For` | The header where your host puts the visitor's address. Set it only to one the host always fills in itself |

## Deploy

Motif needs **one server that stays on, with a disk that survives restarts**. Serverless hosts such as Vercel
don't fit, because history is a SQLite file and runs are followed in memory. These steps are for
[Railway](https://railway.com):

1. Create a project from this GitHub repo. Keep it to one replica.
2. Add a volume (a disk) to the service, mounted at `/data`.
3. Set the start command to `npm start` and the health check path to `/api/config`.
4. Add these variables:

   | Variable | Value | Why |
   | --- | --- | --- |
   | `DATA_DIR` | `/data` | Keeps accounts, chats and pictures on the volume |
   | `CLIENT_IP_HEADER` | `x-real-ip` | Where Railway puts the visitor's address |
   | `MAX_UPLOAD_MB` | `10` | Saves space on a small volume |
   | `RAILPACK_NODE_VERSION` | `22` | The Node version the app is built for |
   | `NEXT_TELEMETRY_DISABLED` | `1` | Turns off Next.js usage reports |

5. Generate a public domain and check that the app works with sample pictures.
6. Open a terminal in the running service (`railway ssh`) and create accounts with `npm run account`.
7. Add `FAL_KEY` as a variable and redeploy to make real images. Never put it in the repo.

Each deploy stops the app for a moment. The volume holds everything, so turn on its backups if your plan has them.

## Features, and where each was tested

- **Demo**: run in a real browser against the scripted agent that makes sample pictures.
- **Stand-in**: run in a real browser against a local imitation of fal's API, with no network calls
  to fal. This tests the app's side only, not what fal's agent decides.
- **Real fal**: a saved chat shows it working with a real key and paid credits. "Not confirmed" means
  no saved record shows it either way.

| Feature | Demo | Stand-in | Real fal |
| --- | --- | --- | --- |
| Make an image from a description | Yes | Yes | Yes |
| Ask when a request is missing something, with clickable answers | Yes | Yes | Yes |
| Follow-up edits ("make the cup red") in the same chat | Yes | Yes | Yes |
| Pick a shape: Square, Portrait, Story or Wide | The menu only: samples keep their shape | Yes | Yes |
| Several connected images, the later ones based on the first | Yes | Yes | Yes |
| Edit a photo you add | Yes | Yes | Yes |
| **Edit this** on a result | Yes | Yes | No |
| **Use as reference**, up to 4 images | Yes | Yes | No |
| **Regenerate** | Yes | Yes | Not confirmed |
| Ask before costly work, yes or no | No | Yes | No |
| Decline a video or photo-to-video request and offer an image | Yes | The instruction is sent | No |
| **Stop** a run | Yes | Yes | Not confirmed |
| Reload during a run and carry on | Yes | Yes | Not confirmed |
| Errors with a **Try again** button: failed run, no credits, bad key, lost connection | Yes | Yes | Not confirmed |
| Cost of each run | Example prices | Yes | Yes |
| **My images**: every picture from all your chats, with **Edit this**, **Open chat** and download | Yes | Yes | Doesn't depend on fal |
| Delete one picture, or a chat with all its pictures | Yes | Yes | Doesn't depend on fal |
| Saved chats, rename, media panel, full-size view, download | Yes | Yes | Doesn't depend on fal |
| Accounts, private chats and images, sign-out | Yes | Yes | Doesn't depend on fal |
| Spending and rate limits | Rate limits only | Yes | No |
| One free photo without signing in | No limit on samples | Yes | No |
| Sample pictures when the key stops working, real ones with a new key | Yes | Yes | No |

The browser checks also covered seven screen sizes from 320 to 1920 px wide, including a phone held
sideways, and failed on any unexpected console error. They're scripts run by hand during
development and aren't in this repo.

`npm test` covers accounts, visitors, limits, shapes, My images and deleting. It starts the built app on a temporary database, with a stand-in
for fal that blocks every other address (`tests/fake-fal.mjs`), and tries every API action signed out,
with a bad session, as another user and as the owner. An API route without a test fails it.

## What to try

The three pictures on the start screen are ideas: click one to put its prompt in the box, then
send it. Or type your own:

| Try | What happens |
| --- | --- |
| *Product shot of a ceramic coffee mug on a marble counter* | Live steps, two images side by side, cost |
| *Make a poster for my event* | Questions with clickable answers and a box to type your own, then results |
| *A coffee cup by the window in the day, then a matching one at night* | A plan, then each step in order, the second image built from the first |
| *make the cup red*, after a result | An edit of the earlier image, without picking it |
| *red version*, after a result | The agent asks whether you mean an edit or a new image |
| Pick **Story 9:16** in the message box, then send | A tall picture on the real agent. The shape stays for the next message, and **Edit this** goes back to Auto |
| Click the picture icon at the top of a chat | A side panel with every image in that chat |
| Open **My images** from the start screen or the chat list | Every picture from all your chats. **Edit this** opens its chat with the picture ready to change |
| Click any image | It opens at full size |
| Add, paste or drop a photo, then say what to change | An edit, shown next to the original |
| Click an image, then the bin icon | It asks first, then deletes the picture for good. The chat keeps its messages |
| **Edit this** on any image | The image goes into the message box, ready for a change |
| **Regenerate** under a result | Another version of the same request |
| **Use as reference** on up to 4 images | A new image guided by them; the originals stay as they are |
| Ask for a video, or to animate a photo | The agent says it only makes images for now and offers one |
| Type while it's working | Your text is kept, and you can send it when the current run is done |
| Any prompt containing the word *fail* (sample pictures) | One step fails with a readable error; **Try again** works |
| **Stop** while it's working | The run is cancelled on the agent side |

Reload mid-run and the run picks up where it was. **Your chats** (top corner) lists past
chats. They reopen with all their media, and you can rename or delete them.

## Architecture

```
Browser (React) ──HTTP + SSE──▶ Next.js API routes ──▶ AgentGateway ─┬─ MockAgent (scripted, in memory)
                                        │                            └─ LiveAgent (@fal-ai/client 1.11.0-alpha.4)
                                        └──▶ SQLite + data/media (local copies of every result)
```

- **One interface, two engines.** Routes depend only on `AgentGateway`
  (`lib/agent/gateway.ts`). Each chat keeps the engine that made it, so both can run side by side.
- **SDK shapes end to end.** Both engines emit the SDK's own `AgentResponseView`, and the
  UI renders it as is. The mock is typed against the SDK types, so if it drifts from the
  SDK, the build fails.
- **Snapshots, not deltas.** Every update is the full response. The browser keeps one only
  if its `fal.sequence_number` is higher, so late or repeated events can't move it backwards.
- **Start and stream are separate calls.** `POST /api/chat` returns a response id, and
  `GET /api/responses/:id/stream` (SSE) can be reopened any time, which is what makes
  reload-and-resume work.
- **A server-side watcher** follows each run whether or not a tab is open. It saves
  snapshots, archives media to `data/media` (fal URLs can expire) and settles per-run
  cost. The SSE route only relays.
- **The key never leaves the server.** The browser only talks to this app's API. Uploads go to fal
  storage from the server in live mode. Media is served by database id, never by path.
- **Other websites can't use the app.** Every route that changes something refuses requests sent by
  another site (`crossSiteError` in `lib/http.ts`), so a page open in the same browser can't start
  paid runs.
- **Accounts.** Passwords are salted scrypt hashes. A sign-in is a random code in a cookie that page scripts
  can't read, and only its hash is stored. Every page and route calls one shared check
  (`lib/auth/session.ts`), and a live connection repeats it every 15 seconds.
- **Private by query.** Every function in `lib/db/repository.ts` takes the user's id and only touches that
  user's rows, so someone else's chat or image is "not found". Each visitor who hasn't signed in has an id of
  their own too, from a random code in a cookie (`lib/db/guests.ts`).
- **Spending limits.** $0.07 is held for each real message until fal gives the final price
  (`lib/spending.ts`). It's stored apart from chats, so deleting one doesn't reset it.
- **Rate limits**, in memory (`lib/rate-limit.ts`): 5 wrong passwords and then 15 minutes, 10 messages or
  answers a minute, 3 runs at once and 20 uploads a minute per account. Stop always works.
- **When the key stops working** (expired, refused or out of credits), everyone moves to sample pictures and
  the server log says why. A new key and a restart bring real images back (`lib/agent/availability.ts`).
- **One run at a time per chat.** The server refuses a second message while one is running. After a
  restart, demo runs and messages that never reached fal are marked interrupted, and live runs
  carry on.

### How the agent decides

On the real agent, these are the model's own decisions. The app gives it what it needs through the SDK:

- **Questions:** every message is sent with `on_ambiguity: "ask"`. The agent's
  `fal.input_request` becomes a question with clickable answers.
- **Context:** later messages continue the same fal `conversation`, so "make the cup red" works
  without picking an image.
- **Earlier results:** picked images are sent as `fal.input_artifact`.
- **Edit or new image:** the SDK has no setting for this, so a short note with each message says
  whether the user picked an image to edit, picked references, or is following up
  (`lib/agent/preferences.ts`). If it's unclear, the note asks the agent to check with the user.
- **Plans:** plan blocks are shown as numbered steps while the agent works, then fold away.
  For several connected pieces, the note asks for a plan first.
- **Replies:** the agent writes them itself. The note asks it to say which model it's using and why,
  then to check the finished image against the request.
- **Work log:** "Worked for 2.0s" opens to show the plan, the steps and the agent's tool calls from the
  SDK's `fal.activities`, with the raw result of each under **Output**. The time covers those calls, not the image generation.

The demo agent imitates these decisions with simple word rules (`lib/agent/mock/router.ts`).

### Models

The live agent is asked to use specific models, so it doesn't spend time searching or pick premium
ones your key may not allow: `fal-ai/flux/schnell` for new images ($0.003 per megapixel) and
`google/nano-banana-2.1/edit` for edits (about $0.04 to $0.06 each). The request is a short
note added to each live turn (`lib/agent/preferences.ts`), because the SDK's settings can't pin an
editing model. It is a preference, not a hard limit.

### Cost per run

Each run shows its cost from the response's own `usage.cost` when there is one. Otherwise it adds up
that run's generations from fal's `conversations.generationSummary`. fal prices a generation after
it finishes, so the cost can take a moment to appear. On sample pictures, costs are
illustrative and marked "nothing charged".

### Layout

```
app/(chat)/            chat shell (shared layout, so streams survive navigation)
app/login/             sign-in page
app/api/               auth/{login,logout}, chat, responses/[id]/{stream,answer,cancel}, uploads, conversations, media, config
components/            chat-app, start-screen, turn-view, agent-output, composer, sidebar, media-panel, cards/
hooks/                 use-response-stream (EventSource, ordering, 1/2/4 s reconnect)
lib/agent/             gateway, live, view helpers, watcher, mock/ (runtime, scenarios, router)
lib/auth/              passwords and sessions
lib/db/                schema, repository, accounts, visitors, spending (Node's built-in node:sqlite)
public/mock/           demo media (see below)
scripts/               account.ts, make-placeholders.sh, probe-live.ts
tests/                 npm test, with a stand-in for fal
data/                  created at runtime, git-ignored
```

## Demo media

`public/mock/` holds the demo's sample pictures, all made with this app on real fal. To change one,
replace the file and keep its name. `scripts/make-placeholders.sh` (needs ffmpeg) draws plain
labelled ones instead, and **overwrites** the pictures there.

## Known limitations

- **Images only.** No video, image-to-video, audio or 3D. A video request gets an offer of a still
  image. On real fal that rests on a note asking the agent to do so, not on a hard block.
- **Models are a request, not a limit.** The agent could still pick another model.
- **Anyone who can reach the server can make a free photo** with your key, until `FREE_PHOTOS_USD` is spent. By
  default Next.js listens on your whole network; `npm run dev -- -H localhost` keeps it to your computer.
- **A picked shape is a setting plus a request.** fal gets it both ways, but its agent makes the final call. After a
  reload, the picker starts at Auto again.
- **"One image" for a free photo is a request to the agent**, not a hard block. The total budget is the limit.
- **A new private window counts as a new browser**, so one person can make up to 5 free photos a day.
- **The limit of 5 trusts the host for the visitor's address.** A hosted copy needs a proxy that adds it to
  `X-Forwarded-For`, or to the header named in `CLIENT_IP_HEADER`. Without one it can be faked, and only the
  total budget holds.
- **fal's own links aren't covered by sign-in.** Uploads and results also have an address on fal's servers.
  It's hard to guess, but anyone who has it may be able to open the picture.
- **Spending limits can be passed slightly.** One request that costs more than the $0.07 held for it can go
  over. An account with a $1 limit usually stops at about $0.93, when the next hold no longer fits.
- **No password reset by email.** Whoever runs the server sets a new one.
- **One server only.** History is one local SQLite file, and demo runs and run tracking live in memory,
  so it doesn't suit serverless hosting or several servers.
- **A second message waits.** It isn't queued: you send it yourself when the current run is done.
- **Deleting only reaches Motif's own copy.** The file is removed from `data/`, but fal keeps its copy, and someone with
  fal's direct link may still be able to open it. Backups of `data/` keep theirs too. Files from chats deleted before
  this was added are still in `data/`.
- **A crash while sending can hide a run.** If the app dies in the moment between fal accepting a
  message and the app saving that, the chat shows it as interrupted, though fal may still finish
  and charge for it.
- **Answers to the agent's questions** show in the chat only until you reload, because fal doesn't send
  them back.
- **Limits:** 4,000 characters, 8 added pictures and 4 earlier results per message.
- **Speed depends on fal.** Edits have taken around 35 seconds.
- **The fal Agent SDK is an alpha** (`1.11.0-alpha.4`), pinned to that exact version.
