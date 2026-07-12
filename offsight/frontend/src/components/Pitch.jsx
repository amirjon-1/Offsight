// Top-down broadcast-style pitch (SVG). Center-origin 105x68 m: X runs
// goal-to-goal in [-52.5, 52.5], Y across in [-34, 34] (drawn inverted so +Y is
// up). Renders players by team, the ball, and — when analysis is present — the
// offside line and the offside player's sub-metre margin.
const LEN = 105, WID = 68, SCALE = 8, PAD = 22;
const W = LEN * SCALE + PAD * 2;
const H = WID * SCALE + PAD * 2;
const TEAM = { left: "#2f7fe0", right: "#e0452f" };

const tx = (x) => (x + LEN / 2) * SCALE + PAD;
const ty = (y) => (WID / 2 - y) * SCALE + PAD;

function Markings() {
  const line = { stroke: "rgba(255,255,255,0.75)", strokeWidth: 1.5, fill: "none" };
  const boxes = [-1, 1].flatMap((s) => [
    <rect key={"pa" + s} {...line}
      x={s === -1 ? tx(-LEN / 2) : tx(LEN / 2 - 16.5)} y={ty(20.15)}
      width={16.5 * SCALE} height={40.3 * SCALE} />,
    <rect key={"ga" + s} {...line}
      x={s === -1 ? tx(-LEN / 2) : tx(LEN / 2 - 5.5)} y={ty(9.16)}
      width={5.5 * SCALE} height={18.32 * SCALE} />,
  ]);
  return (
    <g>
      <rect x={tx(-LEN / 2)} y={ty(WID / 2)} width={LEN * SCALE} height={WID * SCALE} {...line} />
      <line x1={tx(0)} y1={ty(WID / 2)} x2={tx(0)} y2={ty(-WID / 2)} {...line} />
      <circle cx={tx(0)} cy={ty(0)} r={9.15 * SCALE} {...line} />
      <circle cx={tx(0)} cy={ty(0)} r={2} fill="rgba(255,255,255,0.75)" />
      {boxes}
    </g>
  );
}

function OffsideOverlay({ offside }) {
  if (!offside || offside.lineX == null) return null;
  const x = tx(offside.lineX);
  const beyond = offside.attackersBeyond || [];
  const sld = offside.secondLastDefender;
  const labelRight = x > W - 90;
  return (
    <g>
      <line x1={x} y1={ty(WID / 2)} x2={x} y2={ty(-WID / 2)}
        stroke="#ffd000" strokeWidth={2} strokeDasharray="7 5" />
      <rect x={labelRight ? x - 82 : x + 5} y={ty(WID / 2) + 6} width={77}
        height={16} rx={3} fill="rgba(0,0,0,0.55)" />
      <text x={labelRight ? x - 78 : x + 9} y={ty(WID / 2) + 18}
        fill="#ffd000" fontSize={11}>offside line</text>
      {sld && (
        <g>
          <circle cx={tx(sld.x)} cy={ty(sld.y)} r={SCALE * 1.7} fill="none"
            stroke="#ffd000" strokeWidth={2} />
          <text x={tx(sld.x)} y={ty(sld.y) + SCALE * 2.6} fill="#ffd000"
            fontSize={10} textAnchor="middle">2nd-last def</text>
        </g>
      )}
      {beyond.map((a) => (
        <g key={a.id}>
          <line x1={tx(a.x)} y1={ty(a.y)} x2={x} y2={ty(a.y)}
            stroke="#ff2d55" strokeWidth={2} />
          <circle cx={tx(a.x)} cy={ty(a.y)} r={SCALE * 1.7} fill="none"
            stroke="#ff2d55" strokeWidth={2} />
          <text x={(tx(a.x) + x) / 2} y={ty(a.y) - 8} fill="#ff2d55"
            fontSize={11} textAnchor="middle">
            +{a.beyondBy.toFixed(2)} m
          </text>
        </g>
      ))}
    </g>
  );
}

function Player({ p }) {
  const gk = p.role === "goalkeeper";
  return (
    <g>
      <circle cx={tx(p.x)} cy={ty(p.y)} r={SCALE * 1.25}
        fill={TEAM[p.team] || "#888"} stroke={gk ? "#ffd000" : "#fff"}
        strokeWidth={gk ? 2.5 : 1} />
      <text x={tx(p.x)} y={ty(p.y) + 3.5} textAnchor="middle" fontSize={9}
        fill="#fff" style={{ pointerEvents: "none" }}>{p.id}</text>
    </g>
  );
}

export default function Pitch({ frame, offside, ball }) {
  if (!frame) return <div className="pitch-empty">Select a case to view the pitch.</div>;
  // `ball` (gap-filled/interpolated) overrides the raw per-frame ball when given.
  const b = ball !== undefined ? ball : frame.ball;
  return (
    <svg className="pitch" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label="Top-down pitch reconstruction">
      <rect x={0} y={0} width={W} height={H} fill="#1f6f3f" rx={8} />
      <Markings />
      <OffsideOverlay offside={offside} />
      {frame.players.map((p) => <Player key={p.id + p.team} p={p} />)}
      {b && (
        <circle cx={tx(b.x)} cy={ty(b.y)} r={SCALE * 0.7}
          fill="#111" stroke="#fff" strokeWidth={1.2}
          opacity={b.estimated ? 0.5 : 1} />
      )}
    </svg>
  );
}
