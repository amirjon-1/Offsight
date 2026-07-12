// A lightweight WebGL scene: a stylised low-poly footballer doing keepie-uppies
// while the rig turns slowly. Built entirely from primitives, so there are no
// external model/texture downloads.
import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows } from "@react-three/drei";
import * as THREE from "three";

const T = 1.05; // seconds per juggle cycle
const SKIN = "#f0c39b";
const JERSEY = "#2f6bff";
const JERSEY_D = "#1f4fd6";
const SHORTS = "#f2f5fc";
const SHOE = "#1a1d26";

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
        g[i ? "lineTo" : "moveTo"](x + Math.cos(a) * 24, y + Math.sin(a) * 24);
      }
      g.closePath(); g.fill();
    }
    const tex = new THREE.CanvasTexture(c); tex.anisotropy = 4; return tex;
  }, []);
}

function Leg({ thighRef, shinRef, x, z, front }) {
  return (
    <group ref={thighRef} position={[x, 1.0, z]} rotation={front ? [-0.5, 0, 0] : [0.12, 0, 0]}>
      <mesh castShadow position={[0, -0.26, 0]}>
        <capsuleGeometry args={[0.12, 0.42, 6, 14]} />
        <meshStandardMaterial color={SHORTS} roughness={0.75} />
      </mesh>
      <group ref={shinRef} position={[0, -0.54, 0]} rotation={front ? [0.9, 0, 0] : [-0.1, 0, 0]}>
        <mesh castShadow position={[0, -0.24, 0]}>
          <capsuleGeometry args={[0.1, 0.4, 6, 14]} />
          <meshStandardMaterial color={SKIN} roughness={0.8} />
        </mesh>
        <mesh castShadow position={[0, -0.5, 0.09]}>
          <boxGeometry args={[0.15, 0.11, 0.3]} />
          <meshStandardMaterial color={SHOE} roughness={0.5} />
        </mesh>
      </group>
    </group>
  );
}

function Arm({ armRef, x, side }) {
  return (
    <group ref={armRef} position={[x, 0.3, 0]} rotation={[0.2, 0, side * 0.5]}>
      <mesh castShadow position={[0, -0.2, 0]}>
        <capsuleGeometry args={[0.075, 0.34, 5, 12]} />
        <meshStandardMaterial color={JERSEY_D} roughness={0.6} />
      </mesh>
      <group position={[0, -0.42, 0]} rotation={[0.25, 0, 0]}>
        <mesh castShadow position={[0, -0.16, 0]}>
          <capsuleGeometry args={[0.062, 0.28, 5, 12]} />
          <meshStandardMaterial color={SKIN} roughness={0.8} />
        </mesh>
        <mesh castShadow position={[0, -0.34, 0]}>
          <sphereGeometry args={[0.08, 16, 16]} />
          <meshStandardMaterial color={SKIN} roughness={0.8} />
        </mesh>
      </group>
    </group>
  );
}

function Player() {
  const group = useRef(), body = useRef(), ball = useRef();
  const thigh = useRef(), shin = useRef(), armL = useRef(), armR = useRef();
  const tex = useBallTexture();

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const ph = (t % T) / T, h = 4 * ph * (1 - ph);
    if (group.current) group.current.rotation.y = t * 0.32;
    if (ball.current) { ball.current.position.y = 0.74 + h * 0.82; ball.current.rotation.x -= 0.14; ball.current.rotation.z += 0.05; }
    const kick = Math.pow(1 - h, 2.2);
    if (thigh.current) thigh.current.rotation.x = -0.5 - kick * 0.7;
    if (shin.current) shin.current.rotation.x = 0.95 - kick * 0.7;
    if (body.current) body.current.position.y = 1.4 + Math.sin(ph * Math.PI * 2) * 0.035;
    const sway = Math.sin(t * 2.1) * 0.1;
    if (armL.current) armL.current.rotation.z = -0.5 - sway;
    if (armR.current) armR.current.rotation.z = 0.5 + sway;
  });

  return (
    <group ref={group} rotation={[0.05, 0, 0]}>
      <Leg thighRef={thigh} shinRef={shin} x={0.15} z={0.04} front />
      <Leg x={-0.15} z={-0.03} />
      <mesh castShadow position={[0, 1.02, 0]}>
        <capsuleGeometry args={[0.2, 0.12, 6, 16]} />
        <meshStandardMaterial color={SHORTS} roughness={0.75} />
      </mesh>
      <group ref={body} position={[0, 1.4, 0]}>
        <mesh castShadow>
          <capsuleGeometry args={[0.25, 0.42, 8, 18]} />
          <meshStandardMaterial color={JERSEY} roughness={0.55} />
        </mesh>
        <mesh castShadow position={[0, 0.3, 0]} scale={[1.55, 0.75, 0.85]}>
          <sphereGeometry args={[0.2, 20, 20]} />
          <meshStandardMaterial color={JERSEY} roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.44, 0]}>
          <cylinderGeometry args={[0.075, 0.085, 0.12, 12]} />
          <meshStandardMaterial color={SKIN} roughness={0.8} />
        </mesh>
        <mesh castShadow position={[0, 0.64, 0]}>
          <sphereGeometry args={[0.2, 28, 28]} />
          <meshStandardMaterial color={SKIN} roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.7, -0.02]} scale={[1.04, 0.7, 1.04]}>
          <sphereGeometry args={[0.2, 24, 24]} />
          <meshStandardMaterial color="#3a2b1d" roughness={0.9} />
        </mesh>
        <Arm armRef={armL} x={-0.32} side={-1} />
        <Arm armRef={armR} x={0.32} side={1} />
      </group>
      <mesh ref={ball} position={[0.14, 0.9, 0.42]} castShadow>
        <sphereGeometry args={[0.2, 32, 32]} />
        <meshStandardMaterial map={tex} roughness={0.3} metalness={0.05} />
      </mesh>
    </group>
  );
}

export default function Juggler3D() {
  return (
    <div className="cl-juggler">
      <Canvas shadows="percentage" dpr={[1, 2]} camera={{ position: [1.4, 1.5, 6.0], fov: 40 }}
        onCreated={({ camera }) => camera.lookAt(0, 0.95, 0)}>
        <hemisphereLight args={["#dce7ff", "#1a2740", 1.05]} />
        <directionalLight position={[3, 5, 2]} intensity={1.7} castShadow shadow-mapSize={[1024, 1024]} />
        <directionalLight position={[-3, 2, -3]} intensity={0.6} color="#7ea2ff" />
        <Player />
        <ContactShadows position={[0, 0, 0]} opacity={0.45} scale={6} blur={2.6} far={3} color="#0a1430" />
      </Canvas>
    </div>
  );
}
