"use client";

import { useThree } from "@react-three/fiber";
import { useEffect, useState } from "react";
import * as THREE from "three";
import { loadCachedEnvironment } from "./threeCache";

type EnvironmentWithFallbackProps = {
  src: string;
  intensity?: number;
  rotation?: [number, number, number];
};

/**
 * Shows simple placeholder lights until the environment map has loaded,
 * then applies it to the scene. Avoids a "flat/dim" look while the
 * EXR file downloads.
 */
export default function EnvironmentWithFallback({
  src,
  intensity = 1,
  rotation = [0, 0, 0],
}: EnvironmentWithFallbackProps) {
  const { scene } = useThree();
  const [envMap, setEnvMap] = useState<THREE.Texture | null>(null);

  // Loads via a shared per-URL cache so only one fetch+decode happens
  // no matter how many components use the same environment map.
  useEffect(() => {
    let cancelled = false;
    loadCachedEnvironment(src)
      .then((texture) => {
        if (cancelled) return;
        setEnvMap(texture);
      })
      .catch((err) => console.error("Failed to load environment map:", err));
    return () => {
      cancelled = true;
    };
  }, [src]);

  // Apply to the scene once loaded, restore previous state on unmount
  useEffect(() => {
    if (!envMap) return;
    scene.environment = envMap;
    scene.environmentIntensity = intensity;
    scene.environmentRotation.set(...rotation);
    return () => {
      scene.environment = null;
      scene.environmentIntensity = 1;
    };
  }, [envMap, intensity, rotation, scene]);

  if (envMap) return null;

  // Placeholder lighting while the HDR loads
  return (
    <>
      <ambientLight color="#FFF5F5" intensity={1} />
      <directionalLight color="#FFF8F0" position={[2, 3, -2]} intensity={3} />
      <directionalLight
        color="#FFF0E0"
        position={[-2, -1, 2]}
        intensity={0.8}
      />
    </>
  );
}
