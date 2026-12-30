"use client";

import * as THREE from "three";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Canvas } from "@react-three/fiber";
import BoosterPack from "./BoosterPack";
import EnvironmentWithFallback from "./EnvironmentWithFallback";
import { Present as PresentType } from "@/types/present";

export type OpeningEvent = {
  gifterId: string;
  /** Client clock (ms) at which every client should start the reveal. */
  at: number;
  /** Which client's take started it, for display. */
  openerId: string;
};

/**
 * Full-screen overlay shown while a present is being opened. Shows the wrapped
 * 3D present centered; clicking forwards to `onUnwrap`. The actual unwrap /
 * fracture animation is intentionally not implemented yet — that slot is
 * `onUnwrap`. When the unwrap finishes, the parent shows the flying game
 * artwork (handled by clientpage).
 */
export default function UnwrapOverlay(props: {
  event: OpeningEvent;
  present: PresentType | undefined;
  texture: THREE.Texture | undefined;
  model: THREE.Object3D | undefined;
  /** Whether the local player is the one who took the present. */
  isOpener: boolean;
  /** Called when the local player clicks to begin the unwrap. */
  onUnwrap: () => void;
  /** Called when the unwrap (and any follow-up) is finished. */
  onFinished: () => void;
}) {
  const { event, present, texture, model, isOpener, onUnwrap, onFinished } = props;
  const [phase, setPhase] = useState<"waiting" | "done">("waiting");
  const [mounted, setMounted] = useState(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => setMounted(true), []);

  // Non-openers auto-dismiss after a short delay (gives them time to see the overlay).
  useEffect(() => {
    if (isOpener) return;
    const t = setTimeout(onFinished, 2000);
    return () => clearTimeout(t);
  }, [isOpener, onFinished]);

  // Opener: dismiss shortly after the unwrap begins.
  useEffect(() => {
    if (!isOpener || phase !== "done") return;
    const t = setTimeout(onFinished, 1000);
    return () => clearTimeout(t);
  }, [isOpener, phase, onFinished]);

  const handleClick = useCallback(() => {
    if (!isOpener) return;
    if (phaseRef.current !== "waiting") return;
    setPhase("done");
    onUnwrap();
  }, [isOpener, onUnwrap]);

  if (!mounted || !event) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm pointer-events-auto"
      style={{ cursor: isOpener && phase === "waiting" ? "pointer" : "default" }}
      onClick={handleClick}
    >
      <h1
        className="pointer-events-none absolute top-8 text-white font-inter font-bold text-xl 3xl:text-4xl text-center"
        style={{ textShadow: "10px 10px 10px #11111199" }}
      >
        {present?.giftName ?? "…"}
      </h1>
      <div className="h-[45vh] w-[45vh] max-h-[80vw] max-w-[80vw] cursor-pointer">
        {model && (
          <Canvas
            camera={{ position: [0, 0, -2], zoom: 80 }}
            orthographic={true}
          >
            <BoosterPack model={model} isHovered={false} albedo={texture ?? null} />
            <EnvironmentWithFallback
              src="/wrapped-present/christmas_photo_studio_01_2k.exr"
              rotation={[0, Math.PI, 0]}
            />
          </Canvas>
        )}
      </div>
      <p className="pointer-events-none absolute bottom-8 text-white/80 font-inter text-sm 3xl:text-lg">
        {isOpener ? (phase === "waiting" ? "Click to unwrap" : "") : ""}
      </p>
    </div>,
    document.body,
  );
}