import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ResolvedLoadoutModels, ViewerPreset } from '@core/contracts/api';
import { attachPart, bonesByName, cloneHero, disposeTree, frameObject } from './rig';

export interface SceneReport {
  clips: string[];
  bound: number;
  loose: number;
}

interface Frame {
  center: [number, number, number];
  radius: number;
}

interface Props {
  models: ResolvedLoadoutModels;
  preset: ViewerPreset;
  clip: string | null;
  playing: boolean;
  resetToken: number;
  onReport?: (r: SceneReport) => void;
  testMode?: boolean;
}

const BACKGROUNDS: Record<ViewerPreset['background'], { bg: string; floor: string }> = {
  arena: { bg: '#0b0d12', floor: '#191f2b' },
  radiant: { bg: '#0d1610', floor: '#1d3322' },
  dire: { bg: '#160c0c', floor: '#3a1a18' },
  plain: { bg: '#20242d', floor: '#2a303c' },
};

function Lighting({ preset }: { preset: ViewerPreset['lighting'] }) {
  const cfg = {
    studio: { key: '#ffffff', keyI: 2.2, rim: '#8b5cf6', rimI: 1.6, amb: 0.35 },
    sunset: { key: '#ffb46b', keyI: 2.4, rim: '#ff5a5a', rimI: 1.4, amb: 0.25 },
    night: { key: '#9ab8ff', keyI: 1.2, rim: '#38bdf8', rimI: 2.0, amb: 0.15 },
    neutral: { key: '#ffffff', keyI: 1.6, rim: '#ffffff', rimI: 0.6, amb: 0.6 },
  }[preset];
  return (
    <>
      <ambientLight intensity={cfg.amb} />
      <directionalLight position={[3, 5, 4]} intensity={cfg.keyI} color={cfg.key} />
      <directionalLight position={[-4, 3, -4]} intensity={cfg.rimI} color={cfg.rim} />
      {/* Procedural environment: no network, works offline */}
      <Environment resolution={64} frames={1}>
        <Lightformer intensity={1.5} color={cfg.key} position={[0, 4, 5]} scale={[6, 3, 1]} />
        <Lightformer intensity={1} color={cfg.rim} position={[-5, 2, -3]} rotation-y={Math.PI / 2} scale={[4, 2, 1]} />
        <Lightformer intensity={0.6} position={[5, 1, 0]} rotation-y={-Math.PI / 2} scale={[3, 2, 1]} />
      </Environment>
    </>
  );
}

function useGltf(url: string): GLTF {
  return useLoader(GLTFLoader, url);
}

function Part({ url, bones, onAttach }: { url: string; bones: Map<string, THREE.Bone>; onAttach: (b: number, l: number) => void }) {
  const gltf = useGltf(url);
  const res = useMemo(() => attachPart(gltf.scene, bones), [gltf, bones]);
  useEffect(() => {
    onAttach(res.bound, res.loose);
    return () => disposeTree(res.object);
  }, [res, onAttach]);
  return <primitive object={res.object} />;
}

function Hero({
  models,
  clip,
  playing,
  resetToken,
  onReport,
  onFrame,
  children,
}: Omit<Props, 'preset'> & { onFrame: (f: Frame) => void; children?: ReactNode }) {
  const base = useGltf(models.base.url!);
  const hero = useMemo(() => cloneHero(base.scene), [base]);
  const bones = useMemo(() => bonesByName(hero), [hero]);
  const mixer = useMemo(() => new THREE.AnimationMixer(hero), [hero]);
  const counts = useRef({ bound: 0, loose: 0 });
  const { camera, invalidate } = useThree();

  useEffect(() => () => disposeTree(hero), [hero]);

  // Normalise to ~2 units tall with feet on the floor: Dota models use large game units.
  const fit = useMemo(() => {
    hero.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(hero);
    const h = box.isEmpty() ? 2 : Math.max(box.max.y - box.min.y, 1e-3);
    const scale = 2 / h;
    return { scale, y: box.isEmpty() ? 0 : -box.min.y * scale };
  }, [hero]);
  const groupRef = useRef<THREE.Group>(null);

  // Frame the model when it (or the reset button) changes.
  useLayoutEffect(() => {
    groupRef.current?.updateMatrixWorld(true);
    const { center, radius } = frameObject(groupRef.current ?? hero);
    const dist = (radius / Math.sin(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360)) * 1.3;
    camera.position.set(center.x + dist * 0.35, center.y + radius * 0.2, center.z + dist * 0.95);
    camera.near = radius / 100;
    camera.far = radius * 100;
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    onFrame({ center: [center.x, center.y, center.z], radius });
    invalidate();
  }, [hero, fit, camera, resetToken, invalidate, onFrame]);

  useEffect(() => {
    mixer.stopAllAction();
    const c = base.animations.find((a) => a.name === clip) ?? null;
    if (c) mixer.clipAction(c).reset().fadeIn(0.2).play();
    return () => {
      mixer.stopAllAction();
    };
  }, [mixer, base, clip]);

  useEffect(() => {
    onReport?.({ clips: base.animations.map((a) => a.name), ...counts.current });
  }, [base, onReport]);

  useFrame((_s, dt) => {
    if (playing) mixer.update(dt);
  });

  const onAttach = useMemo(
    () => (b: number, l: number) => {
      counts.current.bound += b;
      counts.current.loose += l;
      onReport?.({ clips: base.animations.map((a) => a.name), ...counts.current });
    },
    [base, onReport],
  );
  const partsKey = models.parts.map((p) => p.url).join('|');
  useEffect(() => {
    counts.current = { bound: 0, loose: 0 };
  }, [partsKey]);

  return (
    <group ref={groupRef} scale={fit.scale} position-y={fit.y}>
      <primitive object={hero} />
      {models.parts
        .filter((p) => p.url)
        .map((p) => (
          <Suspense key={`${p.slotName}-${p.url}`} fallback={null}>
            <Part url={p.url!} bones={bones} onAttach={onAttach} />
          </Suspense>
        ))}
      {children}
    </group>
  );
}

/** 3D scene for one hero loadout. Re-renders whenever the loadout changes. */
export function HeroScene(props: Props) {
  const bg = BACKGROUNDS[props.preset.background];
  const [frame, setFrame] = useState<Frame>({ center: [0, 1, 0], radius: 1.2 });
  const onFrame = useCallback((f: Frame) => setFrame(f), []);
  const continuous = props.playing || props.preset.autoRotate;
  return (
    <Canvas
      frameloop={continuous ? 'always' : 'demand'}
      dpr={[1, 2]}
      camera={{ fov: 32, position: [0, 1.5, 5] }}
      gl={{ antialias: true, preserveDrawingBuffer: !!props.testMode }}
      onCreated={({ gl }) => {
        gl.outputColorSpace = THREE.SRGBColorSpace;
        gl.toneMapping = THREE.ACESFilmicToneMapping;
      }}
      data-testid="hero-canvas"
    >
      <color attach="background" args={[bg.bg]} />
      <Lighting preset={props.preset.lighting} />
      <OrbitControls
        makeDefault
        enableDamping
        target={frame.center}
        minDistance={frame.radius * 0.6}
        maxDistance={frame.radius * 6}
        autoRotate={props.preset.autoRotate}
        autoRotateSpeed={1.2}
      />
      <Suspense fallback={null}>
        {props.models.base.url && <Hero {...props} onFrame={onFrame} />}
      </Suspense>
      <ContactShadows position={[0, 0, 0]} opacity={0.55} scale={20} blur={2.4} far={10} color="#000000" />
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.001, 0]}>
        <circleGeometry args={[50, 64]} />
        <meshStandardMaterial color={bg.floor} roughness={0.95} />
      </mesh>
    </Canvas>
  );
}
