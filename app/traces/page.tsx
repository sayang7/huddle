import { getDb } from "@/lib/db";
import styles from "./traces.module.css";

export const dynamic = "force-dynamic";

interface TraceDoc {
  _id: unknown; at: Date; agent: string; cardTitle: string; tag?: string; context: string;
  instructionsHash: string; reply: string; actions: string[]; model: string; latencyMs: number;
  attempts: number; promptTokens?: number; completionTokens?: number; status: "ok" | "error"; error?: string;
}

export default async function TracesPage() {
  const db = await getDb();
  const traces = (await db.collection("traces").find().sort({ at: -1 }).limit(40).toArray()) as unknown as TraceDoc[];
  const ok = traces.filter(t => t.status === "ok");
  const lat = ok.map(t => t.latencyMs).sort((a, b) => a - b);
  const p = (q: number) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(q * lat.length))] : 0);

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Decision traces</h1>
      <p className={styles.muted}>
        Why did the agent do that? Every agent decision records what it saw, what it said, what it
        caused, and how long it took. Newest first.
      </p>
      <div className={styles.stats}>
        <div className={styles.stat}><b>{traces.length}</b>decisions shown</div>
        <div className={styles.stat}><b>{traces.length - ok.length}</b>errors</div>
        <div className={styles.stat}><b>{(p(0.5) / 1000).toFixed(1)}s</b>p50 latency</div>
        <div className={styles.stat}><b>{(p(0.95) / 1000).toFixed(1)}s</b>p95 latency</div>
      </div>
      {traces.length === 0 && <p className={styles.muted}>No traces yet. Post a card on the board and wait for an agent to answer.</p>}
      {traces.map(t => (
        <div key={String(t._id)} className={`${styles.trace} ${t.status === "error" ? styles.err : ""}`}>
          <div className={styles.head}>
            <span><b>{t.agent}</b> · prompt <code>{t.instructionsHash}</code></span>
            <span>{new Date(t.at).toLocaleString()}</span>
          </div>
          <div className={styles.label}>Card</div>
          <p className={styles.text}>{t.cardTitle}</p>
          {t.context && (<><div className={styles.label}>Context from database</div><p className={styles.text}>{t.context}</p></>)}
          {t.status === "ok" ? (
            <><div className={styles.label}>Reply</div><p className={styles.text}>{t.reply}</p></>
          ) : (
            <><div className={styles.label}>Error</div><p className={styles.text}>{t.error}</p></>
          )}
          {t.actions.length > 0 && (<><div className={styles.label}>Actions caused (need captain approval)</div>
            <p className={styles.text}>{t.actions.join("\n")}</p></>)}
          <div className={styles.label}>Run</div>
          <p className={styles.text}>
            <span className={styles.chip}>{(t.latencyMs / 1000).toFixed(1)}s</span>
            <span className={styles.chip}>{t.attempts} attempt{t.attempts === 1 ? "" : "s"}</span>
            {t.completionTokens != null && <span className={styles.chip}>{t.promptTokens}→{t.completionTokens} tokens</span>}
            <span className={styles.chip}>{t.model}</span>
          </p>
        </div>
      ))}
    </main>
  );
}
