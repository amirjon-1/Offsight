// Provider-agnostic prompt templates for the Layer 3 agent chain.
// Each builder returns { system, user } as plain text — no Groq/Claude-specific
// formatting. Agents are instructed to return strict JSON, which the pipeline
// parses. Positions are metres on a center-origin 105x68 m pitch.

const JSON_ONLY =
  "Return ONLY a single valid JSON object. No markdown, no code fences, no prose outside the JSON.";

// Token-lean projection of the computed facts for the verdict/challenge agents
// (drops verbose velocity sample windows and trims proximity to the closest
// pairs). Fact-extraction still receives the full facts object.
export function compactFacts(facts) {
  const o = facts.offside || {};
  const vel = {};
  for (const [id, v] of Object.entries(facts.velocities || {}))
    vel[id] = { speed: v.speed };
  return {
    caseId: facts.caseId,
    actionClass: facts.actionClass,
    attackingTeam: facts.attackingTeam,
    defendingTeam: facts.defendingTeam,
    ball: facts.ball,
    ballAvailable: facts.ballAvailable,
    playerCounts: facts.playerCounts,
    offside: {
      lineX: o.lineX,
      complete: o.complete,
      defenderCount: o.defenderCount,
      secondLastDefender: o.secondLastDefender,
      attackersBeyond: o.attackersBeyond,
    },
    proximity: (facts.proximity || []).slice(0, 5),
    velocities: vel,
  };
}

// Compact Laws-of-the-Game reference the Rule-Retrieval agent grounds on.
export const RULEBOOK = `
LAW 11 — OFFSIDE: A player is in an offside position if any part of the head,
body or feet is in the opponents' half AND nearer to the opponents' goal line
than both the ball and the second-last opponent (the goalkeeper usually counts
as the last opponent). Being in an offside position is only an offence if, at the
moment the ball is played by a team-mate, the player becomes involved in active
play. Level with the second-last opponent or the ball = ONSIDE.

LAW 12 — FOULS: A direct free kick is awarded if a player commits any of the
following in a manner the referee considers careless, reckless or using
excessive force: charging, jumping at, kicking, pushing, striking, tackling or
tripping an opponent. Careless = insufficient attention. Reckless = disregard
for danger (caution). Excessive force = endangering safety (send off). Minimal
or incidental contact is not a foul.`.trim();

export function factExtractionPrompt(facts) {
  const system = [
    "You are the Fact-Extraction agent for a football video assistant referee.",
    "You receive precomputed spatial measurements (metres). Restate ONLY what the",
    "numbers support as neutral facts. Do NOT give a verdict or judge intent.",
    "Explicitly list any uncertainty (e.g. incomplete defender coverage).",
    JSON_ONLY,
    'Schema: {"summary": string, "keyFacts": string[], "uncertainties": string[]}',
  ].join(" ");
  const user = "Computed facts:\n" + JSON.stringify(facts, null, 2);
  return { system, user };
}

export function ruleRetrievalPrompt(actionClass, factSummary) {
  const system = [
    "You are the Rule-Retrieval agent. Given the incident type and the facts,",
    "select ONLY the Laws of the Game passages relevant to deciding this case.",
    "Quote them faithfully from the provided rulebook and explain relevance.",
    JSON_ONLY,
    'Schema: {"laws": [{"id": string, "title": string, "text": string, "whyRelevant": string}]}',
    "\n\nRULEBOOK:\n" + RULEBOOK,
  ].join(" ");
  const user = `Incident type: ${actionClass}\nEstablished facts:\n${factSummary}`;
  return { system, user };
}

export function verdictPrompt(facts, factExtraction, rules) {
  const system = [
    "You are the on-field referee. Apply the retrieved laws to the established",
    "facts and reach a decision. Base the decision strictly on the measurements;",
    "cite the decisive measurement. If coverage is incomplete, lower confidence.",
    // Ball position is often unavailable from video (the detector misses the
    // small ball). When it is, still decide from the player geometry (the
    // offside line and attackers beyond it) rather than refusing — note the
    // missing ball as an uncertainty and lower confidence accordingly.
    facts.ballAvailable === false
      ? "NOTE: ball position is UNAVAILABLE for this incident. Do NOT return 'Inconclusive' solely because the ball is missing; reason from the offside line and player positions, treat the absent ball as an uncertainty, and lower confidence."
      : "",
    JSON_ONLY,
    'Schema: {"verdict": string, "confidence": number (0-1), "reasoning": string, "decisiveFactor": string}',
  ].filter(Boolean).join(" ");
  const user = [
    "FACTS:\n" + JSON.stringify(compactFacts(facts)),
    "\nFACT SUMMARY:\n" + JSON.stringify(factExtraction),
    "\nAPPLICABLE LAWS:\n" + JSON.stringify(rules),
  ].join("\n");
  return { system, user };
}

export function challengePrompt(verdict, facts, rules) {
  const system = [
    "You are the VAR acting as devil's advocate. Argue the strongest case against",
    "the on-field verdict, but ONLY using values that actually appear in FACTS.",
    "Every objection MUST quote a specific numeric value from FACTS (a coordinate,",
    "distance in metres, margin, or velocity in m/s). Do NOT invent a 'margin of",
    "error', camera tolerance, or any number not present in FACTS. Do NOT raise",
    "generic 'not actively involved' doubts unless the velocity values in FACTS",
    "support them. If you cannot ground an objection in a specific FACTS value,",
    "omit it and return fewer objections (an empty list is acceptable).",
    "List in citedFacts the exact FACTS values you referenced.",
    JSON_ONLY,
    'Schema: {"objections": string[], "citedFacts": (number|string)[], "strongestCounter": string, "alternativeVerdict": string|null, "challengeStrength": "weak"|"moderate"|"strong"}',
  ].join(" ");
  const user = [
    "ON-FIELD VERDICT:\n" + JSON.stringify(verdict),
    "\nFACTS:\n" + JSON.stringify(compactFacts(facts)),
    "\nAPPLICABLE LAWS:\n" + JSON.stringify(rules),
  ].join("\n");
  return { system, user };
}

export function synthesisPrompt(verdict, challenge) {
  const system = [
    "You are the senior referee. Reconcile the on-field verdict and the VAR",
    "challenge into a final, explainable decision. If the challenge is strong,",
    "adjust the verdict or confidence; otherwise uphold it. Be transparent.",
    JSON_ONLY,
    'Schema: {"finalVerdict": string, "confidence": number (0-1), "reasoning": string, "keyEvidence": string[], "dissent": string|null}',
  ].join(" ");
  const user = [
    "ON-FIELD VERDICT:\n" + JSON.stringify(verdict),
    "\nVAR CHALLENGE:\n" + JSON.stringify(challenge),
  ].join("\n");
  return { system, user };
}
