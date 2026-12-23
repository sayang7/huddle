import { NextRequest, NextResponse, after } from "next/server";
import { getDb } from "@/lib/db";
import { POST as runAgentTick } from "@/app/api/worker/tick/route";

export const dynamic = "force-dynamic";
// the agent runs after the response, within this limit (Hobby plan allows up to 60s)
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    title?: unknown;
    body?: unknown;
    tag?: unknown;
    author?: unknown;
  };

  const { title, body: cardBody, tag, author } = body;

  if (typeof title !== "string" || title.trim() === "") {
    return NextResponse.json(
      { error: "title is required" },
      { status: 400 }
    );
  }
  if (typeof author !== "string" || author.trim() === "") {
    return NextResponse.json(
      { error: "author is required" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const now = new Date();

  await db.collection("cards").insertOne({
    title: title.trim(),
    body: typeof cardBody === "string" ? cardBody : "",
    tag: typeof tag === "string" ? tag.toLowerCase().trim() : "",
    author: author.trim(),
    status: "idle",
    createdAt: now,
  });

  await db.collection("feed").insertOne({
    text: `${author.trim()} added "${title.trim()}"`,
    at: now,
  });

  // Event-driven processing: start the matching agent as soon as the card exists, instead of
  // waiting for a cron. Runs after the response so posting stays instant. Best-effort: if it
  // fails, the card stays idle and the daily cron (vercel.json) picks it up.
  after(async () => {
    try {
      await runAgentTick();
    } catch {
      /* card stays idle for the fallback cron */
    }
  });

  return NextResponse.json({ ok: true });
}
