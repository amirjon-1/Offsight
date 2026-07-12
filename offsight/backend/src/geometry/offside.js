// Layer 2 geometry: deterministic offside-line computation.
// Pure functions over the normalized center-origin frame schema (105x68 m),
// where X in [-52.5, 52.5] runs goal-to-goal. No LLM, no side effects.

const round3 = (n) => Math.round(n * 1000) / 1000;

// Which goal (x = +/-52.5) a team defends, inferred from its goalkeeper if
// visible, else from the mean x of its players. Returns +1 or -1, or null.
export function defendingGoalSign(players) {
  const gk = players.find((p) => p.role === "goalkeeper");
  if (gk) return gk.x >= 0 ? 1 : -1;
  if (players.length === 0) return null;
  const mean = players.reduce((s, p) => s + p.x, 0) / players.length;
  return mean >= 0 ? 1 : -1;
}

// Offside line = x of the second-last defender. The deepest defender is usually
// the goalkeeper; the line is set by the next-deepest player. The GK is included
// in the ordering, per Law 11 ("second-last opponent").
export function getOffsideLine(frame, attackingTeam) {
  const defendingTeam = attackingTeam === "left" ? "right" : "left";
  const defenders = frame.players.filter((p) => p.team === defendingTeam);
  const gkPresent = defenders.some((p) => p.role === "goalkeeper");
  if (defenders.length < 2) {
    return {
      lineX: null, defendingTeam, defenderCount: defenders.length,
      gkPresent, complete: false,
      reason: "fewer than two defenders visible",
    };
  }
  const sign = defendingGoalSign(defenders);
  // Sort most-goalward first (largest x*sign toward own goal).
  const sorted = [...defenders].sort((a, b) => b.x * sign - a.x * sign);
  const last = sorted[0];
  const secondLast = sorted[1];
  const pick = (p) => ({ id: p.id, x: p.x, y: p.y, role: p.role });
  return {
    lineX: secondLast.x,
    defendingTeam,
    ownGoalSign: sign,
    lastDefender: pick(last),
    secondLastDefender: pick(secondLast),
    defenderCount: defenders.length,
    gkPresent,
    // Line is only trustworthy if the GK and a real back line are visible.
    complete: gkPresent && defenders.length >= 3,
  };
}

// Attackers geometrically beyond the offside line (nearer the defending goal).
// Pure geometry only; it does not judge "active involvement" or ball position.
export function attackersBeyondLine(frame, attackingTeam) {
  const line = getOffsideLine(frame, attackingTeam);
  if (line.lineX === null) return { line, attackers: [] };
  const sign = line.ownGoalSign;
  const attackers = frame.players
    .filter((p) => p.team === attackingTeam)
    .filter((p) => p.x * sign > line.lineX * sign)
    .map((p) => ({
      id: p.id, x: p.x, y: p.y,
      beyondBy: round3(Math.abs(p.x - line.lineX)),
    }))
    .sort((a, b) => b.beyondBy - a.beyondBy);
  return { line, attackers };
}
