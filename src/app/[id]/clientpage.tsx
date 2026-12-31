"use client";

import * as THREE from "three";
import Draggable from "@/app/components/Draggable";
import Present from "@/app/components/Present";
import WrappedPresent from "@/app/components/WrappedPresent";
import { useGameState } from "./gamestate";
import { Player, RoomPlayer } from "@/types/player";
import { redirect, useParams } from "next/navigation";
import { Present as PresentType } from "@/types/present";
import {
  MutableRefObject,
  RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import PostGame from "./postgame";
import Lobby from "./lobby";
import { Canvas } from "@react-three/fiber";
import { useGLTF, View } from "@react-three/drei";
import UnwrapOverlay, { OpeningEvent } from "@/app/components/UnwrapOverlay";
import WebGLBackground from "../components/WebGLBackground";
import { preload } from "react-dom";
import { wsscheme } from "@/constants";
import { getVerticalImageUrl } from "@/constants/steamImages";
import { loadCachedEnvironment } from "@/app/components/threeCache";
import { PlayerLobbyActions } from "@/app/components/Present";

const ENV_SRC = "/wrapped-present/christmas_photo_studio_01_2k.exr";

// Kick off the EXR fetch+decode once, as early as possible, so the cached
// promise resolves before components need it instead of triggering many
// simultaneous decodes that block the main thread (and freeze the
// WebGL background).
loadCachedEnvironment(ENV_SRC).catch(() => {});

function deepCloneModel(source: THREE.Object3D) {
  const clone = source.clone(true);

  clone.traverse((child: any) => {
    if (child.isMesh && child.material) {
      if (Array.isArray(child.material)) {
        child.material = child.material.map((m: any) => m.clone());
      } else {
        child.material = child.material.clone();
      }
    }
  });

  return clone;
}

function useModelPool(source: THREE.Object3D, count: number) {
  const [pool, setPool] = useState<THREE.Object3D[]>([]);

  useEffect(() => {
    const next: THREE.Object3D[] = [];
    for (let i = 0; i < count; i++) {
      next.push(deepCloneModel(source));
    }
    setPool(next);
  }, [count, source]);

  return pool;
}

export async function blobToThreeTexture(blob: Blob): Promise<THREE.Texture> {
  const bitmap = await createImageBitmap(blob);

  const texture = new THREE.Texture(bitmap);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  return texture;
}

function usePresentTextures(
  presents: PresentType[],
): Map<string, THREE.Texture> {
  const [textures, setTextures] = useState<Map<string, THREE.Texture>>(
    new Map(),
  );
  const texturesRef = useRef(textures);
  texturesRef.current = textures;

  useEffect(() => {
    let cancelled = false;

    async function loadTextures() {
      const entries = await Promise.all(
        presents.map(async (p) => {
          if (texturesRef.current.has(p.gifterId)) return null;

          const res = await fetch("/api/texture?id=" + p.gifterId, {
            method: "GET",
          });
          const blob = await res.blob();
          const tex = await blobToThreeTexture(blob);
          return [p.gifterId, tex] as const;
        }),
      );

      if (cancelled) return;

      setTextures((prev) => {
        const next = new Map(prev);
        for (const e of entries) {
          if (e) next.set(e[0], e[1]);
        }
        return next;
      });
    }

    loadTextures();
    return () => {
      cancelled = true;
    };
  }, [presents]);

  return textures;
}

type ClientGameProps = {
  player: RoomPlayer;
};

export default function ClientGame({ player }: ClientGameProps) {
  const roomId = useParams().id as string;
  if (roomId != player.room) redirect(`/${player.room}`);

  const gltf = useGLTF("/wrapped-present/booster-pack.glb");

  const [scrollEventPresents, setScrollEventPresents] = useState<
    WheelEvent | undefined
  >(undefined);

  const handleKickRedirect = useCallback(() => {
    window.location.href = "/signup";
  }, []);

  const [
    players,
    presents,
    turnIndex,
    takePresent,
    isStarted,
    startGame,
    socketRef,
    openingEvent,
    setOpeningEvent,
    dismissSignal,
    sendDismiss,
  ] = useGameState(
    () => `${wsscheme}://${window.location.host}/${player.room}/ws`,
    player,
    handleKickRedirect,
  );

  // ---- Lobby management actions -------------------------------------
  // These send control messages over the same room websocket. The backend
  // is expected to interpret "leave", "kick:<id>" and "makehost:<id>".
  const sendLobbyControl = useCallback(
    (message: string) => {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== socket.OPEN) {
        console.error(
          `Cannot send lobby control message: ${message} — socket not open`,
        );
        return;
      }
      socket.send(message);
    },
    [socketRef],
  );

  const leaveLobbyAction = useCallback(() => {
    sendLobbyControl("leave");
    window.location.href = "/";
  }, [sendLobbyControl]);

  const kickPlayerAction = useCallback(
    (target: Player) => {
      sendLobbyControl(`kick:${target.id}`);
    },
    [sendLobbyControl],
  );

  const makeHostAction = useCallback(
    (target: Player) => {
      sendLobbyControl(`makehost:${target.id}`);
    },
    [sendLobbyControl],
  );

  const isHost = player.id === players[0]?.id;

  const lobbyActions: PlayerLobbyActions = useMemo(
    () => ({
      onLeave: leaveLobbyAction,
      onKick: kickPlayerAction,
      onMakeHost: makeHostAction,
    }),
    [leaveLobbyAction, kickPlayerAction, makeHostAction],
  );
  const textures = usePresentTextures(presents);
  const models = useModelPool(gltf.scene, presents.length);
  useEffect(() => {
    for (const p of presents) {
      preload(getVerticalImageUrl(p.items[0].gameId), { as: "image" });
    }
  }, [presents]);
  const container = useRef<HTMLDivElement>(null);
  const claimedPresents = useMemo(() => {
    return players
      .map((p) => p.present?.gifterId)
      .filter((e) => {
        return e !== undefined;
      });
  }, [players]);

  const presentElements = useMemo(() => {
    return presents?.map((present, i) => {
      if (!claimedPresents.includes(present.gifterId)) {
        return (
          <WrappedPresent
            key={i}
            isMyTurn={players[turnIndex].id == player.id}
            playerId={player.id}
            present={present}
            onClickAction={() => {
              takePresent(present.gifterId);
            }}
            model={models[i]}
            texture={textures.get(present.gifterId)}
            captureScrollAction={setScrollEventPresents}
          />
        );
      }
    });
  }, [
    presents,
    claimedPresents,
    players,
    turnIndex,
    models,
    textures,
    player,
    takePresent,
  ]);

  const playerElements = useMemo(() => {
    return players?.map((presentPlayer, i) => {
      return (
        <Present
          player={presentPlayer}
          presentReference={presents.find((pres) => {
            return pres.gifterId == presentPlayer.present?.gifterId;
          })}
          localPlayer={player}
          isMyTurn={players[turnIndex].id == player.id}
          selected={i == turnIndex}
          key={i}
          isHost={!isStarted && presentPlayer.id === players[0]?.id}
          isStarted={isStarted}
          lobbyActions={!isStarted ? lobbyActions : undefined}
          onClickAction={() =>
            takePresent((presentPlayer.present as PresentType).gifterId)
          }
        />
      );
    });
  }, [players, presents, isStarted, lobbyActions, isHost]);

  // TODO: add if first hasn't been stolen and game would end, let them put their game
  // back in the pile and steal a new one
  if (
    claimedPresents.length === presents.length &&
    models.length === presents.length &&
    !openingEvent
  ) {
    return (
      <PostGame
        player={player}
        players={players}
        models={models}
        textures={textures}
      />
    );
  }

  if (!isStarted) {
    return (
      <Lobby
        player={player}
        players={players}
        startGameAction={() => startGame(player)}
        lobbyActions={lobbyActions}
        isHost={isHost}
      />
    );
  }

  return (
    <div className="h-screen w-screen" ref={container}>
      <Draggable
        className="overflow-x-scroll overflow-hidden flex flex-row hide-scrollbar p-5 cursor-grab h-2/5"
        scrollEvent={scrollEventPresents}
      >
        {presentElements}
      </Draggable>
      <Draggable
        snap={true}
        className="overflow-x-scroll overflow-hidden flex flex-row hide-scrollbar cursor-grab h-3/5"
      >
        {playerElements}
      </Draggable>
      <WebGLBackground
        outer={{ r: 0.761, g: 0.396, b: 0.443, a: 1 }}
        middle={{ r: 0.361, g: 0.188, b: 0.212, a: 1.0 }}
        inner={{ r: 0.561, g: 0.29, b: 0.325, a: 1.0 }}
      />
      <div className="fixed h-screen w-screen top-0 left-0 pointer-events-none">
        <Canvas
          eventSource={container as RefObject<HTMLDivElement>}
          camera={{ position: [0, 0, -2], zoom: 80 }}
          orthographic={true}
        >
          <View.Port />
        </Canvas>
      </div>
      {openingEvent && (
        <UnwrapOverlay
          event={{
            gifterId: openingEvent.gifterId,
            openerId: openingEvent.openerId,
            at: openingEvent.startAt,
          }}
          present={presents.find((p) => p.gifterId === openingEvent.gifterId)}
          texture={textures.get(openingEvent.gifterId)}
          model={
            models[
              presents.findIndex((p) => p.gifterId === openingEvent.gifterId)
            ]
          }
          isOpener={openingEvent.openerId === player.id}
          dismissSignal={dismissSignal}
          sendDismissAction={sendDismiss}
          onUnwrapAction={() => {
            // When the unwrap animation is implemented, trigger it here.
          }}
          onFinishedAction={() => setOpeningEvent(null)}
        />
      )}
    </div>
  );
}
