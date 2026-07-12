// Layer 2 geometry: proximity / contact detection between players.
// Pure functions over the normalized frame schema (positions in metres).

const round3 = (n) => Math.round(n * 1000) / 1000;

// Euclidean distance (metres) between two positioned entities {x, y}.
export function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// All player pairs within `threshold` metres of each other, closest first.
// Flags whether each pair is same-team (2.0 m ~ plausible contact distance).
export function detectProximity(frame, threshold = 2.0) {
  const players = frame.players;
  const pairs = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const d = distance(players[i], players[j]);
      if (d <= threshold) {
        pairs.push({
          a: { id: players[i].id, team: players[i].team },
          b: { id: players[j].id, team: players[j].team },
          distance: round3(d),
          sameTeam: players[i].team === players[j].team,
        });
      }
    }
  }
  pairs.sort((p, q) => p.distance - q.distance);
  return pairs;
}
