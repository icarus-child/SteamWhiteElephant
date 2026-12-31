"use client";

import { signup } from "@/actions/auth";
import { GetSteamGameName, ParseGameId } from "@/actions/steam";
import { ChangeEvent, SubmitEvent, JSX, useEffect, useState } from "react";
import Button from "@/app/components/Button";
import { RoomExists } from "@/db/room";
import Input from "@/app/components/Input";
import MiniSketchPad from "./MiniSketchPad";
import WebGLBackground from "@/app/components/WebGLBackground";
import { useFormPersistence } from "@/hooks/useFormPersistence";

function Errors(errors: string[]): JSX.Element[] {
  const rows = [];
  for (let i = 0; i < errors.length; i++) {
    rows.push(
      <p className="block" key={i}>
        {errors[i]}
      </p>,
    );
  }
  return rows;
}

export type Inputs = {
  name: string | null;
  room: string | null;
  games: string[];
  giftName: string | null;
  texture: Blob | null;
};

export default function Form() {
  const { saveField, loadAllFields, clearAllFields } =
    useFormPersistence("signup");
  const [inputs, setInputs] = useState<Inputs>({
    name: null,
    room: null,
    games: [],
    giftName: null,
    texture: null,
  });
  const [pending, setPending] = useState<boolean>(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [gameName, setGameName] = useState<string>("Type above");
  const [submitButton, setSubmitButton] = useState<string>(
    "Create or Join Room",
  );
  let timerId: number | undefined = undefined;

  useEffect(() => {
    loadAllFields(["name", "room", "giftName", "gameId"]).then((fields) => {
      setInputs((prev) => ({
        ...prev,
        name: (fields.name as string) ?? prev.name,
        room: (fields.room as string) ?? prev.room,
        giftName: (fields.giftName as string) ?? prev.giftName,
        games: fields.gameId ? [fields.gameId as string] : prev.games,
      }));
    });
  }, [loadAllFields]);

  const fetchGameName = async (gameIdRaw: string) => {
    const gameId = await ParseGameId(gameIdRaw);
    if (gameId == null) {
      setGameName("Invalid Input");
      return;
    }
    const gameName = await GetSteamGameName(gameId);
    if (gameName == null || gameName == "") {
      setGameName("Game not found");
      return;
    }
    setGameName(gameName);
  };

  const checkRoomAvailability = async (roomId: string) => {
    const exists = await RoomExists(roomId);
    setSubmitButton(exists ? "Join Room" : "Create Room");
  };

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    setPending(true);
    const errs = await signup(inputs);
    if (errs.length === 0) {
      clearAllFields(["name", "room", "giftName", "gameId"]);
    }
    setErrors(errs);
    setPending(false);
  };

  const handleGameIdChange = async (event: ChangeEvent<HTMLInputElement>) => {
    // const inputid = Number(event.target.name);
    const value = event.target.value;
    setInputs((prev) => {
      const games = [...prev.games];
      games[0] = value;
      return { ...prev, games };
    });
    saveField("gameId", value);
    clearTimeout(timerId);
    timerId = setTimeout(() => {
      if (event.target.value == "") {
        setGameName("Game not found");
      }
      fetchGameName(event.target.value);
    }, 500) as unknown as number;
  };

  const handleRoomIdChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const lowerValue = event.target.value.toLowerCase();
    setInputs((prev) => ({ ...prev, room: lowerValue || null }));
    saveField("room", lowerValue);
    checkRoomAvailability(lowerValue);
  };

  const handleGiftNameChange = async (event: ChangeEvent<HTMLInputElement>) => {
    handleChange(event);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const name = event.target.name;
    const value = event.target.value;
    setInputs((prev) => ({ ...prev, [name]: value }));
    saveField(name, value);
  };

  return (
    <form
      id="signup"
      className="px-20 w-full max-w-[80em]"
      onSubmit={handleSubmit}
    >
      <div className="flex lg:flex-row lg:gap-5 gap-10 lg:place-items-start place-items-center flex-col">
        <div className="w-[30em] flex flex-col place-items-center">
          <h2 className="font-inknut font-semibold text-3xl text-white pb-1">
            New Gifter
          </h2>
          <p className="text-white font-inter pb-6">
            Enter your player name and room ID
          </p>
          <Input
            id="inline-name"
            name="name"
            placeholder="Player Name"
            value={inputs.name ?? ""}
            onChange={handleChange}
            type="text"
            className="mb-4"
          />
          <Input
            id="inline-room"
            name="room"
            placeholder="Room ID"
            value={inputs.room ?? ""}
            onChange={handleRoomIdChange}
            maxLength={25}
            type="text"
            className="mb-4"
          />
          <Button className="mb-6" disabled={pending}>
            {submitButton}
          </Button>
          <div className={`${pending ? "" : "hidden"}`}>
            <div className="font-bold">Loading...</div>
          </div>
          <div className={`${pending ? "hidden" : ""}`}>
            <div
              id="error"
              className="text-white italic font-medium text-center"
            >
              {Errors(errors)}
            </div>
          </div>
        </div>
        <div className="grow hidden lg:block" />
        <div className="w-[30em] flex flex-col place-items-center">
          <h2 className="font-inknut font-semibold text-3xl text-white pb-1">
            Steam Gift
          </h2>
          <p className="text-white font-inter pb-6">
            Copy the Steam Game URL or ID into the field below
          </p>
          <Input
            id="game"
            name="game"
            type="text"
            placeholder="https://store.steam..."
            value={inputs.games[0] ?? ""}
            onChange={handleGameIdChange}
            form="text"
            className="mb-4"
          />
          <span
            id="game-name"
            className="text-white font-inter place-self-start"
          >
            {gameName}
          </span>
        </div>
      </div>
      <div className="flex flex-col mt-10 pb-10 gap-2">
        <h2 className="font-inknut font-semibold text-3xl text-white">
          Wrapping Paper
        </h2>
        <p className="text-white font-inter">
          Everything below can be seen while your present is wrapped. <br />
          Give others a hint for your game, or completely mislead them ;)
        </p>
      </div>
      <div className="flex flex-row w-full h-[30em] mb-[10em]">
        <MiniSketchPad
          onTextureChange={(b: Blob) => {
            setInputs((prev) => ({ ...prev, texture: b }));
          }}
          onGiftNameChange={handleGiftNameChange}
          initialGiftName={inputs.giftName ?? undefined}
        />
      </div>
      <WebGLBackground
        outer={{ r: 0.761, g: 0.396, b: 0.443, a: 1.0 }}
        middle={{ r: 0.361, g: 0.188, b: 0.212, a: 1.0 }}
        inner={{ r: 0.561, g: 0.29, b: 0.325, a: 1.0 }}
      />
    </form>
  );
}
