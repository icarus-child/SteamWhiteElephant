"use client";

import * as THREE from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";

const cache = new Map<string, Promise<THREE.Texture>>();

/**
 * Loads an .exr environment map exactly once per URL, no matter how
 * many components request it. Without this, every consumer (e.g. each
 * WrappedPresent card) independently fetches and decodes the same file,
 * and the synchronous decode freezes the main thread (and any rAF loop,
 * like the WebGL background) every time.
 */
export function loadCachedEnvironment(src: string): Promise<THREE.Texture> {
  let entry = cache.get(src);
  if (!entry) {
    const loader = new EXRLoader() as unknown as {
      load: (
        url: string,
        onLoad: (t: THREE.Texture) => void,
        onError?: (e: unknown) => void,
      ) => void;
    };
    entry = new Promise<THREE.Texture>((resolve, reject) => {
      loader.load(
        src,
        (texture) => {
          texture.mapping = THREE.EquirectangularReflectionMapping;
          resolve(texture);
        },
        (err) => {
          cache.delete(src);
          reject(err);
        },
      );
    });
    cache.set(src, entry);
  }
  return entry;
}