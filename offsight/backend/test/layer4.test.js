// Layer 4 unit tests — deterministic consistency guard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { computeFacts } from "../src/facts/computeFacts.js";
import {
  deterministicOffsideVerdict,
  validateObjections,
  guardConsistency,
  isOffsideVerdict,
} from "../src/agents/consistencyGuard.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = path.join(__dirname, "..", "data", "demo-cases");
const loadCase = async (id) =>
  JSON.parse(await readFile(path.join(DEMO_DIR, `${id}.json`), "utf8"));

test("isOffsideVerdict distinguishes offside from onside phrasing", () => {
  assert.equal(isOffsideVerdict("Offside"), true);
  assert.equal(isOffsideVerdict("no offside"), false);
  assert.equal(isOffsideVerdict("onside"), false);
  assert.equal(isOffsideVerdict("Not offside"), false);
});

test("deterministicOffsideVerdict returns offside for SNGS-117 geometry", async () => {
  const facts = computeFacts(await loadCase("SNGS-117"));
  const geom = deterministicOffsideVerdict(facts);
  assert.equal(geom.verdict, "offside");
  assert.equal(geom.complete, true);
  assert.ok(geom.margin > 0.05);
});

// Synthetic facts with controlled numbers so grounding checks are deterministic
// (no coincidental collisions with real coordinate values).
const syntheticOffsideFacts = () => ({
  caseId: "SYN-1",
  actionClass: "Offside",
  offside: {
    lineX: 35.68,
    complete: true,
    gkPresent: true,
    defenderCount: 6,
    secondLastDefender: { id: 7, x: 35.68, y: -15.71, role: "player" },
    attackersBeyond: [{ id: 29, x: 36.095, y: -13.428, beyondBy: 0.415 }],
  },
  velocities: { 29: { speed: 7.34, vx: 7.1, vy: 1.8 } },
});

test("validateObjections flags invented numbers and generic claims", () => {
  const facts = syntheticOffsideFacts();
  const challenge = {
    objections: [
      "There is a 2.5 m margin of error in the tracking data", // invented
      "The attacker was not actively involved in the play", // generic, no number
      "The attacker is only 0.415 m beyond the line", // grounded (real value)
    ],
  };
  const checks = validateObjections(facts, challenge);
  assert.equal(checks[0].grounded, false);
  assert.equal(checks[1].grounded, false);
  assert.equal(checks[1].issue.includes("generic"), true);
  assert.equal(checks[2].grounded, true);
});

test("guardConsistency OVERRIDES an unjustified onside reversal", () => {
  const facts = syntheticOffsideFacts();
  const result = {
    agents: {
      challenge: {
        objections: ["Assuming a 2.0 m margin of error, the call is too close"],
      },
    },
    final: { finalVerdict: "onside", confidence: 0.6, reasoning: "too close" },
  };
  const guard = guardConsistency(facts, result);
  assert.equal(guard.overridden, true);
  assert.equal(guard.agreesWithGeometry, false);
  assert.equal(isOffsideVerdict(guard.finalVerdict.finalVerdict), true);
  assert.equal(guard.ungroundedCount, 1);
  assert.ok(guard.warnings.length >= 1);
  assert.equal(guard.finalVerdict.overriddenFrom, "onside");
});

test("guardConsistency does NOT override a verdict that matches geometry", () => {
  const facts = syntheticOffsideFacts();
  const result = {
    agents: { challenge: { objections: [] } },
    final: { finalVerdict: "offside", confidence: 0.8, reasoning: "beyond line" },
  };
  const guard = guardConsistency(facts, result);
  assert.equal(guard.overridden, false);
  assert.equal(guard.agreesWithGeometry, true);
  assert.equal(guard.finalVerdict.finalVerdict, "offside");
});
