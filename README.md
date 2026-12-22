# Motif: an AI creative agent

A chat app where you describe an image and an agent built on the
[fal Agent SDK](https://fal.ai/agent) makes or edits it in the conversation. It picks the
model, asks only the questions that matter, asks before spending on slow or costly work,
and keeps every result in a chat you can come back to.

## Run it

Requires **Node 22.22 or later**.

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no key the app runs in **demo mode**: a scripted agent
plays realistic runs with sample media and no credits are used. A "Demo mode" badge at the
top says so.

### Use the real agent

```bash
cp .env.example .env.local   # then set FAL_KEY=... (a key with Agent access)
npm run dev                  # restart; the demo badge disappears
```

`AGENT_MODE=mock` forces demo mode even when a key is set, which is useful for UI work
without spending credits.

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
| Click the picture icon at the top of a chat | A side panel with every image in that chat |
| Click any image | It opens at full size |
| Add, paste or drop a photo, then say what to change | An edit, shown next to the original |
| **Edit this** on any image | The image goes into the message box, ready for a change |
| **Regenerate** under a result | Another version of the same request |
| **Use as reference** on up to 4 images | A new image guided by them; the originals stay as they are |
| Ask for a video | The agent says it only makes images for now and offers one |
| Any prompt containing the word *fail* | One step fails with a readable error; **Try again** works |
| **Stop** while it's working | The run is cancelled on the agent side |

Reload mid-run and the run picks up where it was. **Your chats** (top corner) lists past
chats. They reopen with all their media, and you can rename or delete them.

## How it works

```
Browser (React) ──HTTP + SSE──▶ Next.js API routes ──▶ AgentGateway ─┬─ MockAgent (scripted, in memory)
                                        │                            └─ LiveAgent (@fal-ai/client 1.11.0-alpha.4)
                                        └──▶ SQLite + data/media (local copies of every result)
```

- **One interface, two engines.** Routes depend only on `AgentGateway`
  (`lib/agent/gateway.ts`). Mock runs when there's no `FAL_KEY`, so going live is a config
  change, not a rewrite.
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
- **The key never leaves the server.** Uploads go to fal storage from the server in live
  mode. Media is served by database id, never by path.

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
- **Plans:** plan blocks are shown as numbered steps while the agent works, then fold away. For several connected pieces, the note asks
  for a plan first.

- **Replies:** the agent writes them itself. The note asks it to say which model it's using and why,
  then to check the finished image against the request.
- **Work log:** "Worked for 2.0s" opens to show the plan, the steps and the agent's tool calls from the SDK's `fal.activities`, with
  the raw result of each under **Output**. The time covers those calls, not the image generation.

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
it finishes, so the cost can take a moment to appear. In demo mode, costs are
illustrative and marked "no credits used".

### Layout

```
app/(chat)/            chat shell (shared layout, so streams survive navigation)
app/api/               chat, responses/[id]/{stream,answer,cancel}, uploads, conversations, media, config
components/            chat-app, start-screen, turn-view, agent-output, composer, sidebar, media-panel, cards/
hooks/                 use-response-stream (EventSource, ordering, 1/2/4 s reconnect)
lib/agent/             gateway, live, view helpers, watcher, mock/ (runtime, scenarios, router)
lib/db/                schema + repository (Node's built-in node:sqlite)
public/mock/           demo media (see below)
scripts/               make-placeholders.sh, probe-live.ts
data/                  created at runtime, git-ignored
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `FAL_KEY` | none | fal API key with Agent access; server only |
| `AGENT_MODE` | `auto` | `auto`, `mock` or `live`; auto means live only when `FAL_KEY` is set |
| `FAL_IMAGE_MODEL` | `fal-ai/flux/schnell` | Model for new images |
| `FAL_EDIT_MODEL` | `google/nano-banana-2.1/edit` | Model for edits |
| `MOCK_SPEED` | `1` | Multiplies demo delays; `0` is instant |
| `DATA_DIR` | `./data` | SQLite file, archived media, uploads |
| `MAX_UPLOAD_MB` | `50` | Largest attachment accepted |

## Demo media

`public/mock/` holds labelled placeholder images generated by
`scripts/make-placeholders.sh` (needs ffmpeg). To make the demo look real, replace any file
with a real fal generation of the **same name**, made from the matching example prompt.
Nothing else changes.

## Checking the live API

`npm run probe:live` sends one vague request with your key, never answers it (so nothing
is generated) and saves every snapshot to `fixtures/`. It tells you whether a $0-balance
key can still get a clarifying question, and gives real responses to check the mock against.

## Not in this version

There are no accounts, payments or projects, and no video, audio or 3D output, and history lives in one
local SQLite file. Demo-mode runs live in memory, so a server restart marks in-flight runs
as *interrupted* and offers to try again. Live runs survive on fal and resume.
