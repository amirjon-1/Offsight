// 3D broadcast reconstruction of a tracked frame. Same props as the 2D Pitch
// (frame, ball, offside). Center-origin 105x68 m data maps to the scene as
// scene.x = data.x, scene.z = -data.y (ground plane, +y up). Lazy-loaded so the
// three.js bundle only lands when the user switches to the 3D view.
import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, ContactShadows } from "@react-three/drei";
import * as THREE from "three";
import PlayerModel from "./PlayerModel.jsx";

const LEN = 105, WID = 68;
const sz = (y) => -y; // data y -> scene z
const _axis = new THREE.Vector3(); // scratch for ball roll axis

// Grass stripes + white line markings, drawn once onto a canvas texture (10px/m)
// so the whole pitch is a single mesh. Mirrors the 2D Pitch markings.
function usePitchTexture() {
  return useMemo(() => {
    const S = 10;
    const c = document.createElement("canvas");
    c.width = LEN * S; c.height = WID * S;
    const g = c.getContext("2d");
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 2 ? "#2c8a4d" : "#278044";
      g.fillRect((i * LEN * S) / 12, 0, (LEN * S) / 12 + 1, WID * S);
    }
    const X = (x) => (x + LEN / 2) * S;
    const Y = (y) => (WID / 2 - y) * S;
    g.strokeStyle = "rgba(255,255,255,0.82)"; g.lineWidth = 3;
    g.strokeRect(X(-LEN / 2), Y(WID / 2), LEN * S, WID * S);
    g.beginPath(); g.moveTo(X(0), Y(WID / 2)); g.lineTo(X(0), Y(-WID / 2)); g.stroke();
    g.beginPath(); g.arc(X(0), Y(0), 9.15 * S, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(X(0), Y(0), 5, 0, Math.PI * 2); g.fillStyle = "rgba(255,255,255,0.82)"; g.fill();
    for (const s of [-1, 1]) {
      g.strokeRect(s === -1 ? X(-LEN / 2) : X(LEN / 2 - 16.5), Y(20.15), 16.5 * S, 40.3 * S);
      g.strokeRect(s === -1 ? X(-LEN / 2) : X(LEN / 2 - 5.5), Y(9.16), 5.5 * S, 18.32 * S);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 16; tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);
}

// White ball with a few dark pentagons — reads as a football without an asset.
function useBallTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = "#fbfbfd"; g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#161a24";
    for (const [x, y] of [[128, 54], [52, 150], [204, 150], [92, 232], [176, 236]]) {
      g.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        g[i ? "lineTo" : "moveTo"](x + Math.cos(a) * 22, y + Math.sin(a) * 22);
      }
      g.closePath(); g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4; tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);
}

function Ball({ ball }) {
  const tex = useBallTexture();
  const ref = useRef();
  const seated = useRef(false);
  useFrame((_, dt) => {
    const m = ref.current;
    if (!m || !ball) return;
    const tx = ball.x, tz = sz(ball.y);
    if (!seated.current) { m.position.set(tx, 0.22, tz); seated.current = true; }
    const k = 1 - Math.exp(-9 * dt);
    const nx = m.position.x + (tx - m.position.x) * k;
    const nz = m.position.z + (tz - m.position.z) * k;
    // Roll about the axis perpendicular to travel so the ball reads as rolling.
    const dx = nx - m.position.x, dz = nz - m.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-5) m.rotateOnWorldAxis(_axis.set(-dz, 0, dx).normalize(), dist / 0.22);
    m.position.x = nx; m.position.z = nz;
  });
  if (!ball) return null;
  return (
    <mesh ref={ref} position={[ball.x, 0.22, sz(ball.y)]} castShadow>
      <sphereGeometry args={[0.22, 32, 32]} />
      <meshStandardMaterial map={tex} transparent opacity={ball.estimated ? 0.45 : 1}
        roughness={0.35} metalness={0.05} />
    </mesh>
  );
}

function Ring({ x, y, color }) {
  return (
    <mesh position={[x, 0.04, sz(y)]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.55, 0.78, 28]} />
      <meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={0.95} />
    </mesh>
  );
}

function OffsideOverlay3D({ offside }) {
  if (!offside || offside.lineX == null) return null;
  const x = offside.lineX;
  const sld = offside.secondLastDefender;
  return (
    <group>
      <mesh position={[x, 1.1, 0]}>
        <planeGeometry args={[WID, 2.2]} />
        <meshBasicMaterial color="#ffd000" transparent opacity={0.22} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[x, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.25, WID]} />
        <meshBasicMaterial color="#ffd000" />
      </mesh>
      {sld && <Ring x={sld.x} y={sld.y} color="#ffd000" />}
      {(offside.attackersBeyond || []).map((a) => <Ring key={a.id} x={a.x} y={a.y} color="#ff2d55" />)}
    </group>
  );
}

// Per-player motion from the previous frame: a normalised speed (0..1, where ~1
// is a sprint) and a heading (rotation about Y so the model faces its travel
// direction). Keyed by id+team so it survives ids reused across the two teams.
function useMotion(frame, prevFrame) {
  return useMemo(() => {
    const m = {};
    const prev = prevFrame?.players || [];
    for (const p of frame?.players || []) {
      const q = prev.find((pp) => pp.id === p.id && pp.team === p.team);
      if (!q) { m[p.id + p.team] = { speed: 0, heading: 0 }; continue; }
      const dx = p.x - q.x, dz = sz(p.y) - sz(q.y);
      const dist = Math.hypot(dx, dz);
      m[p.id + p.team] = {
        speed: Math.min(1, dist / 0.25),          // ~0.25 m/frame ≈ full sprint
        heading: dist > 0.02 ? Math.atan2(dx, dz) : (m[p.id + p.team]?.heading || 0),
      };
    }
    return m;
  }, [frame, prevFrame]);
}

// For a Foul case, tag the closest pair of opposing players to the ball: the one
// nearer the ball lunges (tackle pose), the other goes down (fall pose).
function useFoulPair(frame, ball, active) {
  return useMemo(() => {
    if (!active || !ball || !frame?.players) return {};
    let best = null;
    const ps = frame.players.filter((p) => p.role !== "goalkeeper");
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        if (ps[i].team === ps[j].team) continue;
        const d = Math.hypot(ps[i].x - ps[j].x, ps[i].y - ps[j].y);
        const near = Math.min(
          Math.hypot(ps[i].x - ball.x, ps[i].y - ball.y),
          Math.hypot(ps[j].x - ball.x, ps[j].y - ball.y),
        );
        const score = d + near * 0.5;
        if (d < 3.5 && (!best || score < best.score)) best = { a: ps[i], b: ps[j], score };
      }
    }
    if (!best) return {};
    const da = Math.hypot(best.a.x - ball.x, best.a.y - ball.y);
    const db = Math.hypot(best.b.x - ball.x, best.b.y - ball.y);
    const tackler = da <= db ? best.a : best.b;
    const victim = da <= db ? best.b : best.a;
    return { [tackler.id + tackler.team]: "tackle", [victim.id + victim.team]: "fall" };
  }, [frame, ball, active]);
}

export default function Pitch3D({ frame, ball, offside, prevFrame, foulActive }) {
  const tex = usePitchTexture();
  const motion = useMotion(frame, prevFrame);
  const b = ball !== undefined ? ball : frame?.ball;
  const fouls = useFoulPair(frame, b, foulActive);
  if (!frame) return <div className="pitch3d" />;
  return (
    <div className="pitch3d">
      <Canvas shadows dpr={[1, 2]} camera={{ position: [8, 46, 74], fov: 42 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}>
        {/* soft sky + matched fog so the far pitch melts into a horizon instead
            of ending on a hard edge against the page */}
        <color attach="background" args={["#c9def6"]} />
        <fog attach="fog" args={["#c9def6", 150, 360]} />
        <hemisphereLight args={["#dce7ff", "#22381f", 0.85]} />
        <directionalLight position={[34, 64, 26]} intensity={1.25} castShadow
          shadow-mapSize={[2048, 2048]} shadow-bias={-0.0002} shadow-radius={4}
          shadow-camera-left={-70} shadow-camera-right={70}
          shadow-camera-top={70} shadow-camera-bottom={-70} />
        {/* grass surround so no page background shows past the touchlines */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
          <planeGeometry args={[LEN * 2.4, WID * 2.6]} />
          <meshStandardMaterial color="#1f7a41" roughness={1} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[LEN, WID]} />
          <meshStandardMaterial map={tex} roughness={0.95} />
        </mesh>
        {frame.players.map((p) => {
          const key = p.id + p.team;
          const mv = motion[key] || { speed: 0, heading: 0 };
          // Face travel direction when moving; otherwise turn toward the ball so
          // a paused frame reads as players oriented to the play.
          const heading = mv.speed > 0.06 ? mv.heading
            : (b ? Math.atan2(b.x - p.x, sz(b.y) - sz(p.y)) : mv.heading);
          return (
            <PlayerModel key={key} team={p.team} role={p.role} id={p.id}
              position={[p.x, 0, sz(p.y)]} heading={heading} speed={mv.speed} foul={fouls[key]} />
          );
        })}
        <Ball ball={b} />
        <OffsideOverlay3D offside={offside} />
        <ContactShadows position={[0, 0.01, 0]} opacity={0.32} scale={120} blur={2.6} far={6} color="#0a1a08" />
        {/* zoomToCursor + screen-space pan lets the user push in on either goal
            instead of always orbiting the center spot. */}
        <OrbitControls makeDefault target={[0, 0, 0]} enablePan screenSpacePanning
          enableDamping dampingFactor={0.08}
          zoomToCursor minDistance={12} maxDistance={150} maxPolarAngle={Math.PI / 2.05} />
      </Canvas>
    </div>
  );
}
