import * as THREE from "three";
import { ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import EnvironmentWithFallback from "@/app/components/EnvironmentWithFallback";
import { ReactSketchCanvas, ReactSketchCanvasRef } from "react-sketch-canvas";
import { isFirefox } from "react-device-detect";
import { Canvas } from "@react-three/fiber";
import Input from "@/app/components/Input";
import StaticBoosterPack from "./StaticBoosterPack";
import { useDrawingPersistence } from "@/hooks/useDrawingPersistence";
import {
  buildDrawingEnvelope,
  DRAWING_FILE_EXT,
  MAX_DRAWING_FILE_BYTES,
  parseDrawingEnvelope,
  WRAPS,
} from "@/lib/drawingEnvelope";

function WrappingButton({
  color,
  selected,
  onSelect,
}: {
  color: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      className={`w-10 aspect-square rounded-lg ${selected ? "border-4 border-white" : ""}`}
      style={{ backgroundColor: color }}
      type="button"
      onClick={onSelect}
    />
  );
}

type MiniSketchPadProps = {
  onTextureChange: (blob: Blob) => void;
  onGiftNameChange: (event: ChangeEvent<HTMLInputElement>) => void;
  initialGiftName?: string;
};

export default function MiniSketchPad({
  onTextureChange,
  onGiftNameChange,
  initialGiftName,
}: MiniSketchPadProps) {
  const [selectedWrap, setSelectedWrap] = useState<number>(0);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [giftName, setGiftName] = useState<string>(
    initialGiftName ?? "Custom Name",
  );
  const [color, setColor] = useState("#6699ff");
  const [mode, setMode] = useState<"pen" | "eraser">("pen");
  const canvasRef = useRef<ReactSketchCanvasRef>(null);
  const backgroundImageRef = useRef<HTMLImageElement | null>(null);
  const foregroundImageRef = useRef<HTMLImageElement | null>(null);
  const rasterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textureRef = useRef<THREE.CanvasTexture | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const syncVersionRef = useRef(0);

  const { savePaths, loadPaths, clearPaths } =
    useDrawingPersistence("signup-drawing");
  const restoredRef = useRef(false);

  function handleGiftNameChange(event: ChangeEvent<HTMLInputElement>) {
    onGiftNameChange(event);
    setGiftName(event.target.value);
  }

  // Sync local giftName state when the parent provides a persisted value
  useEffect(() => {
    if (initialGiftName) setGiftName(initialGiftName);
  }, [initialGiftName]);

  // Restore saved drawing paths on mount
  useEffect(() => {
    loadPaths().then((savedPaths) => {
      if (!savedPaths || restoredRef.current) return;
      restoredRef.current = true;
      if (canvasRef.current) {
        canvasRef.current.loadPaths(savedPaths as any);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Export drawing as a downloadable text file that can be re-imported later
  const handleExportDrawing = useCallback(async () => {
    if (!canvasRef.current) return;
    const paths = await canvasRef.current.exportPaths();
    const envelope = buildDrawingEnvelope(selectedWrap, giftName, paths);
    const blob = new Blob([JSON.stringify(envelope)], {
      type: "text/plain",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `present-drawing${DRAWING_FILE_EXT}`;
    a.click();
    URL.revokeObjectURL(url);
  }, [selectedWrap, giftName]);

  // Import a drawing file previously exported from this tool
  const handleImportDrawing = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = ""; // allow re-importing the same file
      if (!file || !canvasRef.current) return;
      if (file.size > MAX_DRAWING_FILE_BYTES) {
        alert("That file is too large to be a drawing export.");
        return;
      }
      const envelope = parseDrawingEnvelope(await file.text());
      if (!envelope) {
        alert("That file is not a valid drawing export.");
        return;
      }
      setSelectedWrap(envelope.wrap);
      setGiftName(envelope.giftName);
      canvasRef.current.resetCanvas();
      canvasRef.current.loadPaths(envelope.paths);
    },
    [],
  );

  // Clear drawing and persisted data
  const handleClearDrawing = useCallback(async () => {
    if (canvasRef.current) {
      canvasRef.current.resetCanvas();
    }
    await clearPaths();
    restoredRef.current = false;
  }, [clearPaths]);

  // Called whenever the sketch canvas changes (stroke, undo, redo, etc.)
  const handleCanvasChange = useCallback(async () => {
    // Persist paths for recovery on reload
    if (canvasRef.current) {
      const paths = await canvasRef.current.exportPaths();
      savePaths(paths);
    }
    // Sync to 3D texture
    syncSketchToTexture();
  }, [savePaths]);

  useEffect(() => {
    const bgImg = new window.Image();
    bgImg.src = `/wrapped-present/${WRAPS[selectedWrap].name}_Albedo_Background.png`;

    const fgImg = new window.Image();
    fgImg.src = `/wrapped-present/${WRAPS[selectedWrap].name}_Albedo_Foreground.png`;

    bgImg.onload = () => {
      backgroundImageRef.current = bgImg;
      syncSketchToTexture();
    };

    fgImg.onload = () => {
      foregroundImageRef.current = fgImg;
      syncSketchToTexture();
    };
  }, [selectedWrap]);

  useEffect(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 1024;
    rasterCanvasRef.current = c;

    const t = new THREE.CanvasTexture(c);
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;

    t.repeat.set(1, -1);
    t.center.set(0.5, 0.5);

    textureRef.current = t;
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (!isFirefox) return;
      document
        .querySelectorAll('[id^="react-sketch-canvas__stroke-group"]')
        .forEach((el) => el.removeAttribute("mask"));
    }, 0);

    return () => clearTimeout(timeout);
  }, []);

  async function syncSketchToTexture() {
    const version = ++syncVersionRef.current;
    if (!canvasRef.current || !rasterCanvasRef.current) return;

    const svg = await canvasRef.current.exportSvg();
    if (version !== syncVersionRef.current) return;

    const ctx = rasterCanvasRef.current.getContext("2d")!;
    const img = new Image();
    img.onload = () => {
      if (version !== syncVersionRef.current) return;
      if (
        !backgroundImageRef.current ||
        !foregroundImageRef.current ||
        !textureRef.current
      )
        return;
      const modelCanvasSize = 1024;
      const drawingCenter = {
        x: 820,
        y: 720,
      };
      const drawingCanvasPosition = {
        x: drawingCenter.x - modelCanvasSize / 2,
        y: drawingCenter.y - modelCanvasSize / 2,
      };
      const drawingCanvasSize = { x: 400, y: 600 };
      const padding = 1;

      ctx.clearRect(
        0,
        0,
        rasterCanvasRef.current?.width ?? 0,
        rasterCanvasRef.current?.height ?? 0,
      );
      ctx.drawImage(
        backgroundImageRef.current,
        0,
        0,
        modelCanvasSize,
        modelCanvasSize,
      );
      ctx.drawImage(
        img,
        padding + drawingCanvasPosition.x,
        padding + drawingCanvasPosition.y,
        drawingCanvasSize.x - 2 * padding,
        drawingCanvasSize.y - 2 * padding,
      );
      ctx.drawImage(
        foregroundImageRef.current,
        0,
        0,
        modelCanvasSize,
        modelCanvasSize,
      );
      textureRef.current.needsUpdate = true;

      rasterCanvasRef.current?.toBlob((blob: any) => {
        if (blob && version === syncVersionRef.current) onTextureChange(blob);
      }, "image/png");
    };

    img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  return (
    <>
      <div className="flex flex-col gap-2 w-fit">
        <div className="flex items-center gap-2 bg-zinc-100 p-2 rounded-lg">
          <button
            onClick={() => {
              setMode("pen");
              canvasRef.current?.eraseMode(false);
            }}
            className={`px-2 py-1 rounded ${
              mode === "pen" ? "bg-zinc-800 text-white" : "bg-white text-black"
            }`}
            type="button"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4"></path>
              <path d="M13.5 6.5l4 4"></path>
            </svg>
          </button>

          <button
            onClick={() => {
              setMode("eraser");
              canvasRef.current?.eraseMode(true);
            }}
            className={`px-2 py-1 rounded ${
              mode === "eraser"
                ? "bg-zinc-800 text-white"
                : "bg-white text-black"
            }`}
            type="button"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3"></path>
              <path d="M18 13.3l-6.3 -6.3"></path>
            </svg>
          </button>

          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="w-8 h-8 p-0 border rounded"
          />

          <button
            onClick={() => canvasRef.current?.undo()}
            className="px-2 py-1 rounded bg-white text-black active:bg-black active:text-white"
            type="button"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 14l-4-4 4-4" />
              <path d="M5 10h7a5 5 0 1 1 0 10" />
            </svg>
          </button>

          <button
            onClick={() => canvasRef.current?.redo()}
            className="px-2 py-1 rounded bg-white text-black active:bg-black active:text-white"
            type="button"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 14l4-4-4-4" />
              <path d="M19 10h-7a5 5 0 1 0 0 10" />
            </svg>
          </button>

          <button
            onClick={handleExportDrawing}
            className="px-2 py-1 rounded bg-white text-black active:bg-black active:text-white"
            type="button"
            title="Save drawing file (re-importable)"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          </button>

          <button
            onClick={() => importInputRef.current?.click()}
            className="px-2 py-1 rounded bg-white text-black active:bg-black active:text-white"
            type="button"
            title="Load drawing file"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="text/plain,.txt"
            className="hidden"
            onChange={handleImportDrawing}
          />

          <button
            onClick={handleClearDrawing}
            className="px-2 py-1 rounded bg-white text-black active:bg-black active:text-white"
            type="button"
            title="Clear drawing"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
          </button>
        </div>

        <ReactSketchCanvas
          className="bg-[#ececec]"
          ref={canvasRef}
          canvasColor="transparent"
          strokeWidth={8}
          eraserWidth={14}
          strokeColor={color}
          allowOnlyPointerType="all"
          withTimestamp
          onChange={handleCanvasChange}
        />
      </div>
      <div className="max-w-[20em] ml-10 w-full">
        <Input
          id="gift-name"
          name="giftName"
          type="text"
          placeholder="Custom Name"
          value={giftName}
          onChange={handleGiftNameChange}
          form="text"
          className="h-fit"
        />
        <div className="flex flex-row p-5 gap-3">
          {WRAPS.map((w, i) => {
            return (
              <WrappingButton
                color={w.color}
                key={i}
                onSelect={() => setSelectedWrap(i)}
                selected={selectedWrap === i}
              />
            );
          })}
        </div>
      </div>
      <div className="grow" />
      <div
        className="h-full w-80"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <h1
          className="place-self-center text-white font-inter font-bold text-xl mt-5 text-center"
          style={{ textShadow: "10px 10px 10px #11111144" }}
        >
          {giftName.length ? giftName : "Custom Name"}
        </h1>
        <Canvas camera={{ position: [0, 0, -2], zoom: 90 }} orthographic={true}>
          <EnvironmentWithFallback
            src="/wrapped-present/christmas_photo_studio_01_2k.exr"
            rotation={[0, Math.PI, 0]}
          />
          <StaticBoosterPack
            isHovered={isHovered}
            albedo={textureRef.current}
          />
        </Canvas>
      </div>
    </>
  );
}
