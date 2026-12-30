"use client";

import { MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { useWebSocket } from "@/websocket";
import { Player } from "@/types/player";
import { Present } from "@/types/present";
import { PlayerAction, SendTakeAction } from "@/actions/player_actions";

export function useGameState(
  url: () => string,
  this_player: Player,
  onKicked?: () => void,
): readonly [
  players: Player[],
  presents: Present[],
  turnIndex: number,
  takePresent: (presentGifterId: string) => void,
  isStarted: boolean,
  startGame: (_: Player) => void,
  socketRef: MutableRefObject<WebSocket | null>,
] {
  const socketRef = useWebSocket(url);
  const [players, setPlayers] = useState<Player[]>([]);
  const [presents, setPresents] = useState<Present[]>([]);
  const [turnIndex, setTurnIndex] = useState<number>(0);
  const [isStarted, setIsStarted] = useState<boolean>(false);
  const kickedRef = useRef(false);
  // Keep a stable ref to the callback so the effect doesn't re-run on every render.
  const onKickedRef = useRef(onKicked);
  onKickedRef.current = onKicked;

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return;

    const onMessage = async (event: MessageEvent) => {
      const payload =
        typeof event.data === "string" ? event.data : await event.data.text();
      const action = JSON.parse(payload) as PlayerAction;
      setPlayers(action.players);
      setIsStarted(action.gameStarted);
      setTurnIndex(action.turnIndex);
      setPresents(action.presents);

      // If the server kicked us, we won't appear in the player list.
      if (!action.gameStarted) {
        const stillInRoom = action.players.some((p) => p.id === this_player.id);
        if (!stillInRoom && !kickedRef.current) {
          kickedRef.current = true;
          onKickedRef.current?.();
        }
      }
    };

    const onError = () => {
      console.error("An error occured while connecting to the server");
    };

    const onClose = (event: CloseEvent) => {
      if (!event.wasClean) {
        console.error("The connection to the server was closed unexpectedly");
      }
      // If the server closed our socket, we were likely kicked.
      if (kickedRef.current) {
        onKickedRef.current?.();
      }
    };

    socket.addEventListener("message", onMessage);
    socket.addEventListener("error", onError);
    socket.addEventListener("close", onClose);

    return () => {
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("error", onError);
      socket.removeEventListener("close", onClose);
    };
  }, [socketRef, this_player.id]);

  const takePresent = useCallback(
    (presentGifterId: string) => {
      const s = socketRef.current;
      if (!s || s.readyState !== s.OPEN) return;
      s.send(
        JSON.stringify(
          ((): SendTakeAction => {
            return {
              senderId: this_player.id,
              gifterId: presentGifterId,
            };
          })(),
        ),
      );
    },
    [socketRef],
  );

  const startGame = useCallback(
    (_: Player) => {
      const s = socketRef.current;
      if (!s || s.readyState !== s.OPEN) return;
      s.send("start game");
    },
    [socketRef],
  );

  return [
    players,
    presents,
    turnIndex,
    takePresent,
    isStarted,
    startGame,
    socketRef,
  ] as const;
}
