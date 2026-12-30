import { Player } from "../types/player";
import { Present } from "../types/present";

export class PlayerAction {
  playerId: string;
  presents: Present[];
  players: Player[];
  turnIndex: number;
  gameStarted: boolean;
  constructor(
    playerId: string,
    orderedPlayers: Player[],
    turnIndex: number,
    presents: Present[],
    gameStarted: boolean,
  ) {
    this.playerId = playerId;
    this.players = orderedPlayers;
    this.turnIndex = turnIndex;
    this.presents = presents;
    this.gameStarted = gameStarted;
  }
}

export type SendTakeAction = {
  senderId: string;
  gifterId: string;
};

/**
 * Broadcast when a present-opening animation should start on every client.
 * Sent by the server immediately before the corresponding PlayerAction
 * state update, so all clients see the overlay in sync.
 */
export class OpeningAction {
  /** Discriminator so the client can distinguish from PlayerAction. */
  readonly type = "opening";
  /** Client clock (ms) at which every client should trigger the reveal. */
  startAt: number;
  /** The gifterId of the present being opened. */
  gifterId: string;
  /** The player whose turn it is (the one who clicked TAKE). */
  openerId: string;
  /** Delay in ms from now until startAt. Server-controlled for sync. */
  delay: number;

  constructor(
    startAt: number,
    gifterId: string,
    openerId: string,
    delay: number,
  ) {
    this.startAt = startAt;
    this.gifterId = gifterId;
    this.openerId = openerId;
    this.delay = delay;
  }
}
