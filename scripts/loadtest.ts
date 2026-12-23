// Load test: pushes N cards through the REAL tick handler with W concurrent workers,
// against an isolated throwaway database (never the live "huddle" db).
//
//   npm run loadtest                       # 200 cards, 8 workers, mock LLM (no key, no cost)
//   CARDS=300 WORKERS=16 npm run loadtest
//   LLM_MOCK=0 CARDS=20 WORKERS=2 npm run loadtest   # real LLM, keep it small (rate limits)
//
// Reports: throughput, per-card p50/p95 latency, errors, and the two correctness checks
// that matter for multi-worker systems: no card answered twice, no card lost.
import { config } from "dotenv";
config({ path: ".env.local" });
process.env.MONGODB_DB = process.env.MONGODB_DB || "huddle_loadtest";
if (process.env.LLM_MOCK === undefined) process.env.LLM_MOCK = "1";

import { getDb, closeDb } from "../lib/db";
import { POST as tick } from "../app/api/worker/tick/route";

const CARDS = Number(process.env.CARDS ?? 200);
const WORKERS = Number(process.env.WORKERS ?? 8);
const TAGS = ["medical", "security", "supplies", "logistics", "morale", "substitute"];

async function main() {
  // dropDatabase() runs below, so only ever allow clearly-named throwaway databases
  if (!/^huddle_/.test(process.env.MONGODB_DB ?? "")) throw new Error("MONGODB_DB must start with 'huddle_' (e.g. huddle_loadtest). Refusing to run.");
  const db = await getDb();
  await db.dropDatabase();

  await db.collection("agents").insertMany(
    TAGS.map((t) => ({
      name: `Agent-${t}`, emoji: "🤖", instructions: `You handle ${t} requests.`,
      trigger: { "fullDocument.tag": t },
    }))
  );
  await db.collection("cards").insertMany(
    Array.from({ length: CARDS }, (_, i) => ({
      title: `Test request ${i} (block ${100 + (i % 4)})`, body: "", tag: TAGS[i % TAGS.length],
      author: "loadtest", status: "idle", createdAt: new Date(),
    }))
  );

  console.log(`Load test: ${CARDS} cards, ${WORKERS} concurrent workers, mock=${process.env.LLM_MOCK === "1"}, db=${process.env.MONGODB_DB}`);
  const t0 = Date.now();
  let emptyStreak = 0;
  let calls = 0, errors = 0;

  async function worker() {
    while (emptyStreak < WORKERS * 3) {
      calls++;
      const res = await tick();
      const body = (await res.json()) as { processed?: number; ok: boolean };
      if (!body.ok) errors++;
      if (body.processed === 1) emptyStreak = 0; else emptyStreak++;
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker));
  const elapsed = (Date.now() - t0) / 1000;

  const claimed = await db.collection("cards").countDocuments({ status: "claimed" });
  const stuck = await db.collection("cards").countDocuments({ author: "loadtest", status: { $ne: "claimed" } });
  const outputs = await db.collection("cards").countDocuments({ tag: "agent-output" });
  const traces = await db.collection("traces").find({ status: "ok" }).toArray();
  const lat = traces.map((t) => t.latencyMs as number).sort((a, b) => a - b);
  const p = (q: number) => lat[Math.min(lat.length - 1, Math.floor(q * lat.length))] ?? 0;

  console.log("\n=== Results ===");
  console.log(`cards processed:      ${claimed}/${CARDS}`);
  console.log(`throughput:           ${(claimed / elapsed).toFixed(1)} cards/sec  (${elapsed.toFixed(1)}s total)`);
  console.log(`llm latency p50/p95:  ${p(0.5)}ms / ${p(0.95)}ms`);
  console.log(`tick calls / errors:  ${calls} / ${errors}`);
  console.log(`duplicate replies:    ${Math.max(0, outputs - claimed)}   (expect 0)`);
  console.log(`cards stuck/lost:     ${stuck}   (expect 0)`);
  const pass = claimed === CARDS && outputs === claimed && stuck === 0;
  console.log(pass ? "\nPASS: exactly-once processing under concurrency" : "\nFAIL");

  await db.dropDatabase();
  await closeDb();
  process.exit(pass ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
