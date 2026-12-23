// GET /api/traces?limit=50  -> recent agent decision traces + summary stats
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

function pct(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

export async function GET(req: Request) {
  const limit = Math.min(200, Math.max(1, Number(new URL(req.url).searchParams.get("limit")) || 50));
  const db = await getDb();
  const traces = await db.collection("traces").find().sort({ at: -1 }).limit(limit).toArray();
  const ok = traces.filter(t => t.status === "ok");
  const lat = ok.map(t => t.latencyMs as number).sort((a, b) => a - b);
  return NextResponse.json({
    stats: {
      count: traces.length,
      errors: traces.length - ok.length,
      p50Ms: pct(lat, 50),
      p95Ms: pct(lat, 95),
      retried: ok.filter(t => t.attempts > 1).length,
    },
    traces: traces.map(t => ({ ...t, _id: String(t._id) })),
  });
}
