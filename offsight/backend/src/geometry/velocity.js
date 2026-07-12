// Layer 2 geometry: basic trajectory / velocity helper.
// Pure functions over an ordered window of frames carrying `timestamp` (seconds).

const round3 = (n) => Math.round(n * 1000) / 1000;

function playerAt(frame, playerId) {
  return frame.players.find((p) => p.id === playerId) || null;
}

// Average velocity (m/s) of a player across the provided frame window, measured
// from the first to the last frame in which the player appears. Returns null if
// the player is seen in fewer than two frames or the time delta is non-positive.
export function calculateVelocity(frames, playerId) {
  const samples = [];
  for (const f of frames) {
    const p = playerAt(f, playerId);
    if (p) samples.push({ t: f.timestamp, x: p.x, y: p.y });
  }
  if (samples.length < 2) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const dt = last.t - first.t;
  if (dt <= 0) return null;
  const vx = (last.x - first.x) / dt;
  const vy = (last.y - first.y) / dt;
  const speed = Math.sqrt(vx * vx + vy * vy);
  return {
    playerId,
    vx: round3(vx), vy: round3(vy), speed: round3(speed),
    samples: samples.length, dt: round3(dt),
    from: { t: first.t, x: first.x, y: first.y },
    to: { t: last.t, x: last.x, y: last.y },
  };
}
