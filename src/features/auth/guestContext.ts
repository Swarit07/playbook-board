import { createContext } from "react";
import type { EndAuth } from "./endSession";

/** The live guest, for controls inside the gate. Null while the session starts. */
export const GuestSessionContext = createContext<{ auth: EndAuth; userId: string } | null>(null);
