// Single LLM entry point (OpenAI-compatible; DeepSeek on Luminal).
//
// llm()          -> string, same signature as always (every existing caller works unchanged)
// llmDetailed()  -> string + metrics (latency, attempts, token usage), used for decision traces
//
// Reliability: per-request timeout, up to 3 attempts with exponential backoff + jitter
// (Luminal returns 429 when too many calls run at once), and a guard that never
// returns an empty reply. Set LLM_MOCK=1 to run with no network/keys (tests, CI, load tests).

export interface LlmResult {
  text: string;
  model: string;
  latencyMs: number;
  attempts: number;
  promptTokens?: number;
  completionTokens?: number;
}

const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS ?? 30000); // per attempt
// Total time budget across all attempts. Must stay under the Vercel function limit
// (maxDuration = 60s in the tick route) so a slow LLM fails cleanly instead of being killed.
const BUDGET_MS = Number(process.env.LLM_BUDGET_MS ?? 50000);
const MAX_ATTEMPTS = 3;

async function callLlm(system: string, user: string, timeoutMs: number): Promise<Response> {
  const baseUrl = (process.env.LLM_BASE_URL ?? "").replace(/\/$/, "");
  const apiKey = process.env.LLM_API_KEY ?? "";
  const model = process.env.LLM_MODEL ?? "";

  return fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.7,
      // DeepSeek spends ~300-1500 tokens reasoning before it answers;
      // at low caps the answer was often cut off or empty.
      max_tokens: 4000,
    }),
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// 1s, 2s, 4s ... plus up to 500ms of jitter so parallel callers don't retry in lockstep
const backoff = (attempt: number) => 1000 * 2 ** (attempt - 1) + Math.random() * 500;

async function mockLlm(user: string): Promise<LlmResult> {
  const delay = Number(process.env.LLM_MOCK_DELAY_MS ?? 50);
  await sleep(delay);
  // test hook: lets tests exercise the failure path (card must be released, error traced)
  if (user.includes("[mock-fail]")) throw new Error("mock LLM failure");
  // committee-style reply so side effects that parse "Send: '...'" are exercised too
  const title = user.replace(/^Title:\s*/, "").split("\n")[0].slice(0, 40);
  return {
    text: `URGENT — Jordan, backup Sam — Send: 'Jordan, please handle: ${title}'`,
    model: "mock",
    latencyMs: delay,
    attempts: 1,
    promptTokens: 0,
    completionTokens: 0,
  };
}

export async function llmDetailed(system: string, user: string): Promise<LlmResult> {
  if (process.env.LLM_MOCK === "1") return mockLlm(user);

  const started = Date.now();
  let lastErr = "unknown error";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await callLlm(system, user, Math.min(TIMEOUT_MS, BUDGET_MS - (Date.now() - started)));
      if (!res.ok) {
        lastErr = `HTTP ${res.status} — ${(await res.text()).slice(0, 300)}`;
        // 4xx other than 429 won't get better by retrying
        if (res.status !== 429 && res.status < 500) break;
      } else {
        const data = (await res.json()) as {
          choices: { message: { content: string } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        // reasoning_content is the chain-of-thought (we discard it); content is the answer
        const raw = data.choices?.[0]?.message?.content ?? "";
        const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
        if (text) {
          return {
            text,
            model: process.env.LLM_MODEL ?? "",
            latencyMs: Date.now() - started,
            attempts: attempt,
            promptTokens: data.usage?.prompt_tokens,
            completionTokens: data.usage?.completion_tokens,
          };
        }
        lastErr = "empty reply";
      }
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e); // timeout / network
    }
    if (attempt < MAX_ATTEMPTS) {
      const wait = backoff(attempt);
      // not enough budget left for a pause plus a meaningful retry: give up now
      if (Date.now() - started + wait > BUDGET_MS - 5000) break;
      await sleep(wait);
    }
  }

  // Throwing (never posting a blank card) lets the worker release the card for a retry
  throw new Error(`LLM request failed after retries: ${lastErr}`);
}

export async function llm(system: string, user: string): Promise<string> {
  return (await llmDetailed(system, user)).text;
}
