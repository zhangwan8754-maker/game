import * as THREE from "three";

/** Retire a whole match or one player. Mesh assets are owned by the tree and can
 * be shared inside it. Sprite geometry is shared globally by Three.js. */
export function disposeGroup(root: THREE.Object3D): void {
  root.removeFromParent();
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse(o => {
    if (o instanceof THREE.Sprite) {
      o.material.map?.dispose();
      materials.add(o.material);
    } else if (o instanceof THREE.Mesh) {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}
