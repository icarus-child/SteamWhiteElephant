"use client";

import { MutableRefObject, useCallback, useEffect, useState } from "react";
import { useWebSocket } from "@/websocket";
import { Player } from "@/types/player";
import { Present } from "@/types/present";
import { PlayerAction, SendTakeAction } from "@/actions/player_actions";

export function useGameState(
  url: () => string,
  this_player: Player,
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

  useEffect(() => {
    const controller = new AbortController();

    socketRef.current?.addEventListener("message", async (event) => {
      const payload =
        typeof event.data === "string" ? event.data : await event.data.text();
      const action = JSON.parse(payload) as PlayerAction;
      setPlayers(action.players);
      setIsStarted(action.gameStarted);
      setTurnIndex(action.turnIndex);
      setPresents(action.presents);
    });

    socketRef.current?.addEventListener(
      "error",
      () => {
        console.error("An error occured while connecting to the server");
      },
      controller,
    );

    socketRef.current?.addEventListener("close", (event) => {
      if (event.wasClean) return;
      console.error("The connection to the server was closed unexpectedly");
    });

    return () => controller.abort();
  }, [socketRef.current]);

  const takePresent = useCallback(
    (presentGifterId: string) => {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== socket.OPEN) return;
      socket.send(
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
      const socket = socketRef.current;
      if (!socket || socket.readyState !== socket.OPEN) return;
      socket.send("start game");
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
