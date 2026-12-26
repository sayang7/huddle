# 🟣 Huddle

**A live shared board where THON captains and AI agents work the floor together. Agents wake up on MongoDB change streams, and they get better every round.**

> Built in one day at **c0mpiled-15 @ Penn State** for THON, Penn State's 46-hour dance marathon *For The Kids*.

**"AI is single-player. Huddle is where a team and its agents work together, live."**

### 🚀 [Try the live demo → huddle-q8ea.vercel.app](https://huddle-q8ea.vercel.app/)

📈 **Evolve results:** [huddle-q8ea.vercel.app/evolve](https://huddle-q8ea.vercel.app/evolve) &nbsp;·&nbsp; 🎥 **Demo video:** [watch on Google Drive](https://drive.google.com/file/d/1Mad2aAYqdm43vQKRzelh-G-V0pNdZWo5/view?usp=sharing)

---

<details>
<summary><b>📑 Contents</b></summary>

- [The problem](#-the-problem)
- [How it works](#-how-it-works)
- [Meet the agents](#-meet-the-agents)
- [Try it yourself](#-try-it-yourself)
- [Self-improving agents (evolve)](#-self-improving-agents-evolve)
- [Architecture & tech stack](#-architecture--tech-stack)
- [How a decision is made, and how to audit it](#-how-a-decision-is-made-and-how-to-audit-it)
- [Reliability & testing](#-reliability--testing)
- [Production readiness: what's solved, what isn't](#-production-readiness-whats-solved-what-isnt)
- [Run it locally](#-run-it-locally)
- [Prize tracks](#-prize-tracks)
- [Challenges & what we learned](#-challenges--what-we-learned)
- [Post-hackathon hardening](#-post-hackathon-hardening)
- [What's next](#-whats-next)
- [Team](#-team)

</details>

---

## 💡 The problem

THON is the largest student-run philanthropy in the world: hundreds of dancers stay on their feet for 46 hours while thousands of student volunteers keep them safe, fed and motivated. On the floor, coordination runs through group chats:

- **Requests get buried.** "Section 112 needs water" scrolls away under 50 other messages.
- **Nobody knows who owns what.** Two volunteers run to the same spill, and nobody goes to the next one.
- **Last-minute changes break the plan.** When a First Aid lead drops out at 3am, who's the backup? Who needs to be told?
- **AI tools are single-player.** A chatbot in one captain's pocket doesn't help the other 200 people on the floor.

## 🔧 How it works

1. **A captain posts a card** with a tag: `#medical`, `#supplies`, `#schedule`, and so on.
2. **The right agent wakes up on its own, with no prompting.** Each agent's trigger is a MongoDB filter on a change stream, so inserting the card *is* the trigger.
3. **The agent posts a dispatch card:** urgency · who is assigned and their backup · a ready-to-send message.
4. **A captain clicks "I'm on it"**, and their name shows on every screen within a second.
5. **Need a new kind of help?** Describe an agent in one sentence. It joins the board instantly and answers cards with its tag.
6. **Agents improve.** `evolve.ts` rewrites an agent's prompt, scores it on tests, and proves the gain on held-out tests it never saw.

```text
Captain:        #security  Unattended backpack under Section 105
🛡️ Security:    URGENT · Jordan + BJC event security, backup Sam · Send: 'Jordan, unattended
                backpack under Section 105 seats, clear and secure area now, alert BJC security.'
Captain Devon:  [I'm on it]  →  "✓ Devon is on it" on every screen
```

## 🤖 Meet the agents

One agent per tag, each modeled on a THON committee. Every reply follows the same shape: urgency, who goes and their backup, and the exact message to send.

| Agent | Tag | Handles |
|---|---|---|
| 🟣 **Alex** | `#request` | General triage for anything: names the issue type and severity (`critical` / `urgent` / `routine`). **Its prompt was improved by evolve.** |
| 🏥 **Medical** | `#medical` | Collapses, allergic reactions, injuries, panic attacks |
| 🔄 **Roster** | `#substitute` | A dancer has to step out: picks an available backup from the dancer roster in the same block and swaps them in |
| 🛡️ **Security** | `#security` | Lost children, fire alarms, fights, unattended bags, intruders, rule reminders |
| 📦 **Supplies** | `#supplies` | Water, food, dietary needs, blankets and socks, First Aid restocks |
| 🛠️ **Ops** | `#logistics` | Spills, power outages, sound and lights, bathrooms, accessibility ramps, shuttles |
| 🎉 **Hype** | `#morale` | Low-energy sections, homesick dancers, music requests, mail call |

…plus any agent your team spawns from a sentence during the event.

<details>
<summary><b>Real replies from our live tests</b></summary>

```text
#request   Alex       supplies, urgent — dancer in Section 112 needs water, grabbing a bottle and heading there now.
#security  Security   CRITICAL · Jordan + BJC event security, backup Sam · Send: 'Jordan, fire alarm going off on concourse, alert BJC security and initiate evacuation now.'
#supplies  Supplies   URGENT · Maya, backup Chris · Send: 'Maya, bring one sealed gluten-free meal to the dancer's section now…'
#logistics Ops        URGENT · Devon, backup Riley · Send: 'Devon, wheelchair ramp at Gate C is blocked, clear it now and keep area accessible.'
#morale    Hype       URGENT · Aisha, backup Ben · Send: 'Aisha, Section 118 dancer is homesick and crying; bring mail call letters from home…'
#medical   Medical    Medical moderate — dancer in panic attack in Block B, I'm sending a first aid responder now…
```

</details>

## 🧪 Try it yourself

Open the [live board](https://huddle-q8ea.vercel.app/) in **two browser windows** with two different names, then post these. Pick the tag button first. On the hosted version an agent starts as soon as the card is posted and usually answers within seconds (it depends on the LLM).

| Tag | Post this | Who answers |
|---|---|---|
| `request` | Section 112 dancer needs water | 🟣 Alex |
| `medical` | Dancer dizzy and nauseous in Zone 5 | 🏥 Medical |
| `security` | Unattended backpack under Section 105 | 🛡️ Security |
| `supplies` | Section 130 needs dry socks | 📦 Supplies |
| `logistics` | Gatorade spill near Block A | 🛠️ Ops |
| `morale` | Section 220 losing steam at hour 30 | 🎉 Hype |
| `substitute` | Blake Williams backing out, section 204 | 🔄 Roster |

Then:
- [ ] In the **other window**, click **I'm on it** on a card and watch the name appear in both.
- [ ] Spawn an agent: *"An agent that handles accessibility requests like wheelchair seating and ASL interpreters."* It joins the agent list instantly.
- [ ] Open [**`/evolve`**](https://huddle-q8ea.vercel.app/evolve) to see how Alex improved.

## 📈 Self-improving agents (evolve)

`npm run evolve -- Alex` runs up to 5 rounds:

1. Run the agent on its **train** tests and collect the failures.
2. Ask DeepSeek (on Luminal) for **4 rewritten prompts in parallel**, each aimed at fixing those failures.
3. Score all 4 on the train tests. Keep the best one **only if it beats the current prompt.**
4. At the end, score the winner on **held-out tests that the optimizer never saw**, save it to MongoDB (the live agent updates instantly), and write `evolve-results.json` for the `/evolve` page.

**Our run on Alex** (tests check the issue type plus a THON severity word, `critical` / `urgent` / `routine`, which the original prompt never mentioned):

| | Baseline | After evolve |
|---|---|---|
| Train tests | 0 / 12 | **11 / 12** (12/12 on the round-3 recheck, so it stopped early) |
| **Held-out tests (never seen)** | 1 / 6 | **4 / 6** |
| **Fresh tests written after the run** (12 cases × 2 runs) | 2 / 24 | **24 / 24** |

<p align="center"><img src="docs/img/evolve.png" alt="The /evolve page: held-out tests 1/6 to 4/6, train score per round, and the evolved prompt" width="640"></p>

<details>
<summary><b>Round by round</b></summary>

| Step | Train passed | Result |
|---|---|---|
| Baseline | 0/12 | — |
| Round 1 | 11/12 | Improved, kept |
| Round 2 | 11/12 | No gain, kept previous |
| Round 3 | 12/12 on recheck | All train tests pass, stopped early |

What it learned, in its own words: *"Every reply must clearly include the issue type and urgency level… critical for collapse, unresponsive, or life-threatening; urgent for pain, dizziness, hydration/water needs, wet-floor hazards…"*

The raw run is in [`evolve-log.txt`](evolve-log.txt), and the numbers are in [`evolve-results.json`](evolve-results.json).

</details>

## 🧱 Architecture & tech stack

**1. The live loop:** a card goes in, the right agent answers, a captain takes it.

```mermaid
flowchart TD
    C["Captain posts a tagged card"] --> M[("MongoDB: cards")]
    M -->|"change stream"| W["worker.ts"]
    W <-->|"lib/llm.ts"| L["DeepSeek on Luminal"]
    W -->|"dispatch card"| M
    M -->|"polled every 1s"| B["Board on every screen"]
    B -->|"I'm on it"| M
```

**2. The evolve loop:** agents get better between rounds.

```mermaid
flowchart LR
    T[("MongoDB: tests")] --> E["evolve.ts"]
    E <-->|"4 rewrites per round"| L["DeepSeek on Luminal"]
    E -->|"best prompt"| A[("MongoDB: agents")]
    A -->|"reload"| W["worker.ts"]
```

- **Frontend:** Next.js (App Router) + TypeScript, plain CSS, Framer Motion. The board polls `/api/state` every second: no websockets, no auth.
- **Database:** MongoDB Atlas, database `huddle`. Collections: `cards`, `agents`, `tests`, `feed`, `dancers`, `events`, plus `contacts`, `itinerary`, `pendingActions`, `notifications`, `chat`, `captains` and `traces` (one document per agent decision).
- **Reactive agents:** locally, `scripts/worker.ts` opens one change stream per agent; on the Vercel deployment, posting a card starts `/api/worker/tick` right after the response (Next.js `after()`), with a once-a-day cron as a fallback for cards left idle (Vercel's free plan only allows daily crons). An agent's trigger is literally a MongoDB filter, e.g. `{ "operationType": "insert", "fullDocument.tag": "security" }`. An atomic `findOneAndUpdate` claim (find and lock in one operation) means each card gets exactly one agent, even with many workers. Agents only *add* cards, and the worker skips cards written by agents, so agents never trigger themselves.
- **LLM:** `lib/llm.ts` is the only place LLM calls happen. It talks to Luminal's OpenAI-compatible API (DeepSeek V4.1 Flash).
- **Self-improvement:** `scripts/evolve.ts`, scored against the `tests` collection (`train` / `heldout`).
- **Data:** `template.json` holds the agents, starter cards, dancer roster and tests. `npm run seed` loads it.

<details>
<summary><b>Project structure</b></summary>

```text
app/
  page.tsx                  the live board
  evolve/page.tsx           evolve results page
  api/state                 everything the board shows (polled every 1s)
  api/cards                 post a card
  api/cards/[id]/claim      "I'm on it"
  api/agents/generate       spawn an agent from one sentence
  api/events                schedule / calendar
  api/worker/tick           processes one idle card per call (card post + daily cron)
  api/traces, traces/       decision traces: API and page
  api/actions               captain approves or dismisses an agent's drafted message
lib/
  db.ts                     getDb() for the "huddle" database
  llm.ts                    the only LLM entry point (timeout, retries, mock mode)
  trace.ts                  writes one trace per agent decision
scripts/
  worker.ts                 change streams → agents
  evolve.ts                 self-improvement loop
  seed.ts                   loads template.json
  loadtest.ts               N cards x W workers, checks exactly-once
  e2e.ts                    whole-workflow test against the real app
.github/workflows/ci.yml    type-check, build, e2e, load test on every PR
template.json               agents, starter cards, dancers, tests
evolve-results.json         latest evolve run (read by /evolve)
```

</details>

## 🔍 How a decision is made, and how to audit it

Every agent reply goes through the same path, and every step either succeeds or fails safely.

```mermaid
flowchart LR
    P["Card posted"] --> K["Atomic claim: idle to working"]
    K --> X["Add facts from the database"]
    X --> L["LLM call: timeout, retries, time budget"]
    L -->|"ok"| R["Reply card + feed + queued actions"]
    L -->|"fails"| F["Card released to idle"]
    R --> A["Captain approves before anything is sent"]
    R --> T[("traces")]
    F --> T
```

- **The agent only drafts.** A reply that contains `Send: '...'` becomes a *pending action*. Nothing happens until a captain approves it, and approving twice is rejected. (Approval records the message as a notification; real SMS or Slack delivery is on the roadmap.)
- **Every decision leaves a trace.** The [`/traces`](https://huddle-q8ea.vercel.app/traces) page answers "why did the agent do that?" for any reply: the card, the facts the agent was given from the database, the reply, the actions it caused, latency, attempts, token counts, the model, and a hash of the prompt version that produced it. Failures are traced too, with the error.
- **Traces already paid off.** They exposed an LLM key that was being rejected (HTTP 401), which left new cards silently unanswered while the board still looked healthy (see [Production readiness](#-production-readiness-whats-solved-what-isnt)).

## ✅ Reliability & testing

| What is checked | How | Where it runs |
|---|---|---|
| Whole workflow: post a card, agent claims and replies, trace recorded, drafted message queued (not sent), approve sends exactly one notification, roster swap, manual claim (second claim gets 409), no reply loops, LLM failure releases the card | `npm run e2e` starts the real built app against a throwaway database with a mock LLM (10 checks) | CI on every PR |
| Exactly-once under concurrency | `npm run loadtest` pushes N cards through the real tick handler with 8 concurrent workers; checks no card is answered twice and none is lost. Passed with 60 and 100 cards (0 duplicates, 0 lost) | CI on every PR |
| LLM failures | Per-attempt timeout, up to 3 attempts with exponential backoff and jitter, a total time budget under the serverless limit, and an empty reply is treated as a failure (never posted) | the e2e failure step covers release-and-trace; the retry loop itself is not unit-tested yet |
| Types and build | `tsc --noEmit`, `next build` | CI on every PR |
| Secrets | GitGuardian scan on every PR; `.env.local` is git-ignored, `.env.local.example` holds placeholders only | PR checks |

The tests need no API key and never touch the real database: the scripts refuse to run unless the database name starts with `huddle_`.

## 📏 Production readiness: what's solved, what isn't

An honest read of where this stands. It was built in a day for a hackathon, then hardened.

**Solved and verified**
- Exactly-once processing with multiple workers (atomic claim, tested).
- Agents never act on their own: drafted messages wait for a human.
- LLM outages and slow calls fail cleanly: the card is released, the error is traced, nothing blank is posted.
- Every decision is explainable after the fact (traces).
- Deploys on Vercel's free plan, tested end to end in CI.

**Known limits (not hidden)**
- **No auth.** Anyone with the link can read and post. `/api/state` and `/traces` expose the sample roster and phone numbers. Fine for a demo with fake data; not for real volunteers.
- **One card per tick.** A burst of cards is processed one agent run at a time per trigger. Posting a card starts a run, but `after()` is best-effort and the fallback cron is daily.
- **A dead LLM key is silent to users.** Cards just stay idle. Traces show the failure, but nothing alerts anyone yet.
- **Cards can be stranded.** If a serverless function is killed mid-reply, its card stays `working` until someone resets it (there is no reaper yet). A side-effect failure after the reply is posted could cause a duplicate reply.
- **Board polls every second.** Fine for one room; wasteful for many.
- **Small eval sets.** The evolve results use a handful of tests and a single run per measurement. Prompts were tuned on one model.

**What would change at real scale**
1. A real job queue (a leased, retried jobs collection or a managed queue) instead of one-card-per-tick, with a reaper for stuck `working` cards.
2. Shard by event/room so each event has its own queue and database partition.
3. Auth and roles, and no public roster endpoints.
4. Server-sent events or websockets instead of polling.
5. Rate limiting and a circuit breaker around the LLM, plus an alert when the failure rate rises (the traces already hold the data).
6. Gate prompt changes on the eval suite, and run evolve with larger tests and multiple runs.

## 🚀 Run it locally

No setup needed to try it: use the [live demo](https://huddle-q8ea.vercel.app/). To run your own copy:

You need Node 20+, a MongoDB Atlas cluster with your IP on its access list, and a Luminal API key.

```bash
git clone https://github.com/sayang7/huddle && cd huddle
npm install
cp .env.local.example .env.local      # then put in your own values
npm run seed                          # loads template.json (resets the board)
npm run worker                        # run exactly ONE worker
npm run dev                           # open http://localhost:3000
```

| Variable | What it is |
|---|---|
| `MONGODB_URI` | Your Atlas connection string |
| `LLM_BASE_URL` | Luminal's OpenAI-compatible endpoint |
| `LLM_API_KEY` | Your Luminal key |
| `LLM_MODEL` | The DeepSeek model name on Luminal |
| `MONGODB_DB` | *Optional.* Use a different database (tests use `huddle_*`). Defaults to `huddle`. |
| `LLM_MOCK` | *Optional.* `1` runs agents with a fake LLM: no key, no cost (used by tests and CI). |

The LLM client speaks the OpenAI chat-completions format, so any compatible provider works by changing the three `LLM_*` values.

To improve an agent, run `npm run evolve -- Alex` and open `/evolve`. To check the whole workflow without any API key: `npm run build && npm run e2e`.

> ⚠️ Run **one** worker. Two workers on the same database answer every card twice. Running `seed` after `evolve` resets the evolved prompt to whatever is in `template.json`.

## 🏆 Prize tracks

| Track | How Huddle fits |
|---|---|
| **YC RFS Fall 2026: Multiplayer AI** | One live board the whole team watches. Agents dispatch, humans claim ("I'm on it"), and anyone can steer by spawning a new agent in one sentence. |
| **Luminal: Self-Improving Agent Team** | `evolve.ts` runs 4 prompt candidates in parallel per round on DeepSeek via Luminal: baseline, then improving rounds, then held-out proof (**1/6 → 4/6**), plus fresh tests written after the run (**2/24 → 24/24**). |
| **MongoDB: Highest-Aura Use** | Change streams *are* the agent runtime. Each trigger is a stored MongoDB filter, adding an agent is inserting a document, and an atomic `findOneAndUpdate` gives each card exactly one agent. |
| **Bloomerang: AI Agent for Volunteer Coordinators** | The agents do a THON coordinator's busywork: picking who goes and their backup, swapping in a backup dancer when someone drops out, and drafting the messages to send. **The coordinator stays in charge:** agents only add cards and drafts, never edit a human's card, and a captain claims the task and sends the message. |

> ✅ **Bloomerang:** our entry for this track was reviewed and verified by a c0mpiled-15 host.
>
> 📄 **Related work:** [RescueLens](https://arxiv.org/abs/2511.15698) (Raman et al., IAAI 2026) used an LLM to triage volunteer feedback for 412 Food Rescue, a Pittsburgh nonprofit. Organizers there said it helped them spend their time better. Huddle applies the same pattern (AI triages and suggests, the coordinator decides) to live, on-the-floor coordination at THON.

## 🧗 Challenges & what we learned

- **Blank agent replies.** DeepSeek reasons before it answers. With `max_tokens: 400`, the reasoning used up the whole budget, so cards came back cut off or empty. We raised the limit and now refuse to post an empty reply.
- **Evolve that couldn't evolve.** The optimizer step needs about 1,500 tokens of reasoning, so its rewrites came back empty and every "candidate" was the old prompt. The same fix applied.
- **Tests that were too easy.** Our first tests only checked the issue type, which Alex always said, so it scored 12/12 at baseline and there was nothing to learn. Adding THON's severity rule gave evolve a real target.
- **Rate limits.** Luminal returned 429s at around 16 parallel calls, and evolve was firing 24. We capped it at 4 and added a short pause before retrying.
- **Four workers, one card.** Teammates were running workers on different laptops, so every card got answered several times. Lesson: one worker, plus an atomic lock.
- **Three people, one `template.json`.** Parallel edits and a re-seed from an old local copy wiped agents mid-afternoon. Pull before you seed.

## 🛠️ Post-hackathon hardening

After the hackathon, Tejasv ([@TJA0308](https://github.com/TJA0308)) took the project from demo to something testable, without changing the data model or the demo flow:

- [#14](https://github.com/sayang7/huddle/pull/14): decision traces and the `/traces` page, a hardened LLM client (timeouts, backoff, mock mode), an atomic card claim, the load test, and the first CI.
- [#15](https://github.com/sayang7/huddle/pull/15): Next.js 16.4 to 16.5 and a MongoDB driver patch (`npm audit`: 3 vulnerabilities to 0).
- [#16](https://github.com/sayang7/huddle/pull/16): fixed Vercel deployments, which had started failing because the free plan rejects an every-minute cron. Agents are now triggered when a card is posted.
- [#17](https://github.com/sayang7/huddle/pull/17): the end-to-end workflow test, run in CI with no API key.

The core change (#14) went through an independent read-only review before merging, which caught a real bug (LLM retries could outlast the serverless time limit and strand a card).

## 🔭 What's next

- Give each of the 4 parallel candidates its own strategy (explicit rules, worked examples, a decision checklist, a strict format), and log every candidate's score so the gain from parallel search is visible
- Actually send the drafted messages (SMS or Slack) after a captain approves them
- Sync rosters and shifts from THON's real volunteer system, not a static list
- Run evolve on every agent automatically, using real incidents as new tests
- Committee roles and sign-in, so the right people see the right cards
- An after-event report: response times, busiest sections, coverage gaps

## 👥 Team

| | Role |
|---|---|
| **Sayan Gupta** ([@sayang7](https://github.com/sayang7)) | Core app: the board UI, worker and change streams, API routes, dancer roster, calendar |
| **Shivaan Bhalla** ([@Shivaan2007](https://github.com/Shivaan2007)) | Luminal setup and the agent spawn route |
| **Tejasv Agarwal** ([@TJA0308](https://github.com/TJA0308)) | Committee agents, tests and evolve, the `/evolve` page, pitch, video and submission |

<p align="center"><b>For The Kids. 💛</b></p>
