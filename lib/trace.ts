// Decision traces: one document per agent decision, so every reply can be explained
// after the fact (what the agent saw, what it said, what it did, how long it took).
// Best-effort by design: a failed trace write must never break an agent reply.
import { Db } from "mongodb";

export interface Trace {
  at: Date;
  agent: string;
  cardId: string;
  cardTitle: string;
  tag?: string;
  context: string; // DB facts the agent was given beyond the card text
  instructionsHash: string; // which version of the prompt produced this
  reply: string;
  actions: string[]; // side effects the reply caused (e.g. "pendingAction: notify X")
  model: string;
  latencyMs: number;
  attempts: number;
  promptTokens?: number;
  completionTokens?: number;
  status: "ok" | "error";
  error?: string;
}

// small stable hash (FNV-1a) so we can tell prompt versions apart without storing the prompt each time
export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export async function writeTrace(db: Db, t: Trace): Promise<void> {
  try {
    await db.collection("traces").insertOne({ ...t });
  } catch {
    /* tracing is optional */
  }
}
