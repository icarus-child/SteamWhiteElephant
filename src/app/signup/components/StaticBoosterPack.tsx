import BoosterPack from "@/app/components/BoosterPack";
import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";

type BoosterPackProps = {
  isHovered: boolean;
  albedo: THREE.CanvasTexture<HTMLCanvasElement> | null;
};

export default function StaticBoosterPack({
  isHovered,
  albedo,
}: BoosterPackProps) {
  const gltf = useGLTF("/wrapped-present/booster-pack.glb");
  const model = useMemo(() => {
    return gltf.scene.clone(true);
  }, [gltf.scene]);
  return <BoosterPack isHovered={isHovered} model={model} albedo={albedo} />;
}
