"use client";

import { useState } from "react";
import { Player, RoomPlayer } from "@/types/player";
import WebGLBackground from "../components/WebGLBackground";
import { PlayerLobbyActions } from "@/app/components/Present";

type PlayerObjectProps = {
  player: Player;
  isMe: boolean;
  isHost: boolean;
};

const PlayerObject = ({ player, isMe, isHost }: PlayerObjectProps) => {
  return (
    <p
      className={`font-inter text-xl font-bold ${isMe ? "text-red-300" : "text-white"}`}
    >
      {player.name}{" "}
      {isHost ? <span className="text-yellow-300">(host)</span> : null}
    </p>
  );
};

export type LobbySettings = {
  firstPlayerCanSwapAtEnd: boolean;
};

type LobbyProps = {
  player: RoomPlayer;
  players: Player[];
  startGameAction: () => void;
  lobbyActions?: PlayerLobbyActions;
  isHost?: boolean;
};

export default function Lobby({
  player,
  players,
  startGameAction,
  lobbyActions,
  isHost = false,
}: LobbyProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<LobbySettings>({
    firstPlayerCanSwapAtEnd: false,
  });

  return (
    <div className="bg-[#4B744C] w-screen h-screen flex flex-col place-items-center gap-10 py-10">
      <h1 className="text-6xl font-inknut text-white my-8">
        Waiting for Start...
      </h1>
      <p className="text-[#efefef]">
        {players.length} {players.length === 1 ? "player" : "players"} in lobby
      </p>
      <div className="flex flex-row flex-wrap gap-4 justify-center">
        {isHost ? (
          <button
            className="text-white bg-black text-lg w-fit px-4 py-2 rounded-full font-inter font-bold hover:bg-white hover:text-black active:bg-[#cfcfcf]"
            onClick={() => {
              startGameAction();
            }}
          >
            START GAME
          </button>
        ) : null}
        {isHost ? (
          <button
            className="text-white bg-black text-lg w-fit px-4 py-2 rounded-full font-inter font-bold hover:bg-white hover:text-black active:bg-[#cfcfcf]"
            onClick={() => setSettingsOpen((v) => !v)}
          >
            SETTINGS
          </button>
        ) : null}
        {lobbyActions ? (
          <button
            className="text-[#FF7B8D] bg-black text-lg w-fit px-4 py-2 rounded-full font-inter font-bold hover:bg-[#FF7B8D] hover:text-black active:bg-[#cfcfcf]"
            onClick={() => lobbyActions.onLeave()}
          >
            LEAVE LOBBY
          </button>
        ) : null}
      </div>
      {isHost && settingsOpen ? (
        <LobbySettingsPanel settings={settings} onChange={setSettings} />
      ) : null}
      <div className="flex flex-row flex-wrap gap-10 px-20 w-full max-w-6xl">
        {players.map((p, i) => (
          <div key={i} className="flex flex-col place-items-center">
            <PlayerObject
              player={p}
              isMe={p.id === player.id}
              isHost={p.id === players[0].id}
            />
            {lobbyActions ? (
              <div className="mt-2 flex flex-row flex-wrap gap-2 justify-center">
                {/* Host-only tools */}
                {isHost && p.id !== player.id ? (
                  <>
                    <button
                      className="lobby-tool-btn text-[#cfcfcf] hover:bg-[#cfcfcf] hover:text-black"
                      onClick={() => lobbyActions.onKick(p)}
                    >
                      KICK
                    </button>
                    <button
                      className="lobby-tool-btn text-yellow-300 hover:bg-yellow-300 hover:text-black"
                      onClick={() => lobbyActions.onMakeHost(p)}
                    >
                      MAKE HOST
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <WebGLBackground
        outer={{ r: 0.761, g: 0.396, b: 0.443, a: 1.0 }}
        middle={{ r: 0.361, g: 0.188, b: 0.212, a: 1.0 }}
        inner={{ r: 0.561, g: 0.29, b: 0.325, a: 1.0 }}
      />
    </div>
  );
}

type LobbySettingsPanelProps = {
  settings: LobbySettings;
  onChange: (next: LobbySettings) => void;
};

function LobbySettingsPanel({ settings, onChange }: LobbySettingsPanelProps) {
  return (
    <div className="bg-black/40 rounded-2xl px-6 py-4 flex flex-col gap-3 text-white font-inter w-full max-w-md">
      <h2 className="text-2xl font-inter font-bold">Lobby Settings</h2>
      <label className="flex flex-row items-center gap-3">
        <input
          type="checkbox"
          checked={settings.firstPlayerCanSwapAtEnd}
          disabled
          onChange={(e) =>
            onChange({ ...settings, firstPlayerCanSwapAtEnd: e.target.checked })
          }
          className="h-5 w-5 accent-[#FF7B8D]"
        />
        <span>First player can swap gift at the end of the game (todo)</span>
      </label>
    </div>
  );
}
