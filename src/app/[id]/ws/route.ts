"use server";

import "server-only";
import { PlayerAction, SendTakeAction, OpeningAction, DismissAction } from "@/actions/player_actions";
import { Game } from "@/types/room";
import {
  GetPresentStolenThisRound,
  GetRoomPresents,
  MarkPresentStolen,
  ResetRound,
} from "@/db/present";
import { getPlayerWrapper } from "@/actions/fetch_player";
import { GetOrderedRoomPlayers, RemovePlayerFromRoom, SetAsHost, TakeOrStealPresent } from "@/db/players";
import {
  GetRoomTurnIndex,
  IsRoomStarted,
  RandomizePlayerOrder,
  SetRoomTurnIndex,
  StartRoom,
  DeleteRoom,
} from "@/db/room";

type WS = import("ws").WebSocket;

/** One entry per room. Never shares state between rooms. */
const rooms = new Map<string, Game>();

/**
 * Messages for a room are handled one at a time. Without this, two clients
 * sending at the same moment both read the same turn index and both pass the
 * frozen/turn guards before either writes, letting a present be stolen twice.
 */
const queues = new Map<string, Promise<void>>();

/** Live sockets per room, used to drop disconnected clients from broadcasts. */
const clients = new Map<string, Set<WS>>();

/** Reverse index: playerId → WS, so we can close a specific player's socket. */
const socketByPlayerId = new Map<string, WS>();

function gameFor(roomId: string): Game {
  let game = rooms.get(roomId);
  if (!game) rooms.set(roomId, (game = { presents: [], roomId }));
  return game;
}

/** Send to every connected socket in the room. */
function broadcast(roomId: string, action: PlayerAction) {
  const payload = JSON.stringify(action);
  for (const socket of clients.get(roomId) ?? []) {
    if (socket.readyState !== socket.OPEN) continue;
    socket.send(payload);
  }
}

function joinRoom(roomId: string, socket: WS, playerId?: string) {
  let members = clients.get(roomId);
  if (!members) clients.set(roomId, (members = new Set()));
  members.add(socket);
  if (playerId) socketByPlayerId.set(playerId, socket);
}

/**
 * Forget the socket and, when it was the last one in the room, the room's
 * cached state. Without this a disconnecting client keeps being written to and
 * the stale presents list is reused when someone reconnects.
 */
function leaveRoom(roomId: string, socket: WS) {
  const members = clients.get(roomId);
  if (!members) return;
  members.delete(socket);

  // Clean up the reverse index entry if it still points to this socket.
  for (const [pid, ws] of socketByPlayerId) {
    if (ws === socket) {
      socketByPlayerId.delete(pid);
      break;
    }
  }

  if (members.size > 0) return;

  clients.delete(roomId);
  rooms.delete(roomId);
  queues.delete(roomId);
}

/**
 * Append `task` to the room's queue, keeping the chain alive even when a task
 * throws (the catch below swallows it so the queue does not wedge).
 */
function enqueue(roomId: string, task: () => Promise<void>): Promise<void> {
  const previous = queues.get(roomId) ?? Promise.resolve();
  const next = previous.then(task, task);
  queues.set(
    roomId,
    next.catch(() => undefined),
  );
  return next;
}

export async function GET() {
  const headers = new Headers();
  headers.set("Connection", "Upgrade");
  headers.set("Upgrade", "websocket");
  return new Response("Upgrade Required", { status: 426, headers });
}

export async function UPGRADE(client: WS) {
  const sourcePlayer = await getPlayerWrapper();
  if (sourcePlayer == undefined) {
    console.error("Recieved a join request from a player that does not exist");
    return;
  }

  const game = gameFor(sourcePlayer.room);
  joinRoom(game.roomId, client, sourcePlayer.id);

  // on connection
  // tell clients to update players and presents
  game.presents = await GetRoomPresents(sourcePlayer.room);
  broadcast(
    game.roomId,
    new PlayerAction(
      sourcePlayer.id,
      await GetOrderedRoomPlayers(game.roomId),
      await GetRoomTurnIndex(game.roomId),
      game.presents,
      (await IsRoomStarted(game.roomId)) ?? false,
    ),
  );

  // on disconnect
  // drop the socket so broadcasts skip it, and the room's cache goes with it
  // when the last member leaves
  client.on("close", () => leaveRoom(game.roomId, client));

  // on client action
  // 1. parse  2. validate  3. propogate
  client.on("message", (message) =>
    enqueue(game.roomId, async () => {
      try {
        await handleMessage(message, client, game, sourcePlayer.id);
      } catch (error) {
        // A malformed frame or a failed db read must not tear down the
        // connection or reject the ws handler (an unhandled rejection here
        // would take the process down).
        console.error("error handling websocket message", error);
      }
    }),
  );
}

async function handleMessage(
  raw: unknown,
  client: WS,
  game: Game,
  senderId: string,
) {
  const message = typeof raw === "string" ? raw : String(raw);

  // ── Lobby control messages (only valid before the game starts) ──────────

  if (message === "leave") {
    const players = await GetOrderedRoomPlayers(game.roomId);
    const isHost = senderId === players[0]?.id;

    if (isHost) {
      // Host leaving deletes the entire lobby.
      await DeleteRoom(game.roomId);
      broadcast(
        game.roomId,
        new PlayerAction("server", [], 0, [], false),
      );
      return;
    }

    // Non-host leaving: remove them from the room and broadcast updated list.
    await RemovePlayerFromRoom(senderId);
    client.close();
    const updatedPlayers = await GetOrderedRoomPlayers(game.roomId);
    broadcast(
      game.roomId,
      new PlayerAction("server", updatedPlayers, 0, game.presents, false),
    );
    return;
  }

  if (message.startsWith("kick:")) {
    const targetId = message.slice("kick:".length);
    // Only the current host can kick.
    const players = await GetOrderedRoomPlayers(game.roomId);
    if (senderId !== players[0]?.id) {
      console.error("non-host attempted to kick a player");
      return;
    }
    if (targetId === senderId) return; // self-kick not allowed

    await RemovePlayerFromRoom(targetId);
    // Broadcast the updated list BEFORE closing the kicked player's socket,
    // so their message handler can detect the removal.
    const updatedPlayers = await GetOrderedRoomPlayers(game.roomId);
    broadcast(
      game.roomId,
      new PlayerAction("server", updatedPlayers, 0, game.presents, false),
    );
    // Close the kicked socket after the broadcast has been sent.
    const kickedSocket = socketByPlayerId.get(targetId);
    if (kickedSocket) {
      socketByPlayerId.delete(targetId);
      kickedSocket.close();
    }
    return;
  }

  if (message.startsWith("makehost:")) {
    const targetId = message.slice("makehost:".length);
    // Only the current host can transfer host.
    const players = await GetOrderedRoomPlayers(game.roomId);
    if (senderId !== players[0]?.id) {
      console.error("non-host attempted to make a new host");
      return;
    }
    if (targetId === senderId) return; // already the host

    await SetAsHost(targetId);
    const updatedPlayers = await GetOrderedRoomPlayers(game.roomId);
    broadcast(
      game.roomId,
      new PlayerAction("server", updatedPlayers, 0, game.presents, false),
    );
    return;
  }

  // ── In-game actions ──────────────────────────────────────────────────────

  const index = await GetRoomTurnIndex(game.roomId);

  if (message === "dismiss") {
    // Opener clicked to dismiss the overlay — tell every client to close it.
    const payload = JSON.stringify(new DismissAction());
    for (const socket of clients.get(game.roomId) ?? []) {
      if (socket.readyState !== socket.OPEN) continue;
      socket.send(payload);
    }
    return;
  }

  if (message === "start game") {
    if ((await IsRoomStarted(game.roomId)) ?? false) return;
    await StartRoom(game.roomId);
    await RandomizePlayerOrder(game.roomId);
    const players = await GetOrderedRoomPlayers(game.roomId);
    broadcast(
      game.roomId,
      new PlayerAction("server", players, index, game.presents, true),
    );
    return;
  }

  const parsedMessage: SendTakeAction = JSON.parse(
    message,
  ) as SendTakeAction;

  // Nothing can be taken until the room is running; otherwise a client can
  // claim presents before the game exists in the database.
  if (!((await IsRoomStarted(game.roomId)) ?? false)) {
    console.error("client attempted a take before the game started");
    return;
  }

  const turnOrder = await GetOrderedRoomPlayers(game.roomId);
  // The cached turn index can be stale (a client joined, a round ended, or the
  // index was written by another room) and would throw on `turnOrder[index]`.
  const senderIndex = turnOrder.findIndex((player) => player.id === senderId);
  if (senderIndex == -1 || senderIndex != index) {
    console.error("client attempted turn out of order");
    client.send(
      JSON.stringify(
        new PlayerAction(
          "server",
          turnOrder,
          senderIndex,
          game.presents,
          (await IsRoomStarted(game.roomId)) ?? false,
        ),
      ),
    );
    return;
  }
  if (senderId == parsedMessage.gifterId) {
    console.error("client attempted to take their own present");
    return;
  }
  const targetPresentIndex = game.presents.findIndex(
    (present) => present.gifterId === parsedMessage.gifterId,
  );
  if (game.presents[targetPresentIndex] === undefined) {
    console.error("client attempted to take present that doesn't exist");
    return;
  }
  if (
    game.presents[targetPresentIndex].timesTraded >=
    game.presents[targetPresentIndex].maxSteals + 1
  ) {
    console.error("client attempted to take frozen present");
    return;
  }
  const playerIndex = turnOrder.findIndex((player) => player.id == senderId);
  if (turnOrder[playerIndex].present !== undefined) {
    console.error(
      "client attempted to take present while already having one",
    );
    return;
  }
  if (
    await GetPresentStolenThisRound(
      game.presents[targetPresentIndex].gifterId,
    )
  ) {
    console.error(
      "client attempted to take present that was already stolen this round",
    );
    return;
  }

  const previousOwner = turnOrder.findIndex(
    (player) =>
      player.present?.gifterId === game.presents[targetPresentIndex].gifterId,
  );

  await TakeOrStealPresent(
    turnOrder[playerIndex].id,
    game.presents[targetPresentIndex].gifterId,
  );
  game.presents[targetPresentIndex].timesTraded += 1;

  if (previousOwner === -1) {
    let tempIndex = (await GetOrderedRoomPlayers(game.roomId)).findIndex(
      (player) => {
        return player.present === undefined;
      },
    );
    tempIndex = tempIndex === -1 ? 0 : tempIndex;
    await SetRoomTurnIndex(game.roomId, tempIndex);
  } else {
    await SetRoomTurnIndex(game.roomId, previousOwner);
  }

  await ResetRound(game.roomId);
  if (previousOwner !== -1) {
    await MarkPresentStolen(game.presents[targetPresentIndex].gifterId);
  }

  const players = await GetOrderedRoomPlayers(game.roomId);
  const indexNew = await GetRoomTurnIndex(game.roomId);
  const started = (await IsRoomStarted(game.roomId)) ?? false;

  // Broadcast the opening event so all clients start the animation in sync.
  // The delay is a small offset to account for network latency.
  const delay = 50; // ms — clients add this to their local clock
  const startAt = Date.now() + delay;
  const openingMsg = JSON.stringify(
    new OpeningAction(
      startAt,
      game.presents[targetPresentIndex].gifterId,
      senderId,
      delay,
    ),
  );
  for (const socket of clients.get(game.roomId) ?? []) {
    if (socket.readyState !== socket.OPEN) continue;
    socket.send(openingMsg);
  }

  broadcast(
    game.roomId,
    new PlayerAction(senderId, players, indexNew, game.presents, started),
  );
}
