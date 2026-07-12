// Layer 4 — deterministic consistency guard.
// The adversarial Challenge/Synthesis steps can hallucinate (invent a "margin
// of error", ignore velocity data) and flip a verdict away from the geometry.
// This module derives the ground-truth verdict from the deterministic facts,
// validates each Challenge objection against the real fact values, and OVERRIDES
// any Synthesis reversal that contradicts unambiguous, complete-coverage geometry.

const EPS = 0.05; // metres; "level with" the line is onside (Law 11)
const round3 = (n) => Math.round(n * 1000) / 1000;

export function isOffsideVerdict(text) {
  if (typeof text !== "string") return false;
  const t = text.toLowerCase();
  if (/(no|not|non)[\s-]?offside/.test(t) || t.includes("onside")) return false;
  return t.includes("offside");
}

// Deterministic offside outcome from the geometry, or an incomplete marker when
// coverage is too poor to force a decision (we then never override).
export function deterministicOffsideVerdict(facts) {
  if (facts.actionClass !== "Offside") return null;
  const o = facts.offside;
  if (!o || !o.complete || o.lineX === null) {
    return { verdict: null, complete: false, reason: "defender line not fully visible" };
  }
  const beyond = o.attackersBeyond || [];
  const margin = round3(beyond.reduce((m, a) => Math.max(m, a.beyondBy), 0));
  if (beyond.length > 0 && margin > EPS) {
    return { verdict: "offside", complete: true, margin, attacker: beyond[0] };
  }
  return { verdict: "no offside", complete: true, margin };
}

function collect(node, acc) {
  if (typeof node === "number") acc.push(round3(node));
  else if (Array.isArray(node)) node.forEach((v) => collect(v, acc));
  else if (node && typeof node === "object")
    Object.values(node).forEach((v) => collect(v, acc));
}
export function factNumbers(facts) {
  const acc = [];
  collect(facts, acc);
  return acc;
}

function numbersIn(text) {
  return (String(text).match(/-?[0-9]+(\.[0-9]+)?/g) || []).map(Number);
}
function nearAny(n, set) {
  // Tight tolerance: a cited value counts as grounded only if it closely matches
  // a real fact number. Loose matching would let invented round numbers (e.g. a
  // fabricated "0.5 m margin") coincidentally pass.
  const tol = Math.max(0.05, Math.abs(n) * 0.02);
  return set.some((f) => Math.abs(f - n) <= tol);
}

// Each objection is "grounded" only if it cites >=1 numeric value that actually
// exists in the facts. Numberless objections are generic/unsupported.
export function validateObjections(facts, challenge) {
  const nums = factNumbers(facts);
  const objections = (challenge && challenge.objections) || [];
  return objections.map((obj) => {
    const text = typeof obj === "string" ? obj : JSON.stringify(obj);
    const cited = numbersIn(text);
    const grounded = cited.length > 0 && cited.every((n) => nearAny(n, nums));
    return {
      objection: text,
      citedNumbers: cited,
      grounded,
      issue:
        cited.length === 0
          ? "no specific fact value cited (generic)"
          : grounded
            ? null
            : "cites value(s) not present in the facts",
    };
  });
}

export function guardConsistency(facts, result) {
  const geom = deterministicOffsideVerdict(facts);
  const objectionChecks = validateObjections(facts, result.agents?.challenge);
  const ungrounded = objectionChecks.filter((o) => !o.grounded);
  const finalText = result.final?.finalVerdict ?? "";
  const warnings = [];
  let corrected = null;

  if (geom && geom.verdict) {
    const finalIsOffside = isOffsideVerdict(finalText);
    const geomIsOffside = geom.verdict === "offside";
    const finalMissing = !finalText || !String(finalText).trim();
    if (finalMissing || finalIsOffside !== geomIsOffside) {
      warnings.push(
        `Final verdict "${finalText}" contradicts deterministic geometry ` +
          `"${geom.verdict}" (margin ${geom.margin} m).`
      );
      if (objectionChecks.length && ungrounded.length === objectionChecks.length) {
        warnings.push(
          "Reversal rejected: every Challenge objection is ungrounded in the facts."
        );
      }
      corrected = {
        finalVerdict: geom.verdict,
        confidence: 0.92,
        reasoning:
          `Consistency-guard override: deterministic geometry is authoritative ` +
          `(coverage complete; ` +
          (geom.attacker
            ? `attacker ${geom.attacker.id} is ${geom.margin} m beyond the ` +
              `second-last defender`
            : `no attacker beyond the second-last defender`) +
          `). The LLM reversal relied on objections not supported by the facts.`,
        keyEvidence: [
          `offside lineX = ${facts.offside.lineX} m`,
          `margin beyond line = ${geom.margin} m`,
        ],
        dissent: result.final?.reasoning ?? null,
        overriddenFrom: finalText || null,
      };
    }
  }

  return {
    geometryVerdict: geom,
    objectionChecks,
    ungroundedCount: ungrounded.length,
    agreesWithGeometry: corrected === null,
    overridden: corrected !== null,
    warnings,
    finalVerdict: corrected || result.final,
  };
}
