/**
 * Generates small rigged glTF test models (tests/fixtures/models) that mimic a Dota export layout:
 * a skinned "hero" with an idle clip and separately exported item meshes skinned to the same bone names.
 * Used only by tests; contains no game assets.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); }); }
  readAsDataURL(blob) { blob.arrayBuffer().then((b) => { this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`; this.onloadend?.(); }); }
};

const root = path.resolve(import.meta.dirname, '../tests/fixtures/models');

function rig() {
  const hip = new THREE.Bone(); hip.name = 'hip'; hip.position.y = 60;
  const spine = new THREE.Bone(); spine.name = 'spine'; spine.position.y = 40; hip.add(spine);
  const head = new THREE.Bone(); head.name = 'head'; head.position.y = 40; spine.add(head);
  const hand = new THREE.Bone(); hand.name = 'hand_R'; hand.position.set(30, 20, 0); spine.add(hand);
  return { hip, bones: [hip, spine, head, hand] };
}

/** Geometry skinned fully to one bone (by index in the rig). */
function skinned(geometry, boneIndex, color, offsetY, offsetX = 0) {
  geometry.translate(offsetX, offsetY, 0);
  const n = geometry.attributes.position.count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? boneIndex : 0)), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const { hip, bones } = rig();
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 }));
  mesh.add(hip);
  mesh.bind(new THREE.Skeleton(bones));
  return mesh;
}

async function save(rel, scene, animations = []) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const data = await new GLTFExporter().parseAsync(scene, { binary: true, animations });
  fs.writeFileSync(file, Buffer.from(data));
  console.log(rel, fs.statSync(file).size);
}

const heroDir = 'models/heroes/phantom_assassin';
// Hero body: torso on spine
const body = new THREE.Scene();
body.add(skinned(new THREE.CylinderGeometry(18, 22, 100, 16), 1, '#3b4a6b', 90));
const idle = new THREE.AnimationClip('idle', 2, [
  new THREE.QuaternionKeyframeTrack('spine.quaternion', [0, 1, 2], [
    ...new THREE.Quaternion().toArray(),
    ...new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.15)).toArray(),
    ...new THREE.Quaternion().toArray(),
  ]),
]);
const run = new THREE.AnimationClip('run', 1, [
  new THREE.QuaternionKeyframeTrack('spine.quaternion', [0, 0.5, 1], [
    ...new THREE.Quaternion().toArray(),
    ...new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0, 0)).toArray(),
    ...new THREE.Quaternion().toArray(),
  ]),
]);
await save(`${heroDir}/phantom_assassin.glb`, body, [idle, run]);

// Default helmet (head) and arcana weapon (hand)
const helm = new THREE.Scene();
helm.add(skinned(new THREE.SphereGeometry(16, 16, 12), 2, '#9aa4b8', 150));
await save(`${heroDir}/phantom_assassin_helmet.glb`, helm);
const blade = new THREE.Scene();
blade.add(skinned(new THREE.BoxGeometry(6, 70, 3), 3, '#38bdf8', 120, 34));
await save(`${heroDir}/pa_arcana_weapons.glb`, blade);

// Arcana replacement body (PA arcana swaps the hero model)
const arcanaBody = new THREE.Scene();
arcanaBody.add(skinned(new THREE.CylinderGeometry(16, 26, 100, 6), 1, '#6d28d9', 90));
await save(`${heroDir}/pa_arcana.glb`, arcanaBody, [idle]);
