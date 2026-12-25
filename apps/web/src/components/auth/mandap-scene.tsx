'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';

/**
 * Procedural wedding mandap. The camera follows a path from outside the hall to the sacred fire;
 * `progress` (0..1) is driven by scroll through GSAP ScrollTrigger and eased here every frame.
 */
export interface SceneOptions {
  progress: MutableRefObject<number>;
  quality: 'high' | 'low';
  still: boolean; // reduced motion: no particles, no flicker, camera parked at the end of the path
  /** Shifts the framing left by this fraction of the width (keeps the mandap clear of the sign-in card). */
  shiftLeft?: number;
  onContextLost?: () => void;
}

const BURGUNDY = '#641C32';
const WINE = '#401324';
const GOLD = '#C5A46D';
const IVORY = '#FAF7F1';
const CHAMPAGNE = '#E9DCC6';
const MARIGOLD = ['#F0A830', '#E07A1F', '#F6C94A'];

const PILLARS: [number, number][] = [
  [-3.2, -3.2],
  [3.2, -3.2],
  [-3.2, 3.2],
  [3.2, 3.2],
];

function goldMaterial() {
  return new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.65, roughness: 0.32 });
}

function Pillar({ x, z, gold }: { x: number; z: number; gold: THREE.Material }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.35, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.9, 0.7, 0.9]} />
        <meshStandardMaterial color={IVORY} roughness={0.6} />
      </mesh>
      <mesh position={[0, 2.6, 0]} castShadow>
        <cylinderGeometry args={[0.28, 0.32, 3.8, 24]} />
        <meshStandardMaterial color={IVORY} roughness={0.5} />
      </mesh>
      {[1.2, 2.2, 3.2, 4.25].map((y) => (
        <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} material={gold}>
          <torusGeometry args={[0.31, 0.045, 10, 32]} />
        </mesh>
      ))}
      <mesh position={[0, 4.75, 0]} material={gold}>
        <cylinderGeometry args={[0.5, 0.3, 0.35, 24]} />
      </mesh>
    </group>
  );
}

function Canopy({ gold }: { gold: THREE.Material }) {
  return (
    <group position={[0, 4.9, 0]}>
      {/* beam frame */}
      {[-3.2, 3.2].map((v) => (
        <group key={v}>
          <mesh position={[0, 0.1, v]} material={gold}>
            <boxGeometry args={[7.2, 0.22, 0.3]} />
          </mesh>
          <mesh position={[v, 0.1, 0]} material={gold}>
            <boxGeometry args={[0.3, 0.22, 7.2]} />
          </mesh>
        </group>
      ))}
      {/* dome */}
      <mesh position={[0, 0.2, 0]} scale={[1, 0.62, 1]} castShadow>
        <sphereGeometry args={[3.9, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={BURGUNDY} roughness={0.55} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]} material={gold}>
        <torusGeometry args={[3.92, 0.07, 12, 96]} />
      </mesh>
      {/* ribs */}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} position={[0, 0.2, 0]} rotation={[0, (i * Math.PI) / 4, 0]} scale={[1, 0.62, 1]} material={gold}>
          <torusGeometry args={[3.93, 0.025, 6, 48, Math.PI]} />
        </mesh>
      ))}
      {/* kalasam finial */}
      <mesh position={[0, 2.75, 0]} material={gold}>
        <sphereGeometry args={[0.28, 24, 16]} />
      </mesh>
      <mesh position={[0, 3.15, 0]} material={gold}>
        <coneGeometry args={[0.12, 0.5, 16]} />
      </mesh>
    </group>
  );
}

/** Marigold strands: draped between pillars and hanging from the canopy, as one instanced mesh. */
function Garlands({ quality }: { quality: 'high' | 'low' }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const flowers = useMemo(() => {
    const pts: { p: THREE.Vector3; c: string }[] = [];
    const step = quality === 'high' ? 0.11 : 0.17;
    const drape = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
      const len = a.distanceTo(b);
      const n = Math.floor(len / step);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const p = a.clone().lerp(b, t);
        p.y -= Math.sin(Math.PI * t) * sag;
        pts.push({ p, c: MARIGOLD[i % 3] });
      }
    };
    const top = 4.75;
    const corners = PILLARS.map(([x, z]) => new THREE.Vector3(x, top, z));
    const ring = [corners[0], corners[1], corners[3], corners[2], corners[0]];
    for (let i = 0; i < 4; i++) {
      drape(ring[i], ring[i + 1], 0.9);
      drape(ring[i].clone().setY(top - 0.25), ring[i + 1].clone().setY(top - 0.25), 1.25);
    }
    // vertical strands along each side
    for (const [x, z] of [[-3.2, 0], [3.2, 0], [0, -3.2], [0, 3.2], [-1.6, -3.2], [1.6, -3.2], [-1.6, 3.2], [1.6, 3.2]] as const) {
      const n = Math.floor(1.4 / step);
      for (let i = 0; i < n; i++) pts.push({ p: new THREE.Vector3(x, top - 0.1 - i * step, z), c: MARIGOLD[(i + 1) % 3] });
    }
    return pts;
  }, [quality]);

  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const color = new THREE.Color();
    flowers.forEach((f, i) => {
      o.position.copy(f.p);
      o.scale.setScalar(0.085 + ((i * 7919) % 10) * 0.002);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, color.set(f.c));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [flowers]);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, flowers.length]} castShadow>
      <icosahedronGeometry args={[1, 1]} />
      <meshStandardMaterial roughness={0.85} />
    </instancedMesh>
  );
}

/** Soft radial glow drawn once on a canvas; used for flames with additive blending. */
let glowTexture: THREE.Texture | null = null;
function getGlow() {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,244,214,1)');
  grad.addColorStop(0.25, 'rgba(255,196,92,0.9)');
  grad.addColorStop(0.6, 'rgba(232,110,30,0.35)');
  grad.addColorStop(1, 'rgba(232,110,30,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowTexture = new THREE.CanvasTexture(c);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

function Flame({ position, scale = 1, still, light = true }: { position: [number, number, number]; scale?: number; still: boolean; light?: boolean }) {
  const core = useRef<THREE.Sprite>(null);
  const halo = useRef<THREE.Sprite>(null);
  const lamp = useRef<THREE.PointLight>(null);
  const seed = useMemo(() => Math.random() * 10, []);
  const tex = useMemo(getGlow, []);
  useFrame(({ clock }) => {
    if (still) return;
    const t = clock.elapsedTime * 9 + seed;
    const f = 1 + Math.sin(t) * 0.08 + Math.sin(t * 2.3) * 0.05;
    core.current?.scale.set(0.16 * scale * (2 - f), 0.34 * scale * f, 1);
    halo.current?.scale.setScalar(0.7 * scale * f);
    if (lamp.current) lamp.current.intensity = 2.2 * f * scale;
  });
  return (
    <group position={position}>
      <sprite ref={core} position={[0, 0.14 * scale, 0]} scale={[0.16 * scale, 0.34 * scale, 1]}>
        <spriteMaterial map={tex} color="#FFD27A" blending={THREE.AdditiveBlending} depthWrite={false} transparent toneMapped={false} />
      </sprite>
      <sprite ref={halo} position={[0, 0.12 * scale, 0]} scale={0.7 * scale}>
        <spriteMaterial map={tex} color="#FF9A3C" opacity={0.45} blending={THREE.AdditiveBlending} depthWrite={false} transparent toneMapped={false} />
      </sprite>
      {light && <pointLight ref={lamp} color="#FFB347" intensity={2.2 * scale} distance={6 * scale} decay={2} position={[0, 0.3, 0]} />}
    </group>
  );
}

function Diya({ position, still }: { position: [number, number, number]; still: boolean }) {
  return (
    <group position={position}>
      <mesh>
        <cylinderGeometry args={[0.16, 0.1, 0.09, 16]} />
        <meshStandardMaterial color="#9C5B2E" roughness={0.7} />
      </mesh>
      <Flame position={[0.06, 0.04, 0]} scale={0.7} still={still} />
    </group>
  );
}

/** Sacred fire (homa kundam) at the centre of the mandap. */
function Homam({ still, gold }: { still: boolean; gold: THREE.Material }) {
  return (
    <group position={[0, 0.42, 0]}>
      <mesh receiveShadow>
        <boxGeometry args={[0.9, 0.24, 0.9]} />
        <meshStandardMaterial color="#B5652F" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.13, 0]} material={gold}>
        <boxGeometry args={[0.96, 0.03, 0.96]} />
      </mesh>
      <Flame position={[0, 0.12, 0]} scale={2.4} still={still} />
      <Flame position={[0.14, 0.12, 0.08]} scale={1.5} still={still} light={false} />
      <Flame position={[-0.12, 0.12, -0.1]} scale={1.6} still={still} light={false} />
    </group>
  );
}

/** Kolam: concentric dotted rings and petals drawn on the floor. */
function Kolam({ gold }: { gold: THREE.Material }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dots = useMemo(() => {
    const out: THREE.Vector3[] = [];
    for (const [r, n] of [[1.6, 28], [2.1, 36], [2.6, 44]] as const) for (let i = 0; i < n; i++) out.push(new THREE.Vector3(Math.cos((i / n) * Math.PI * 2) * r, 0.31, Math.sin((i / n) * Math.PI * 2) * r));
    return out;
  }, []);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    dots.forEach((p, i) => {
      o.position.copy(p);
      o.scale.set(1, 0.35, 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [dots]);
  return (
    <group>
      <instancedMesh ref={ref} args={[undefined, undefined, dots.length]}>
        <sphereGeometry args={[0.022, 8, 4]} />
        <meshStandardMaterial color={IVORY} emissive={IVORY} emissiveIntensity={0.2} />
      </instancedMesh>
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} position={[0, 0.305, 0]} rotation={[-Math.PI / 2, 0, (i * Math.PI) / 4]} material={gold}>
          <torusGeometry args={[1.05, 0.012, 6, 40, Math.PI * 0.6]} />
        </mesh>
      ))}
    </group>
  );
}

/** Falling rose and marigold petals. */
function Petals({ count }: { count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const seeds = useMemo(
    () => Array.from({ length: count }, () => ({ x: (Math.random() - 0.5) * 14, y: Math.random() * 9, z: (Math.random() - 0.5) * 14, s: 0.25 + Math.random() * 0.35, r: Math.random() * Math.PI, w: 0.5 + Math.random() })),
    [count],
  );
  const o = useMemo(() => new THREE.Object3D(), []);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const c = new THREE.Color();
    seeds.forEach((_, i) => m.setColorAt(i, c.set(i % 3 === 0 ? '#B3264B' : i % 3 === 1 ? MARIGOLD[0] : '#E8B4B8')));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [seeds]);
  useFrame(({ clock }, dt) => {
    const m = ref.current;
    if (!m) return;
    const t = clock.elapsedTime;
    seeds.forEach((p, i) => {
      p.y -= dt * p.s;
      if (p.y < 0) p.y = 9;
      o.position.set(p.x + Math.sin(t * p.w + i) * 0.4, p.y, p.z + Math.cos(t * p.w * 0.7 + i) * 0.3);
      o.rotation.set(t * p.w + p.r, t * 0.6 + p.r, 0);
      o.scale.set(0.085, 0.05, 0.085);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <circleGeometry args={[1, 12]} />
      <meshStandardMaterial side={THREE.DoubleSide} roughness={0.8} />
    </instancedMesh>
  );
}

const CAMERA_PATH = new THREE.CatmullRomCurve3([new THREE.Vector3(2.5, 8.5, 26), new THREE.Vector3(1.2, 5.6, 17), new THREE.Vector3(0.3, 3.4, 10.5), new THREE.Vector3(0, 2.5, 6.9)]);
const LOOK_PATH = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 3.8, 0), new THREE.Vector3(0, 3.3, 0), new THREE.Vector3(0, 2.6, 0), new THREE.Vector3(0, 2.05, 0)]);

function CameraRig({ progress, still, shiftLeft = 0 }: { progress: MutableRefObject<number>; still: boolean; shiftLeft?: number }) {
  const { camera, pointer, size } = useThree();
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (shiftLeft > 0) cam.setViewOffset(size.width, size.height, size.width * shiftLeft, 0, size.width, size.height);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height, shiftLeft]);
  const eased = useRef(still ? 1 : progress.current);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const target = still ? 1 : progress.current;
    eased.current += (target - eased.current) * Math.min(1, dt * 3.5);
    const p = THREE.MathUtils.clamp(eased.current, 0, 1);
    CAMERA_PATH.getPoint(p, pos);
    LOOK_PATH.getPoint(p, look);
    if (!still) {
      pos.x += pointer.x * 0.35;
      pos.y += pointer.y * 0.2;
    }
    camera.position.copy(pos);
    camera.lookAt(look);
  });
  return null;
}

function Mandap({ quality, still, progress, shiftLeft }: SceneOptions) {
  const gold = useMemo(goldMaterial, []);
  return (
    <>
      <color attach="background" args={[WINE]} />
      <fog attach="fog" args={[WINE, 14, 38]} />
      <hemisphereLight args={['#FFE9C7', WINE, 0.55]} />
      <ambientLight intensity={0.18} />
      <directionalLight position={[6, 12, 8]} intensity={0.9} color="#FFE2B0" castShadow={quality === 'high'} shadow-mapSize={[1024, 1024]} />
      <CameraRig progress={progress} still={still} shiftLeft={shiftLeft} />

      {/* floor and platform */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[30, 64]} />
        <meshStandardMaterial color="#5A2A35" roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.15, 0]} receiveShadow>
        <cylinderGeometry args={[5.4, 5.6, 0.3, 64]} />
        <meshStandardMaterial color={CHAMPAGNE} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.3, 0]} rotation={[Math.PI / 2, 0, 0]} material={gold}>
        <torusGeometry args={[5.4, 0.05, 8, 96]} />
      </mesh>
      <Kolam gold={gold} />

      {PILLARS.map(([x, z]) => (
        <Pillar key={`${x}${z}`} x={x} z={z} gold={gold} />
      ))}
      <Canopy gold={gold} />
      <Garlands quality={quality} />
      <Homam still={still} gold={gold} />
      {[
        [-2.2, 0.34, 2.2],
        [2.2, 0.34, 2.2],
        [-2.2, 0.34, -2.2],
        [2.2, 0.34, -2.2],
        [0, 0.34, 4.6],
        [-1.2, 0.34, 4.7],
        [1.2, 0.34, 4.7],
      ].map((p, i) => (
        <Diya key={i} position={p as [number, number, number]} still={still} />
      ))}
      {!still && <Petals count={quality === 'high' ? 150 : 50} />}
    </>
  );
}

export default function MandapScene(props: SceneOptions) {
  return (
    <Canvas
      shadows={props.quality === 'high' ? 'percentage' : false}
      dpr={props.quality === 'high' ? [1, 1.75] : [1, 1.25]}
      frameloop={props.still ? 'demand' : 'always'}
      camera={{ fov: 42, near: 0.1, far: 80, position: [2.5, 8.5, 26] }}
      gl={{ antialias: props.quality === 'high', powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          props.onContextLost?.();
        });
      }}
      aria-hidden
    >
      <Mandap {...props} />
    </Canvas>
  );
}
