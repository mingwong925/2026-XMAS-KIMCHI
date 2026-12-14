import * as THREE from "three";

/**
 * Flattening summary for a static GLB scene or layer. `sourceMeshes` counts
 * every mesh-like node in the authored tree (including hidden and pre-instanced
 * ones); the remaining fields describe the flattened result.
 */
export interface StaticTrackStats {
  readonly sourceMeshes: number;
  readonly visibleMeshes: number;
  readonly hiddenMeshes: number;
  readonly instancedGroups: number;
  readonly instancedInstances: number;
  readonly individualMeshes: number;
  readonly fallback: boolean;
}

export interface BatchStaticTrackResult {
  readonly object: THREE.Object3D;
  readonly stats: StaticTrackStats;
}

export interface BatchStaticGroupsResult<K extends string> {
  readonly groups: Record<K, THREE.Group>;
  readonly stats: StaticTrackStats;
}

interface MeshEntry {
  readonly source: THREE.Object3D;
  readonly matrixWorld: THREE.Matrix4;
  readonly visible: boolean;
  readonly renderOrder: number;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly frustumCulled: boolean;
  readonly layersMask: number;
  readonly name: string;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material | THREE.Material[];
  readonly instanced: THREE.InstancedMesh | null;
  /** Batch key for opaque, single-material regular meshes. */
  readonly batchKey: string | null;
}

function isNonMeshRenderable(node: THREE.Object3D): boolean {
  const renderable = node as { isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
  return renderable.isPoints === true || renderable.isLine === true || renderable.isSprite === true;
}

function hasMorphTargets(mesh: THREE.Mesh): boolean {
  if (mesh.morphTargetInfluences && mesh.morphTargetInfluences.length > 0) return true;
  const morphAttributes = mesh.geometry?.morphAttributes;
  if (!morphAttributes) return false;
  return Object.values(morphAttributes).some((attribute) => attribute.length > 0);
}

function batchKeyFor(mesh: THREE.Mesh, material: THREE.Material): string {
  return `${mesh.geometry.uuid}|${material.uuid}|${mesh.renderOrder}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
}

function collectEntries(source: THREE.Object3D): {
  entries: MeshEntry[];
  sourceMeshes: number;
  visibleMeshes: number;
  hiddenMeshes: number;
  fallback: boolean;
} {
  source.updateMatrixWorld(true);

  const entries: MeshEntry[] = [];
  let sourceMeshes = 0;
  let visibleMeshes = 0;
  let hiddenMeshes = 0;
  let fallback = false;

  const walk = (node: THREE.Object3D, parentVisible: boolean): void => {
    const visible = parentVisible && node.visible;

    if (node instanceof THREE.Mesh) {
      sourceMeshes += 1;
      if (visible) visibleMeshes += 1;
      else hiddenMeshes += 1;

      const isInstanced = node instanceof THREE.InstancedMesh;
      const skinned = (node as THREE.SkinnedMesh).isSkinnedMesh === true;
      const morphed = !isInstanced && hasMorphTargets(node);

      if (skinned || morphed) fallback = true;

      const material = node.material;
      const singleMaterial = !Array.isArray(material) && material !== undefined;
      const batchable =
        !isInstanced &&
        !skinned &&
        !morphed &&
        visible &&
        singleMaterial &&
        (material as THREE.Material).transparent === false;

      entries.push({
        source: node,
        matrixWorld: node.matrixWorld.clone(),
        visible,
        renderOrder: node.renderOrder,
        castShadow: node.castShadow,
        receiveShadow: node.receiveShadow,
        frustumCulled: node.frustumCulled,
        layersMask: node.layers.mask,
        name: node.name,
        geometry: node.geometry,
        material,
        instanced: isInstanced ? node : null,
        batchKey: batchable ? batchKeyFor(node, material as THREE.Material) : null,
      });
    } else if (isNonMeshRenderable(node)) {
      fallback = true;
    }

    for (const child of node.children) walk(child, visible);
  };

  walk(source, true);
  return { entries, sourceMeshes, visibleMeshes, hiddenMeshes, fallback };
}

function buildFlatGroup(
  name: string,
  entries: readonly MeshEntry[],
): {
  group: THREE.Group;
  instancedGroups: number;
  instancedInstances: number;
  individualMeshes: number;
} {
  const groups = new Map<string, MeshEntry[]>();
  for (const entry of entries) {
    if (!entry.batchKey) continue;
    const group = groups.get(entry.batchKey);
    if (group) group.push(entry);
    else groups.set(entry.batchKey, [entry]);
  }

  const flat = new THREE.Group();
  flat.name = name;

  const batchedEntries = new Set<MeshEntry>();
  let instancedGroups = 0;
  let instancedInstances = 0;

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const first = group[0]!;
    const material = first.material as THREE.Material;
    const mesh = new THREE.InstancedMesh(first.geometry, material, group.length);
    mesh.name = `${first.name || name}-batch-${instancedGroups}`;
    mesh.renderOrder = first.renderOrder;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.frustumCulled = group.every((entry) => entry.frustumCulled);
    mesh.matrixAutoUpdate = false;
    mesh.layers.mask = group.reduce((mask, entry) => mask | entry.layersMask, 0);

    for (let index = 0; index < group.length; index++) {
      mesh.setMatrixAt(index, group[index]!.matrixWorld);
      batchedEntries.add(group[index]!);
    }
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    flat.add(mesh);

    instancedGroups += 1;
    instancedInstances += group.length;
  }

  let individualMeshes = 0;
  for (const entry of entries) {
    if (batchedEntries.has(entry)) continue;

    if (entry.instanced) {
      const instanced = entry.instanced;
      instanced.removeFromParent();
      instanced.matrixAutoUpdate = false;
      instanced.matrix.copy(entry.matrixWorld);
      instanced.matrixWorld.copy(entry.matrixWorld);
      instanced.matrixWorldNeedsUpdate = false;
      instanced.visible = entry.visible;
      flat.add(instanced);
      individualMeshes += 1;
      continue;
    }

    const mesh = new THREE.Mesh(entry.geometry, entry.material);
    mesh.name = entry.name;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(entry.matrixWorld);
    mesh.matrixWorld.copy(entry.matrixWorld);
    mesh.matrixWorldNeedsUpdate = false;
    mesh.visible = entry.visible;
    mesh.renderOrder = entry.renderOrder;
    mesh.castShadow = entry.castShadow;
    mesh.receiveShadow = entry.receiveShadow;
    mesh.frustumCulled = entry.frustumCulled;
    mesh.layers.mask = entry.layersMask;
    flat.add(mesh);
    individualMeshes += 1;
  }

  flat.updateMatrixWorld(true);
  return { group: flat, instancedGroups, instancedInstances, individualMeshes };
}

/**
 * Flattens a loaded static model into renderer-friendly batches.
 *
 * Repeated opaque single-material meshes that share geometry, material, render
 * order and shadow flags become one `InstancedMesh` per group (count >= 2).
 * Everything else — singletons, transparent materials, multiple materials,
 * hidden nodes and existing `InstancedMesh` nodes — is preserved as an
 * individual mesh with its world matrix baked in. The input tree is never
 * mutated in place and is only returned as-is (with `stats.fallback`) when the
 * content cannot be batched safely (skinned/morphed meshes or non-mesh
 * renderables).
 */
export function batchStaticTrack(source: THREE.Object3D): BatchStaticTrackResult {
  const { entries, sourceMeshes, visibleMeshes, hiddenMeshes, fallback } = collectEntries(source);

  if (fallback) {
    console.warn(
      "batchStaticTrack: unsupported static content (skinned, morphed or non-mesh renderable); keeping the authored tree.",
    );
    return {
      object: source,
      stats: {
        sourceMeshes,
        visibleMeshes,
        hiddenMeshes,
        instancedGroups: 0,
        instancedInstances: 0,
        individualMeshes: 0,
        fallback: true,
      },
    };
  }

  const built = buildFlatGroup(`${source.name || "static-track"}-batched`, entries);
  return {
    object: built.group,
    stats: {
      sourceMeshes,
      visibleMeshes,
      hiddenMeshes,
      instancedGroups: built.instancedGroups,
      instancedInstances: built.instancedInstances,
      individualMeshes: built.individualMeshes,
      fallback: false,
    },
  };
}

/**
 * Flattens a loaded static model into independently toggleable layer groups
 * (e.g., floor, shell, glazing, ceiling, interior), batching repeated opaque
 * meshes per layer while preserving world transforms and transparent sorting.
 */
export function batchStaticGroups<K extends string>(
  source: THREE.Object3D,
  keys: readonly K[],
  classify: (mesh: THREE.Mesh) => K,
): BatchStaticGroupsResult<K> {
  const { entries, sourceMeshes, visibleMeshes, hiddenMeshes, fallback } = collectEntries(source);

  const buckets = new Map<K, MeshEntry[]>();
  for (const key of keys) buckets.set(key, []);

  for (const entry of entries) {
    const key = classify(entry.source as THREE.Mesh);
    buckets.get(key)!.push(entry);
  }

  const groups = {} as Record<K, THREE.Group>;
  let instancedGroups = 0;
  let instancedInstances = 0;
  let individualMeshes = 0;

  if (fallback) {
    console.warn(
      "batchStaticGroups: unsupported static content (skinned, morphed or non-mesh renderable); keeping individual meshes per layer.",
    );
    for (const key of keys) {
      const group = new THREE.Group();
      group.name = key;
      for (const entry of buckets.get(key)!) {
        const mesh = new THREE.Mesh(entry.geometry, entry.material);
        mesh.name = entry.name;
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(entry.matrixWorld);
        mesh.matrixWorld.copy(entry.matrixWorld);
        mesh.matrixWorldNeedsUpdate = false;
        mesh.visible = entry.visible;
        mesh.renderOrder = entry.renderOrder;
        mesh.castShadow = entry.castShadow;
        mesh.receiveShadow = entry.receiveShadow;
        mesh.frustumCulled = entry.frustumCulled;
        mesh.layers.mask = entry.layersMask;
        group.add(mesh);
        individualMeshes += 1;
      }
      group.updateMatrixWorld(true);
      groups[key] = group;
    }
    return {
      groups,
      stats: {
        sourceMeshes,
        visibleMeshes,
        hiddenMeshes,
        instancedGroups: 0,
        instancedInstances: 0,
        individualMeshes,
        fallback: true,
      },
    };
  }

  for (const key of keys) {
    const built = buildFlatGroup(key, buckets.get(key)!);
    groups[key] = built.group;
    instancedGroups += built.instancedGroups;
    instancedInstances += built.instancedInstances;
    individualMeshes += built.individualMeshes;
  }

  return {
    groups,
    stats: {
      sourceMeshes,
      visibleMeshes,
      hiddenMeshes,
      instancedGroups,
      instancedInstances,
      individualMeshes,
      fallback: false,
    },
  };
}
