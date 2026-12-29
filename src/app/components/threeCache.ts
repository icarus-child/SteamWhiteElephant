"use client";

import * as THREE from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";

const cache = new Map<string, Promise<THREE.Texture>>();

type LoadFn = (
  url: string,
  onLoad: (t: THREE.Texture) => void,
  onProgress?: (e: ProgressEvent) => void,
  onError?: (e: unknown) => void,
) => void;

function createLoader(ext: string): { load: LoadFn } {
  return ext === ".exr"
    ? (new EXRLoader() as unknown as { load: LoadFn })
    : (new HDRLoader() as unknown as { load: LoadFn });
}

/**
 * Loads an .exr/.hdr environment map exactly once per URL, no matter how
 * many components request it. Without this, every consumer (e.g. each
 * WrappedPresent card) independently fetches and decodes the same file,
 * and the synchronous decode freezes the main thread (and any rAF loop,
 * like the WebGL background) every time.
 */
export function loadCachedEnvironment(src: string): Promise<THREE.Texture> {
  let entry = cache.get(src);
  if (!entry) {
    const ext = src.slice(src.lastIndexOf("."));
    const loader = createLoader(ext);
    entry = new Promise<THREE.Texture>((resolve, reject) => {
      loader.load(
        src,
        (texture) => {
          texture.mapping = THREE.EquirectangularReflectionMapping;
          resolve(texture);
        },
        undefined,
        (err) => {
          cache.delete(src); // allow retry after a failure
          reject(err);
        },
      );
    });
    cache.set(src, entry);
  }
  return entry;
}