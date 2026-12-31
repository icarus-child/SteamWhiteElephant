"use client";

import * as THREE from "three";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Canvas } from "@react-three/fiber";
import BoosterPack from "./BoosterPack";
import EnvironmentWithFallback from "./EnvironmentWithFallback";
import PresentTearAnimation from "./PresentTearAnimation";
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
  /**
   * Incremented each time the server broadcasts a DismissAction (i.e. the
   * opener clicked). All clients (including the opener) dismiss when this
   * changes.
   */
  dismissSignal: number;
  /** Send a "dismiss" message to the server (called when the opener clicks). */
  sendDismissAction: () => void;
  /** Called when the unwrap animation is triggered (opener clicks). */
  onUnwrapAction: () => void;
  /** Called when the overlay should close entirely. */
  onFinishedAction: () => void;
}) {
  const {
    event,
    present,
    texture,
    model,
    isOpener,
    dismissSignal,
    sendDismissAction,
    onUnwrapAction,
    onFinishedAction,
  } = props;
  const [phase, setPhase] = useState<"waiting" | "done">("waiting");
  const [mounted, setMounted] = useState(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const [tearing, setTearing] = useState(false);
  const tearingRef = useRef(false);
  const [normalMap, setNormalMap] = useState<THREE.Texture | null>(null);

  // Latch the opener flag on first mount.
  const isOpenerRef = useRef(isOpener);

  // Load normal map texture imperatively (useTexture from drei requires being inside <Canvas>)
  useEffect(() => {
    const loader = new THREE.TextureLoader();
    loader.load("/wrapped-present/NormalMap.png", (tex) => {
      setNormalMap(tex);
    });
  }, []);

  useEffect(() => setMounted(true), []);

  // All clients (opener and non-openers) dismiss when the server broadcasts
  // a DismissAction. `dismissSignal` increments from 0 on the first dismiss.
  const prevDismissSignal = useRef(dismissSignal);
  useEffect(() => {
    if (dismissSignal === prevDismissSignal.current) return; // no change yet
    prevDismissSignal.current = dismissSignal;
    // Transition to tear animation phase; onFinished is called by the tear's onComplete
    if (!tearingRef.current) {
      tearingRef.current = true;
      setTearing(true);
      setPhase("done");
    }
  }, [dismissSignal]);

  const handleClick = useCallback(() => {
    if (!isOpenerRef.current) return;
    if (phaseRef.current !== "waiting") return;
    tearingRef.current = true;
    setTearing(true);
    setPhase("done");
    onUnwrapAction();
    sendDismissAction();
  }, [onUnwrapAction, sendDismissAction]);

  if (!mounted || !event) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm pointer-events-auto"
      style={{
        cursor: isOpener && phase === "waiting" ? "pointer" : "default",
      }}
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
            {!tearing ? (
              <BoosterPack
                model={model}
                isHovered={false}
                albedo={texture ?? null}
              />
            ) : (
              <PresentTearAnimation
                model={model}
                albedo={texture ?? null}
                normalMap={normalMap}
                onComplete={onFinished}
              />
            )}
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
