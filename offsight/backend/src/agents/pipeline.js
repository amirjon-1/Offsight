// Layer 3 multi-agent reasoning pipeline.
// Chain: Fact-Extraction -> Rule-Retrieval -> Verdict -> Challenge -> Synthesis.
// Provider-agnostic: it depends only on a `call({system,user,json,...})` fn,
// which defaults to the real LLM client but can be injected for testing.
import { callAgent } from "../llm/client.js";
import {
  factExtractionPrompt,
  ruleRetrievalPrompt,
  verdictPrompt,
  challengePrompt,
  synthesisPrompt,
} from "./prompts.js";
import { guardConsistency } from "./consistencyGuard.js";

// Tolerant JSON parse: strips code fences and grabs the outermost object if the
// model wrapped the JSON in prose despite instructions.
export function parseJson(text) {
  if (typeof text !== "string") return text;
  let t = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(t);
  } catch {
    const s = t.indexOf("{");
    const e = t.lastIndexOf("}");
    if (s !== -1 && e > s) return JSON.parse(t.slice(s, e + 1));
    throw new Error("agent did not return valid JSON");
  }
}

const RETRY_NOTE =
  "\n\nIMPORTANT: your previous reply was not valid JSON. Reply with ONLY the " +
  "JSON object described above — no prose, no code fences.";

// A malformed-JSON retry is worth it; a rate limit / config error is not (it
// will fail identically), so we skip straight to the fallback and record why.
const isProviderError = (e) =>
  e && (e.name === "LLMRateLimitError" || e.name === "LLMConfigError");

// Runs one agent with a single retry on malformed JSON, then a graceful
// fallback (never throws) so one bad model reply can't 500 the whole request.
// The failure reason is attached so the pipeline can explain a degraded run.
async function runAgent(call, name, { system, user }, { fallback = {}, ...opts } = {}) {
  const started = Date.now();
  const attempt = async (u) => parseJson(await call({ system, user: u, json: true, ...opts }));
  const degrade = (err) => ({
    name, output: fallback, ms: Date.now() - started, degraded: true,
    error: err?.message, rateLimited: err?.name === "LLMRateLimitError",
  });
  try {
    return { name, output: await attempt(user), ms: Date.now() - started };
  } catch (e1) {
    if (isProviderError(e1)) return degrade(e1);
    try {
      return { name, output: await attempt(user + RETRY_NOTE), ms: Date.now() - started, retried: true };
    } catch (e2) {
      return degrade(e2);
    }
  }
}

// Low temperatures keep verdicts reproducible for the demo; the challenge gets a
// touch of latitude so it still surfaces genuine objections.
const TEMP = { fx: 0, rr: 0, vd: 0, ch: 0.1, sy: 0 };

export async function runPipeline(facts, { call = callAgent } = {}) {
  const steps = [];
  const t0 = Date.now();

  // Logs each agent as it finishes so a slow/degraded step is visible in the
  // server terminal (which agent, how long, and why if it fell back).
  const record = (s) => {
    const status = s.rateLimited ? "RATE-LIMITED" : s.degraded ? "DEGRADED" : s.retried ? "OK (retried)" : "OK";
    let line = `[pipeline] ${facts.caseId} · ${s.name}: ${s.ms}ms ${status}`;
    if (s.error) line += ` — ${s.error}`;
    console.log(line);
    steps.push(s);
    return s;
  };

  console.log(`[pipeline] ${facts.caseId} · start (${facts.actionClass})`);

  const fx = record(await runAgent(call, "fact-extraction", factExtractionPrompt(facts), {
    temperature: TEMP.fx,
    fallback: { summary: "", keyFacts: [], uncertainties: ["fact-extraction unavailable"] },
  }));

  const rr = record(await runAgent(
    call,
    "rule-retrieval",
    ruleRetrievalPrompt(facts.actionClass, JSON.stringify(fx.output)),
    { temperature: TEMP.rr, fallback: { laws: [] } }
  ));

  const vd = record(await runAgent(call, "verdict", verdictPrompt(facts, fx.output, rr.output), {
    temperature: TEMP.vd,
    fallback: { verdict: null, confidence: 0, reasoning: "verdict unavailable", decisiveFactor: null },
  }));

  const ch = record(await runAgent(call, "challenge", challengePrompt(vd.output, facts, rr.output), {
    temperature: TEMP.ch,
    fallback: { objections: [], citedFacts: [], strongestCounter: "", alternativeVerdict: null, challengeStrength: "weak" },
  }));

  const sy = record(await runAgent(call, "synthesis", synthesisPrompt(vd.output, ch.output), {
    temperature: TEMP.sy,
    fallback: { finalVerdict: vd.output?.verdict ?? null, confidence: 0, reasoning: "synthesis unavailable", keyEvidence: [], dissent: null },
  }));

  console.log(`[pipeline] ${facts.caseId} · done in ${Date.now() - t0}ms`);

  const result = {
    caseId: facts.caseId,
    facts,
    agents: {
      factExtraction: fx.output,
      ruleRetrieval: rr.output,
      verdict: vd.output,
      challenge: ch.output,
      synthesis: sy.output,
    },
    final: sy.output,
    degraded: steps.filter((s) => s.degraded).map((s) => s.name),
    timings: steps.map((s) => ({ agent: s.name, ms: s.ms })),
  };

  // If the model was rate-limited, say so explicitly (the verdict then rests on
  // the deterministic geometry, if the case has any).
  const limited = steps.find((s) => s.rateLimited);
  if (limited) {
    result.rateLimited = true;
    result.rateLimitDetail = limited.error;
  }

  // Layer 4: deterministic consistency guard. Overrides an unjustified LLM
  // reversal so the final verdict can never contradict unambiguous geometry.
  const consistency = guardConsistency(facts, result);
  result.consistency = consistency;
  result.final = consistency.finalVerdict;
  return result;
}
