import { describe, it, expect } from "vitest";
import { PlayerAction, SendTakeAction, DismissAction, OpeningAction } from "@/actions/player_actions";
import { Player } from "@/types/player";
import { Present } from "@/types/present";

describe("PlayerAction", () => {
  const makePlayer = (id: string, name: string): Player => ({
    id,
    name,
    present: undefined,
  });

  const makePresent = (gifterId: string): Present => ({
    gifterId,
    items: [],
    timesTraded: 0,
    maxSteals: 4,
    giftName: "gift",
  });

  it("assigns all constructor arguments to the corresponding fields", () => {
    const players = [makePlayer("p1", "Alice"), makePlayer("p2", "Bob")];
    const presents = [makePresent("p1")];

    const action = new PlayerAction("p1", players, 1, presents, true);

    expect(action.playerId).toBe("p1");
    expect(action.players).toEqual(players);
    expect(action.turnIndex).toBe(1);
    expect(action.presents).toEqual(presents);
    expect(action.gameStarted).toBe(true);
  });

  it("preserves the ordering of players", () => {
    const players = [makePlayer("p3", "Carol"), makePlayer("p1", "Alice")];

    const action = new PlayerAction("p1", players, 0, [], false);

    expect(action.players.map((p) => p.id)).toEqual(["p3", "p1"]);
  });

  it("does not copy the arrays (shares references)", () => {
    const players = [makePlayer("p1", "Alice")];

    const action = new PlayerAction("p1", players, 0, [], false);
    players.push(makePlayer("p2", "Bob"));

    expect(action.players).toHaveLength(2);
  });
});

describe("SendTakeAction", () => {
  it("can be used as a plain object with senderId and gifterId", () => {
    const action: SendTakeAction = { senderId: "p1", gifterId: "p2" };

    expect(action.senderId).toBe("p1");
    expect(action.gifterId).toBe("p2");
  });
});

describe("DismissAction", () => {
  it("has type 'dismiss'", () => {
    const action = new DismissAction();
    expect(action.type).toBe("dismiss");
  });
});

describe("OpeningAction", () => {
  it("assigns all constructor arguments to the corresponding fields", () => {
    const action = new OpeningAction(1000, "p1", "p2", 500);

    expect(action.type).toBe("opening");
    expect(action.startAt).toBe(1000);
    expect(action.gifterId).toBe("p1");
    expect(action.openerId).toBe("p2");
    expect(action.delay).toBe(500);
  });
});