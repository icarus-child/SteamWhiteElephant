"use client";

import * as THREE from "three";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";

// ── Types ────────────────────────────────────────────────────────────────────

interface TileGroup {
  /** Triangle indices (into the index buffer) belonging to this tile */
  triIndices: number[];
  /** Average centroid of all vertices in the tile */
  centroid: THREE.Vector3;
  /** Normalised distance from center (0 = center, 1 = edge) */
  normalizedDist: number;
}

// ── Geometry analysis ────────────────────────────────────────────────────────

function analyzeFrontFaces(
  geometry: THREE.BufferGeometry,
  gridCols: number,
  gridRows: number,
): { tiles: TileGroup[] } {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  const norm = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const idx = geometry.getIndex();
  if (!idx) throw new Error("Geometry must be indexed");

  const triCount = idx.count / 3;

  // Gather front-facing triangles (normal pointing toward camera = -Z)
  const frontTris: { centroid: THREE.Vector3; tri: number }[] = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = idx.getX(t * 3);
    const i1 = idx.getX(t * 3 + 1);
    const i2 = idx.getX(t * 3 + 2);
    const nz = norm.getZ(i0) + norm.getZ(i1) + norm.getZ(i2);
    const nx = norm.getX(i0) + norm.getX(i1) + norm.getX(i2);
    const ny = norm.getY(i0) + norm.getY(i1) + norm.getY(i2);
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len > 0 && nz / len > 0.5) {
      const cx = (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3;
      const cy = (pos.getY(i0) + pos.getY(i1) + pos.getY(i2)) / 3;
      const cz = (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3;
      frontTris.push({ centroid: new THREE.Vector3(cx, cy, cz), tri: t });
    }
  }

  // Compute bounding box of front faces for grid partitioning
  let minX = Infinity,
    maxX = -Infinity;
  let minY = Infinity,
    maxY = -Infinity;
  for (const ft of frontTris) {
    if (ft.centroid.x < minX) minX = ft.centroid.x;
    if (ft.centroid.x > maxX) maxX = ft.centroid.x;
    if (ft.centroid.y < minY) minY = ft.centroid.y;
    if (ft.centroid.y > maxY) maxY = ft.centroid.y;
  }

  const rangeX = maxX - minX || 1;
  const rangeY = maxY - minY || 1;

  // Partition into grid tiles
  const tileMap = new Map<string, TileGroup>();
  for (const ft of frontTris) {
    const col = Math.min(
      Math.floor(((ft.centroid.x - minX) / rangeX) * gridCols),
      gridCols - 1,
    );
    const row = Math.min(
      Math.floor(((ft.centroid.y - minY) / rangeY) * gridRows),
      gridRows - 1,
    );
    const key = `${col}_${row}`;

    if (!tileMap.has(key)) {
      tileMap.set(key, {
        triIndices: [],
        centroid: new THREE.Vector3(0, 0, 0),
        normalizedDist: 0,
      });
    }
    const tile = tileMap.get(key)!;
    tile.triIndices.push(ft.tri);
    tile.centroid.add(ft.centroid);
  }

  // Average centroids & compute normalized distance from center
  const rawTiles = [...tileMap.values()];
  let cx = 0,
    cy = 0;
  for (const t of rawTiles) {
    cx += t.centroid.x;
    cy += t.centroid.y;
  }
  cx /= rawTiles.length;
  cy /= rawTiles.length;

  let maxDist = 0;
  for (const t of rawTiles) {
    const dx = t.centroid.x - cx;
    const dy = t.centroid.y - cy;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > maxDist) maxDist = d;
  }

  const tiles: TileGroup[] = rawTiles.map((t) => {
    t.centroid.divideScalar(t.triIndices.length);
    const dx = t.centroid.x - cx;
    const dy = t.centroid.y - cy;
    const d = Math.sqrt(dx * dx + dy * dy);
    t.normalizedDist = maxDist > 0 ? d / maxDist : 0;
    return t;
  });

  return { tiles };
}

// ── Easing ───────────────────────────────────────────────────────────────────

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/** Clone the geometry of the first mesh found under `root` (or null). */
function cloneFirstMeshGeometry(
  root: THREE.Object3D,
): THREE.BufferGeometry | null {
  let geo: THREE.BufferGeometry | null = null;
  root.traverse((child: THREE.Object3D & { isMesh?: boolean }) => {
    if (child.isMesh && !geo) {
      geo = (child as THREE.Mesh).geometry.clone();
    }
  });
  return geo;
}

// ── Scene component (drop inside a <Canvas>) ────────────────────────────────

export default function PresentTearAnimation({
  model,
  albedo,
  normalMap,
  onComplete,
}: {
  model: THREE.Object3D;
  albedo: THREE.Texture | null | undefined;
  normalMap: THREE.Texture | null | undefined;
  onComplete: () => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null!);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const { geometry, tiles } = useMemo(() => {
    const geo = cloneFirstMeshGeometry(model);

    if (!geo) return { geometry: null, tiles: [] as TileGroup[] };

    // Store original positions for per-frame computation
    const posAttr = geo.getAttribute("position") as THREE.BufferAttribute;
    geo.setAttribute(
      "_origPos",
      new THREE.BufferAttribute(Float32Array.from(posAttr.array), 3),
    );

    const GRID_COLS = 6;
    const GRID_ROWS = 12;
    const { tiles } = analyzeFrontFaces(geo, GRID_COLS, GRID_ROWS);

    console.log("[PresentTear] Geometry cloned, tiles:", tiles.length);
    console.log(
      "[PresentTear] Total triangles:",
      (geo.getIndex()?.count || 0) / 3,
    );
    console.log(
      "[PresentTear] Front-face tiles:",
      tiles.map((t) => ({
        tris: t.triIndices.length,
        dist: t.normalizedDist.toFixed(2),
      })),
    );

    return { geometry: geo, tiles };
  }, [model]);

  // Animation timing refs
  const elapsedRef = useRef(0);
  const doneRef = useRef(false);

  useEffect(() => {
    elapsedRef.current = 0;
    doneRef.current = false;
  }, [geometry]);

  const TEAR_DURATION = 1200;
  const STAGGER_WINDOW = 400;
  const TILE_ANIM_DURATION = 600;
  const SETTLE_PAUSE = 200;

  const frameCountRef = useRef(0);

  useFrame((_, delta) => {
    if (!geometry || doneRef.current) return;

    elapsedRef.current += delta * 1000;
    frameCountRef.current++;

    if (frameCountRef.current % 10 === 0) {
      const posAttr = geometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;
      const posArr = posAttr?.array as Float32Array;
      const sampleZ =
        posArr && tiles.length > 0 && tiles[0].triIndices.length > 0
          ? posArr[tiles[0].triIndices[0] * 3 + 2]
          : "N/A";
      console.log(
        `[PresentTear] frame=${frameCountRef.current} elapsed=${elapsedRef.current.toFixed(0)}ms tiles=${tiles.length} sampleZ=${typeof sampleZ === "number" ? sampleZ.toFixed(3) : sampleZ}`,
      );
    }

    if (elapsedRef.current >= TEAR_DURATION + SETTLE_PAUSE) {
      console.log("[PresentTear] Animation complete");
      doneRef.current = true;
      onCompleteRef.current();
      return;
    }

    const origPosAttr = geometry.getAttribute(
      "_origPos",
    ) as THREE.BufferAttribute;
    const origPos = origPosAttr.array as Float32Array;
    const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
    const posArray = posAttr.array as Float32Array;
    const idx = geometry.getIndex();
    if (!idx) return;

    // Reset positions to original
    posArray.set(origPos);

    let activeTiles = 0;
    for (const tile of tiles) {
      const tileStart = tile.normalizedDist * STAGGER_WINDOW;
      const tileElapsed = elapsedRef.current - tileStart;
      if (tileElapsed <= 0) continue;
      activeTiles++;

      const t = Math.min(tileElapsed / TILE_ANIM_DURATION, 1);
      const eased = easeOutCubic(t);

      const zOffset = eased * 3.0;
      const scale = 1 - eased * 0.5;
      const cx = tile.centroid.x;
      const cy = tile.centroid.y;

      for (const tri of tile.triIndices) {
        const i0 = idx.getX(tri * 3);
        const i1 = idx.getX(tri * 3 + 1);
        const i2 = idx.getX(tri * 3 + 2);

        for (const vi of [i0, i1, i2]) {
          const ox = origPos[vi * 3];
          const oy = origPos[vi * 3 + 1];
          const oz = origPos[vi * 3 + 2];

          posArray[vi * 3] = cx + (ox - cx) * scale;
          posArray[vi * 3 + 1] = cy + (oy - cy) * scale;
          posArray[vi * 3 + 2] = oz + zOffset;
        }
      }
    }

    posAttr.needsUpdate = true;
    geometry.computeVertexNormals();

    if (frameCountRef.current % 10 === 0) {
      console.log(`[PresentTear] activeTiles=${activeTiles}/${tiles.length}`);
    }
  });

  if (!geometry) return null;

  return (
    <mesh ref={meshRef} geometry={geometry}>
      <meshStandardMaterial
        map={albedo ?? null}
        normalMap={normalMap ?? undefined}
        normalScale={new THREE.Vector2(1, 1)}
        roughness={0}
        metalness={0}
        transparent
        opacity={1}
      />
    </mesh>
  );
}
