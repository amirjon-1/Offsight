// A low-poly footballer built from primitives, with articulated limbs so it can
// idle, run (legs/arms swing with a cadence scaled by speed) and play foul poses
// (a tackler lunging, a fouled player tumbled on the ground). One instance
// renders per tracked player; the track id floats above the head on a
// camera-facing sprite (no external font needed).
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const TEAM = { left: "#2f7fe0", right: "#e0452f" };
const SKIN = "#f0c39b";
const SHORTS = "#eef2fb";
const SOCK = "#161a24";
const SHOE = "#0f1117";

function useLabel(text, ring) {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "rgba(12,16,28,0.72)";
    g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
    g.lineWidth = 8; g.strokeStyle = ring; g.stroke();
    g.fillStyle = "#fff";
    g.font = "bold 60px system-ui, sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(String(text), 64, 70);
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4; tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [text, ring]);
}

// A leg pivots from the hip (group origin ~y=0.92) down to a boot near y=0.
function Leg({ side, legRef }) {
  return (
    <group ref={legRef} position={[0.1 * side, 0.92, 0]}>
      <mesh position={[0, -0.24, 0]} castShadow>
        <capsuleGeometry args={[0.095, 0.3, 4, 8]} />
        <meshStandardMaterial color={SHORTS} roughness={0.75} />
      </mesh>
      <mesh position={[0, -0.62, 0]} castShadow>
        <capsuleGeometry args={[0.08, 0.34, 4, 8]} />
        <meshStandardMaterial color={SOCK} roughness={0.85} />
      </mesh>
      <mesh position={[0, -0.86, 0.07]} castShadow>
        <boxGeometry args={[0.13, 0.09, 0.28]} />
        <meshStandardMaterial color={SHOE} roughness={0.45} />
      </mesh>
    </group>
  );
}

// An arm pivots from the shoulder (group origin ~y=1.48): sleeve then forearm.
// A small constant outward tilt (rotation.z) keeps the arms off the torso, and
// a slight forearm bend reads as a relaxed rest pose rather than a stiff plank.
function Arm({ side, armRef, jersey }) {
  return (
    <group ref={armRef} position={[0.24 * side, 1.48, 0]} rotation={[0, 0, 0.13 * side]}>
      <mesh position={[0, -0.16, 0]} castShadow>
        <capsuleGeometry args={[0.06, 0.2, 4, 8]} />
        <meshStandardMaterial color={jersey} roughness={0.55} />
      </mesh>
      <mesh position={[0, -0.42, 0.03]} rotation={[0.2, 0, 0]} castShadow>
        <capsuleGeometry args={[0.052, 0.24, 4, 8]} />
        <meshStandardMaterial color={SKIN} roughness={0.8} />
      </mesh>
    </group>
  );
}

// Exponential-smoothing factor for a given rate (lambda) and frame delta.
const smooth = (lambda, dt) => 1 - Math.exp(-lambda * dt);

export default function PlayerModel({ team, role, id, position = [0, 0, 0], heading = 0, speed = 0, foul }) {
  const gk = role === "goalkeeper";
  const jersey = gk ? "#f2c200" : (TEAM[team] || "#8a8a8a");
  const label = useLabel(id, jersey);
  const root = useRef();
  const ready = useRef(false);
  const pose = useRef();
  const legL = useRef(), legR = useRef(), armL = useRef(), armR = useRef();
  const phase = useMemo(() => Math.random() * Math.PI * 2, []);

  useFrame((_, dt) => {
    const t = performance.now() / 1000;
    // Glide the whole player toward its target cell + facing instead of snapping
    // each frame, so scrubbing reads as continuous motion. The first frame seats
    // the model at its target (no glide-in from the origin).
    const r = root.current;
    if (r) {
      const [tx, , tz] = position;
      if (!ready.current) { r.position.set(tx, 0, tz); r.rotation.y = heading; ready.current = true; }
      const kp = smooth(9, dt);
      r.position.x += (tx - r.position.x) * kp;
      r.position.z += (tz - r.position.z) * kp;
      let d = heading - r.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));   // shortest-arc turn
      r.rotation.y += d * smooth(7, dt);
    }

    // Resolve the target pose for the current state, then damp the limbs toward
    // it so switches between idle/run/tackle/fall ease rather than pop.
    let poseX = 0, poseY = 0, lL = 0, lR = 0, aL = 0, aR = 0;
    if (foul === "fall") {                       // tumbled on the pitch
      const w = Math.sin(t * 3 + phase) * 0.06;
      poseX = -1.28 + w; lL = 0.7; lR = 0.35; aL = 1.4 + w; aR = 1.1 - w;
    } else if (foul === "tackle") {              // lunging challenge
      const j = Math.sin(t * 5 + phase) * 0.05;
      poseX = 0.5; lR = -1.15 + j; lL = 0.55; aL = -0.7; aR = -0.5;
    } else {                                     // idle / run
      const run = Math.min(1, speed);
      const s = Math.sin(t * (5 + run * 7) + phase) * (0.1 + run * 0.8);
      poseX = run * 0.25;
      poseY = (1 - run) * Math.sin(t * 1.7 + phase) * 0.012; // subtle idle breathing
      lL = s; lR = -s; aL = -s * 0.8; aR = s * 0.8;
    }
    const kl = smooth(16, dt), kt = smooth(8, dt);
    const p = pose.current;
    if (p) { p.rotation.x += (poseX - p.rotation.x) * kt; p.position.y += (poseY - p.position.y) * kt; }
    if (legL.current) legL.current.rotation.x += (lL - legL.current.rotation.x) * kl;
    if (legR.current) legR.current.rotation.x += (lR - legR.current.rotation.x) * kl;
    if (armL.current) armL.current.rotation.x += (aL - armL.current.rotation.x) * kl;
    if (armR.current) armR.current.rotation.x += (aR - armR.current.rotation.x) * kl;
  });

  return (
    <group ref={root} position={position} rotation={[0, heading, 0]}>
      <group ref={pose}>
        <Leg side={1} legRef={legL} />
        <Leg side={-1} legRef={legR} />
        <mesh position={[0, 0.95, 0]} castShadow>
          <capsuleGeometry args={[0.19, 0.14, 4, 10]} />
          <meshStandardMaterial color={SHORTS} roughness={0.75} />
        </mesh>
        <mesh position={[0, 1.28, 0]} castShadow>
          <capsuleGeometry args={[0.21, 0.44, 6, 12]} />
          <meshStandardMaterial color={jersey} roughness={0.55} />
        </mesh>
        <mesh position={[0, 1.5, 0]} scale={[1.55, 0.7, 0.9]} castShadow>
          <sphereGeometry args={[0.17, 16, 16]} />
          <meshStandardMaterial color={jersey} roughness={0.55} />
        </mesh>
        <Arm side={1} armRef={armL} jersey={jersey} />
        <Arm side={-1} armRef={armR} jersey={jersey} />
        <mesh position={[0, 1.66, 0]}>
          <cylinderGeometry args={[0.06, 0.07, 0.09, 8]} />
          <meshStandardMaterial color={SKIN} roughness={0.8} />
        </mesh>
        <mesh position={[0, 1.8, 0]} castShadow>
          <sphereGeometry args={[0.155, 16, 16]} />
          <meshStandardMaterial color={SKIN} roughness={0.8} />
        </mesh>
      </group>
      <sprite position={[0, 2.32, 0]} scale={[0.46, 0.46, 0.46]}>
        <spriteMaterial map={label} depthTest={false} depthWrite={false} transparent />
      </sprite>
    </group>
  );
}
