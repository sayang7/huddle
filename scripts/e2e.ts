// End-to-end workflow test. Starts the REAL built app (`next start`) against a throwaway database
// with the mock LLM, then walks the whole workflow over HTTP: post a card -> agent claims and
// replies -> trace recorded -> side effects queued for approval -> approve -> roster swap ->
// manual claim -> failure handling. No API key needed.
//
//   npm run build && npm run e2e
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import template from "../template.json";

const PORT = Number(process.env.E2E_PORT ?? 3199);
const BASE = `http://localhost:${PORT}`;
process.env.MONGODB_DB = process.env.MONGODB_DB || "huddle_e2e";
process.env.LLM_MOCK = "1";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Safety: this script drops its database, so it only ever touches clearly-named throwaway ones.
// Checked here AND again right before every drop (including cleanup after a failure).
const isThrowawayDb = () => /^huddle_/.test(process.env.MONGODB_DB ?? "");

let server: ChildProcess | undefined;
let passed = 0;
const failures: string[] = [];

async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 20000): Promise<T> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v as T;
    await sleep(250);
  }
  throw new Error("timed out");
}
async function step(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}  —  ${e instanceof Error ? e.message : e}`); }
}
function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
const post = (path: string, body: unknown) =>
  fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function dropThrowawayDb() {
  if (!isThrowawayDb()) return; // never drop anything else
  const { getDb, closeDb } = await import("../lib/db");
  await (await getDb()).dropDatabase();
  await closeDb();
}

async function main() {
  if (!isThrowawayDb()) throw new Error("MONGODB_DB must start with 'huddle_' (e.g. huddle_e2e). Refusing to run.");
  const { getDb, closeDb } = await import("../lib/db");
  const db = await getDb();
  await db.dropDatabase();
  await db.collection("agents").insertMany(template.agents.map((a) => ({ ...a })));
  await db.collection("contacts").insertMany(template.contacts.map((c) => ({ ...c })));
  await db.collection("dancers").insertMany(template.dancers.map((d) => ({ ...d })));

  const nextBin = createRequire(import.meta.url ?? __filename).resolve("next/dist/bin/next");
  server = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], { env: process.env, stdio: "ignore" });
  await waitFor(async () => (await fetch(`${BASE}/api/state`).catch(() => null))?.ok, 60000);
  console.log(`App up on :${PORT}, db=${process.env.MONGODB_DB}, mock LLM\n`);

  const cards = () => db.collection("cards");
  const outputsBy = (agent: string) => cards().find({ tag: "agent-output", author: agent }).toArray();

  await step("board state loads with all 7 agents", async () => {
    const s = await (await fetch(`${BASE}/api/state`)).json();
    assert(s.agents?.length === 7, `expected 7 agents, got ${s.agents?.length}`);
  });

  await step("rejects a card with no title (400)", async () => {
    const r = await post("/api/cards", { title: "", tag: "security", author: "Tester" });
    assert(r.status === 400, `got ${r.status}`);
  });

  await step("security card: claimed by Security, reply card posted, feed updated", async () => {
    assert((await post("/api/cards", { title: "Fight near Block B", tag: "security", author: "Tester" })).ok, "post failed");
    const src = await waitFor(() => cards().findOne({ title: "Fight near Block B", status: "claimed" }));
    assert(src.claimedBy === "Security", `claimedBy=${src.claimedBy}`);
    assert((await outputsBy("Security")).length === 1, "expected exactly one Security reply");
    assert(await db.collection("feed").findOne({ text: /Security handled/ }), "no feed entry");
  });

  await step("decision trace recorded and served by /api/traces", async () => {
    const t = await waitFor(() => db.collection("traces").findOne({ agent: "Security", status: "ok" }));
    assert(t.instructionsHash && t.latencyMs >= 0 && t.model === "mock", "trace fields missing");
    const api = await (await fetch(`${BASE}/api/traces`)).json();
    assert(api.stats.count >= 1, "api shows no traces");
  });

  let actionId = "";
  await step("agent's Send: message is queued for captain approval (not sent)", async () => {
    const a = await waitFor(() => db.collection("pendingActions").findOne({ agentName: "Security", status: "pending" }));
    actionId = String(a._id);
    assert((await db.collection("notifications").countDocuments()) === 0, "notification sent before approval!");
  });

  await step("approving sends exactly one notification; re-approving is rejected", async () => {
    assert((await post("/api/actions", { actionId, decision: "approved" })).ok, "approve failed");
    assert((await db.collection("notifications").countDocuments()) === 1, "expected 1 notification");
    assert((await post("/api/actions", { actionId, decision: "approved" })).status === 404, "double-approve allowed");
    assert((await db.collection("notifications").countDocuments()) === 1, "duplicate notification");
  });

  await step("roster swap: backup activated, dancer set out, notify queued", async () => {
    await post("/api/cards", { title: "Jordan Lee needs a sub, exhausted at hour 18 (section 112)", tag: "substitute", author: "Tester" });
    const backup = await waitFor(() => db.collection("dancers").findOne({ name: "Casey Park", status: "active" }));
    assert(backup, "backup not activated");
    assert((await db.collection("dancers").findOne({ name: "Jordan Lee" }))?.status === "out", "dancer not set out");
    assert(await db.collection("pendingActions").findOne({ agentName: "Roster", to: "Casey Park" }), "no notify queued");
  });

  await step("untagged card is left alone; manual claim works once, second claim gets 409", async () => {
    await post("/api/cards", { title: "just a note", tag: "", author: "Tester" });
    await sleep(1500);
    const note = await cards().findOne({ title: "just a note" });
    assert(note?.status === "idle", `status=${note?.status}`);
    assert((await post(`/api/cards/${note!._id}/claim`, { claimedBy: "Sam" })).ok, "claim failed");
    assert((await post(`/api/cards/${note!._id}/claim`, { claimedBy: "Priya" })).status === 409, "double-claim allowed");
  });

  await step("no reply loops: agent replies are not re-processed", async () => {
    const count = () => cards().countDocuments({ tag: "agent-output" });
    const before = await count();
    await sleep(3000);
    assert((await count()) === before, "reply count changed while idle");
  });

  await step("LLM failure: card released (not stranded), error traced, no reply posted", async () => {
    await post("/api/cards", { title: "[mock-fail] chest pain", tag: "medical", author: "Tester" });
    await waitFor(() => db.collection("traces").findOne({ agent: "Medical", status: "error" }));
    const c = await waitFor(() => cards().findOne({ title: "[mock-fail] chest pain", status: "idle" }));
    assert(c, "card not released to idle");
    assert((await outputsBy("Medical")).length === 0, "reply posted despite failure");
  });

  await closeDb();
}

main()
  .catch((e) => { console.error(e instanceof Error ? e.message : e); failures.push("harness: " + (e instanceof Error ? e.message : e)); })
  .finally(async () => {
    server?.kill();
    try { await dropThrowawayDb(); } catch { /* best effort */ }
    console.log(`\n${passed} passed, ${failures.length} failed`);
    process.exit(failures.length ? 1 : 0);
  });
