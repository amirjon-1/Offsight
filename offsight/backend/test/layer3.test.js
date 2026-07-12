// Layer 3 unit tests — deterministic fact computation + pipeline orchestration.
// The pipeline test injects a stub LLM (no network / no API key required).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { computeFacts } from "../src/facts/computeFacts.js";
import { runPipeline, parseJson } from "../src/agents/pipeline.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = path.join(__dirname, "..", "data", "demo-cases");

async function loadCase(id) {
  return JSON.parse(await readFile(path.join(DEMO_DIR, `${id}.json`), "utf8"));
}

test("computeFacts derives offside geometry for SNGS-117", async () => {
  const facts = computeFacts(await loadCase("SNGS-117"));
  assert.equal(facts.caseId, "SNGS-117");
  assert.equal(facts.actionClass, "Offside");
  assert.equal(facts.defendingTeam, "right"); // GK-based inference
  assert.equal(facts.attackingTeam, "left");
  assert.equal(typeof facts.offside.lineX, "number");
  assert.equal(facts.offside.complete, true);
  assert.ok(facts.offside.attackersBeyond.length >= 1);
  assert.ok(Array.isArray(facts.proximity));
});

test("computeFacts produces velocities for key players", async () => {
  const facts = computeFacts(await loadCase("SNGS-134"));
  const beyond = facts.offside.attackersBeyond;
  assert.ok(beyond.length >= 1);
  // At least one tracked key player should have a velocity sample.
  assert.ok(Object.keys(facts.velocities).length >= 1);
});

test("parseJson tolerates code fences and surrounding prose", () => {
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJson('sure:\n{"b":2}\ndone'), { b: 2 });
});

test("runPipeline chains all five agents in order via injected LLM", async () => {
  const seen = [];
  // Stub returns canned JSON keyed on the schema each agent asks for.
  const call = async ({ system }) => {
    if (system.includes("Fact-Extraction")) {
      seen.push("fx");
      return '{"summary":"s","keyFacts":["f"],"uncertainties":[]}';
    }
    if (system.includes("Rule-Retrieval")) {
      seen.push("rr");
      return '{"laws":[{"id":"11","title":"Offside","text":"...","whyRelevant":"r"}]}';
    }
    if (system.includes("on-field referee")) {
      seen.push("vd");
      return '{"verdict":"offside","confidence":0.7,"reasoning":"r","decisiveFactor":"line"}';
    }
    if (system.includes("devil's advocate")) {
      seen.push("ch");
      return '{"objections":["margin"],"strongestCounter":"c","alternativeVerdict":null,"challengeStrength":"weak"}';
    }
    seen.push("sy");
    return '{"finalVerdict":"offside","confidence":0.72,"reasoning":"r","keyEvidence":["e"],"dissent":null}';
  };

  const facts = computeFacts(await loadCase("SNGS-117"));
  const result = await runPipeline(facts, { call });

  assert.deepEqual(seen, ["fx", "rr", "vd", "ch", "sy"]);
  assert.equal(result.caseId, "SNGS-117");
  assert.equal(result.agents.verdict.verdict, "offside");
  assert.equal(result.final.finalVerdict, "offside");
  assert.equal(result.timings.length, 5);
});
