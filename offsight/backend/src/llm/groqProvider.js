// Groq provider — OpenAI-compatible chat completions via built-in fetch.
// No SDK dependency. Keys are read lazily and never logged.
import { LLMConfigError, LLMRateLimitError } from "./errors.js";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "llama-3.3-70b-versatile";
const MAX_RETRIES = 2;          // only for short per-minute limits
const MAX_BACKOFF_S = 4;        // don't retry if the advised wait exceeds this
const REQUEST_TIMEOUT_MS = 30000; // abort a hung request instead of hanging

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A daily/persistent budget (tokens/requests per day) won't clear in seconds,
// so retrying just hangs the request — detect it and fail fast.
const isPersistentLimit = (body) =>
  /per day|\bTPD\b|\bRPD\b/i.test(body || "");

// Seconds to wait before retrying a short (per-minute) 429, from the Retry-After
// header or the "try again in Xs" hint in the body.
function retryDelaySeconds(res, body, attempt) {
  let s = 1.5 * (attempt + 1);
  const header = Number(res.headers.get("retry-after"));
  const m = /try again in ([0-9.]+)s/.exec(body || "");
  if (Number.isFinite(header) && header > 0) s = header;
  else if (m) s = Number(m[1]);
  return s;
}

export async function groqComplete({ system, user, temperature, maxTokens, json }) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new LLMConfigError("GROQ_API_KEY is not set");
  const model = process.env.GROQ_MODEL || DEFAULT_MODEL;

  const body = {
    model,
    messages: [
      ...(system ? [{ role: "system", content: system }] : []),
      { role: "user", content: user },
    ],
    temperature,
    max_tokens: maxTokens,
    ...(json ? { response_format: { type: "json_object" } } : {}),
  };

  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(GROQ_URL, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey,
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (e.name === "AbortError")
        throw new Error(`Groq request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
      throw e;
    } finally {
      clearTimeout(timer);
    }

    if (res.ok) {
      const data = await res.json();
      return data.choices?.[0]?.message?.content ?? "";
    }

    const detail = await res.text().catch(() => "");
    if (res.status === 429) {
      // Daily budget exhausted — retrying is pointless; surface it immediately.
      if (isPersistentLimit(detail)) {
        throw new LLMRateLimitError(
          "Groq daily quota reached — the free daily token budget is exhausted. " +
            "Wait for the daily reset, use a different GROQ_API_KEY / GROQ_MODEL, " +
            "or set LLM_PROVIDER=claude.",
          { retryable: false }
        );
      }
      // Short per-minute limit: retry a couple of times if the wait is small.
      const wait = retryDelaySeconds(res, detail, attempt);
      if (attempt < MAX_RETRIES && wait <= MAX_BACKOFF_S) {
        console.log(`[groq] per-minute rate limit — waiting ~${wait}s then retrying (attempt ${attempt + 1}/${MAX_RETRIES})`);
        await sleep((wait + 0.2) * 1000);
        continue;
      }
      throw new LLMRateLimitError(
        `Groq rate limit reached; retry in ~${Math.ceil(wait)}s.`,
        { retryable: true, retryAfter: wait }
      );
    }
    throw new Error(`Groq API error ${res.status}: ${detail.slice(0, 200)}`);
  }
}
