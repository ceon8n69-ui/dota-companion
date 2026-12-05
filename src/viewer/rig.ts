import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Collect bones of a model by name (names are unique within a Dota hero rig). */
export function bonesByName(root: THREE.Object3D): Map<string, THREE.Bone> {
  const map = new Map<string, THREE.Bone>();
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone && !map.has(o.name)) map.set(o.name, o as THREE.Bone);
  });
  return map;
}

export interface AttachResult {
  object: THREE.Object3D;
  bound: number; // skinned meshes re-bound to the hero skeleton
  loose: number; // meshes that could not be bound (shown static)
}

/**
 * Attach a cosmetic part to the hero: every skinned mesh is re-bound to the hero's bones with the same
 * names, so the part follows the hero's animations. Meshes without a matching rig stay attached to the root.
 */
export function attachPart(partScene: THREE.Object3D, heroBones: Map<string, THREE.Bone>): AttachResult {
  const part = cloneSkinned(partScene);
  let bound = 0;
  let loose = 0;
  part.updateMatrixWorld(true);
  part.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const src = mesh.skeleton;
    const mapped = src.bones.map((b) => heroBones.get(b.name));
    if (mapped.every(Boolean)) {
      mesh.bind(new THREE.Skeleton(mapped as THREE.Bone[], src.boneInverses), mesh.bindMatrix);
      bound++;
    } else {
      loose++;
    }
  });
  return { object: part, bound, loose };
}

export function cloneHero(scene: THREE.Object3D): THREE.Object3D {
  return cloneSkinned(scene);
}

/** Free GPU memory of an object tree we created (clones share geometry with the cache, so only materials/textures we own). */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) m?.dispose?.();
  });
}

export function frameObject(root: THREE.Object3D): { center: THREE.Vector3; radius: number } {
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return { center: new THREE.Vector3(0, 1, 0), radius: 2 };
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  return { center: sphere.center, radius: Math.max(sphere.radius, 0.1) };
}
