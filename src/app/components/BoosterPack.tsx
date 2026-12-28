"use client";

import * as THREE from "three";
import { useFrame, ThreeElements } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Vector3 } from "three";
import { useTexture } from "@react-three/drei";

type BoosterPackProps = {
  model: any;
  isHovered: boolean;
  albedo: THREE.CanvasTexture<HTMLCanvasElement> | null;
  extra?: ThreeElements["mesh"];
};

export default function BoosterPack({
  model,
  extra,
  isHovered,
  albedo,
}: BoosterPackProps) {
  const meshRef = useRef<THREE.Object3D>(null!);
  const { pointer } = useThree();
  const target = new Vector3();
  const normalMap = useTexture("/wrapped-present/NormalMap.png");

  // Don't render if model is null or undefined
  if (!model) {
    return null;
  }

  useEffect(() => {
    model.traverse((child: any) => {
      if (child instanceof THREE.Mesh) {
        if (child.material) {
          child.material.normalMap = normalMap;
          child.material.normalScale = new THREE.Vector2(1, 1);
          child.material.map = albedo;
          child.material.roughness = 0;
          child.material.metalness = 0;
          child.material.needsUpdate = true;
        }
      }
    });
  }, [model, normalMap, albedo]);

  useFrame(() => {
    const mesh = meshRef.current;

    if (isHovered) {
      target.set(pointer.x, pointer.y, 0.8);
    } else {
      target.set(0, 0, 0);
    }

    const lookVector = target.clone().sub(mesh.position);
    const targetRotationY = Math.atan2(lookVector.x, lookVector.z);
    const targetRotationX = Math.atan2(lookVector.y, lookVector.z);
    mesh.rotation.y += (targetRotationY - mesh.rotation.y) * 0.1;
    mesh.rotation.x += (targetRotationX * 0.4 - mesh.rotation.x) * 0.1;
  });

  return <primitive {...extra} ref={meshRef} object={model} />;
}
