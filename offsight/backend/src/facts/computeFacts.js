// Layer 3 fact layer — turns a demo case into deterministic spatial facts by
// running the Layer 2 geometry engine over the "moment of the call" frame.
// This is the ground truth the LLM agents reason over; no LLM is used here.
import {
  getOffsideLine,
  attackersBeyondLine,
  detectProximity,
  calculateVelocity,
} from "../geometry/index.js";

const CONTACT_M = 2.5; // proximity flagged as possible contact
const VEL_WINDOW = 6; // frames before the action used to estimate velocity

function frameAt(caseData, idx) {
  const exact = caseData.frames.find((f) => f.frame === idx);
  if (exact) return exact;
  return caseData.frames.reduce(
    (best, f) => (Math.abs(f.frame - idx) < Math.abs(best.frame - idx) ? f : best),
    caseData.frames[0]
  );
}

// Defending side = team of the goalkeeper nearest an endline; the attack runs
// toward that goal. Falls back to the team nearest the ball, else "left".
function inferTeams(frame) {
  const gks = frame.players.filter((p) => p.role === "goalkeeper");
  if (gks.length) {
    const deepest = gks.reduce((a, b) => (Math.abs(b.x) > Math.abs(a.x) ? b : a));
    const defendingTeam = deepest.team;
    return { defendingTeam, attackingTeam: defendingTeam === "left" ? "right" : "left" };
  }
  if (frame.ball && frame.players.length) {
    const dist = (p) => (p.x - frame.ball.x) ** 2 + (p.y - frame.ball.y) ** 2;
    const nearest = frame.players.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    const attackingTeam = nearest.team;
    return { attackingTeam, defendingTeam: attackingTeam === "left" ? "right" : "left" };
  }
  return { attackingTeam: "left", defendingTeam: "right" };
}

function velocityWindow(caseData, actionFrame) {
  return caseData.frames.filter(
    (f) => f.frame >= actionFrame - VEL_WINDOW && f.frame <= actionFrame
  );
}

export function computeFacts(caseData) {
  const actionFrame = caseData.action_frame;
  const frame = frameAt(caseData, actionFrame);
  const { attackingTeam, defendingTeam } = inferTeams(frame);

  const counts = { left: 0, right: 0 };
  for (const p of frame.players) if (counts[p.team] != null) counts[p.team] += 1;

  const proximity = detectProximity(frame, CONTACT_M);

  // Offside geometry (meaningful for Offside cases; still computed elsewhere).
  const { line, attackers } = attackersBeyondLine(frame, attackingTeam);

  // Velocities for the players that matter to the call: attackers beyond the
  // line, the second-last defender, and the closest proximity pair.
  const window = velocityWindow(caseData, actionFrame);
  const keyIds = new Set();
  for (const a of attackers) keyIds.add(a.id);
  if (line.secondLastDefender) keyIds.add(line.secondLastDefender.id);
  if (proximity[0]) {
    keyIds.add(proximity[0].a.id);
    keyIds.add(proximity[0].b.id);
  }
  const velocities = {};
  for (const id of keyIds) {
    const v = calculateVelocity(window, id);
    if (v) velocities[id] = v;
  }

  return {
    caseId: caseData.id,
    actionClass: caseData.action_class,
    difficulty: caseData.difficulty,
    fps: caseData.fps,
    actionFrame,
    timestamp: frame.timestamp,
    pitch: caseData.pitch,
    attackingTeam,
    defendingTeam,
    playerCounts: counts,
    ball: frame.ball,
    ballAvailable: frame.ball != null,
    offside: {
      lineX: line.lineX,
      secondLastDefender: line.secondLastDefender ?? null,
      lastDefender: line.lastDefender ?? null,
      defenderCount: line.defenderCount,
      gkPresent: line.gkPresent,
      complete: line.complete,
      attackersBeyond: attackers,
    },
    proximity,
    velocities,
  };
}
