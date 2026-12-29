"use client";

import dynamic from "next/dynamic";

const ClientGame = dynamic(() => import("./clientpage"), { ssr: false });

export default ClientGame;