"use client";

import { MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { useWebSocket } from "@/websocket";
import { Player } from "@/types/player";
import { Present } from "@/types/present";
import { PlayerAction, SendTakeAction, OpeningAction, DismissAction } from "@/actions/player_actions";

export type OpeningEvent = {
  gifterId: string;
  openerId: string;
  /** When the reveal should fire (client clock ms). */
  startAt: number;
};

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
  openingEvent: OpeningEvent | null,
  setOpeningEvent: React.Dispatch<React.SetStateAction<OpeningEvent | null>>,
  dismissSignal: number,
  sendDismiss: () => void,
] {
  const socketRef = useWebSocket(url);
  const [players, setPlayers] = useState<Player[]>([]);
  const [presents, setPresents] = useState<Present[]>([]);
  const [turnIndex, setTurnIndex] = useState<number>(0);
  const [isStarted, setIsStarted] = useState<boolean>(false);
  const [openingEvent, setOpeningEvent] = useState<OpeningEvent | null>(null);
  const kickedRef = useRef(false);
  // While an unwrap overlay is showing, PlayerAction state updates are held
  // here so the background (presents/turn) doesn't visibly change until the
  // overlay finishes. This keeps the present looking wrapped in the grid and
  // holds the player's turn until after the unwrapping.
  const openingActiveRef = useRef(false);
  const pendingActionRef = useRef<PlayerAction | null>(null);
  // Incremented each time the server broadcasts a DismissAction (i.e. the
  // opener clicked). All clients observe this and close the overlay.
  const [dismissSignal, setDismissSignal] = useState<number>(0);

  const applyPlayerAction = useCallback((action: PlayerAction) => {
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
  }, [this_player.id]);

  // When the overlay clears, release any buffered state update.
  useEffect(() => {
    if (openingEvent !== null) return;
    openingActiveRef.current = false;
    const pending = pendingActionRef.current;
    if (pending === null) return;
    pendingActionRef.current = null;
    applyPlayerAction(pending);
  }, [openingEvent, applyPlayerAction]);
  // Keep a stable ref to the callback so the effect doesn't re-run on every render.
  const onKickedRef = useRef(onKicked);
  onKickedRef.current = onKicked;

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return;

    const onMessage = async (event: MessageEvent) => {
      const payload =
        typeof event.data === "string" ? event.data : await event.data.text();

      // Peek at the type field to distinguish message kinds.
      let parsed: any;
      try {
        parsed = JSON.parse(payload);
      } catch {
        return;
      }

      if (parsed?.type === "opening") {
        // OpeningAction: an unwrap animation is starting.
        const opening = parsed as OpeningAction;
        openingActiveRef.current = true;
        setOpeningEvent({
          gifterId: opening.gifterId,
          openerId: opening.openerId,
          startAt: opening.startAt,
        });
        return;
      }

      if (parsed?.type === "dismiss") {
        // DismissAction: the opener clicked, close the overlay everywhere.
        setDismissSignal((n) => n + 1);
        return;
      }

      // Otherwise it's a normal PlayerAction state update.
      const action = parsed as PlayerAction;

      // If the unwrap overlay is showing, buffer this update and apply it
      // when the overlay finishes, so the background state (claimed
      // presents, turn index) doesn't change out from under the animation.
      if (openingActiveRef.current) {
        pendingActionRef.current = action;
        return;
      }

      applyPlayerAction(action);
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

  /** Send a "dismiss" message to the server so every client closes the overlay. */
  const sendDismiss = useCallback(() => {
    const s = socketRef.current;
    if (!s || s.readyState !== s.OPEN) return;
    s.send("dismiss");
  }, [socketRef]);

  return [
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
  ] as const;
}
