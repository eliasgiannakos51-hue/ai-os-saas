import * as THREE from "three";
import type { Model3D, Part } from "@/lib/three-d/parts";
import { SURFACE_SIZE, surfacePixels, surfaceRepeat } from "@/lib/three-d/textures";

/*
 * THE PARTS AS three.js MESHES (2026-12-19): the one place a part's shape
 * and size become geometry, shared by the viewer
 * (components/three-d/model-viewer.tsx) and its exports.
 */

/** One part as a three.js mesh, sized in metres (lib/three-d/parts.ts). */
export function partMesh(p: Part): THREE.Mesh {
  const [w, h, d] = p.size;
  const geometry =
    p.shape === "box" ? new THREE.BoxGeometry(w, h, d)
    : p.shape === "sphere" ? new THREE.SphereGeometry(w / 2, 32, 16)
    : p.shape === "cylinder" ? new THREE.CylinderGeometry(w / 2, w / 2, h, 32)
    : p.shape === "cone" ? new THREE.ConeGeometry(w / 2, h, 32)
    : p.shape === "torus" ? new THREE.TorusGeometry(Math.max(0.0005, w / 2 - d / 2), Math.max(0.0005, d / 2), 16, 48)
    : new THREE.CapsuleGeometry(w / 2, Math.max(0, h - w), 8, 16);
  const material = new THREE.MeshStandardMaterial({ color: p.colour, metalness: p.metal, roughness: p.rough });
  if (p.surface) {
    // The pattern already carries the colour (lib/three-d/textures.ts), so the material goes white under it.
    const map = new THREE.DataTexture(surfacePixels(p.surface, p.colour), SURFACE_SIZE, SURFACE_SIZE, THREE.RGBAFormat);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(surfaceRepeat(p.surface, Math.max(w, d)), surfaceRepeat(p.surface, h || w));
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    material.map = map;
    material.color.set("#ffffff");
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...p.position);
  mesh.rotation.set(...(p.rotation.map((deg) => (deg * Math.PI) / 180) as [number, number, number]));
  mesh.name = p.name;
  // The resting pose, which the viewer's motion adds to (lib/three-d/parts.ts motionAt).
  mesh.userData.rest = { rotation: mesh.rotation.clone(), position: mesh.position.clone(), motion: p.motion };
  mesh.castShadow = true;
  return mesh;
}

export function modelGroup(model: Model3D): THREE.Group {
  const group = new THREE.Group();
  group.name = model.title;
  for (const p of model.parts) group.add(partMesh(p));
  return group;
}

