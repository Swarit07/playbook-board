import { createContext } from "react";

/**
 * Where a page puts its own actions in the top bar: undefined outside the app's chrome, null
 * until the top bar has mounted.
 */
export const TopBarSlotContext = createContext<HTMLElement | null | undefined>(undefined);
