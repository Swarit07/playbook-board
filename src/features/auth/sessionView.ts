import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

/**
 * What the session gate shows once a guest session exists. "live" is the app. "ending" covers the
 * moment this tab signs out, with the board gone so nothing can write. "left" is a tab whose
 * session ended or changed elsewhere: "ended" when another tab ended it on purpose, "switched"
 * when storage now holds a different guest. `lost` says writes of this tab were dropped.
 */
export type SessionView =
  | { kind: "live" }
  | { kind: "ending" }
  | { kind: "left"; reason: "ended" | "switched"; lost: boolean };

interface Store {
  view: SessionView;
  /** The control that started an end which failed takes focus back when it returns. */
  returnFocus: boolean;
  listeners: Set<() => void>;
}

const LIVE: SessionView = { kind: "live" };
const stores = new WeakMap<QueryClient, Store>();

function storeOf(client: QueryClient): Store {
  let store = stores.get(client);
  if (!store) {
    store = { view: LIVE, returnFocus: false, listeners: new Set() };
    stores.set(client, store);
  }
  return store;
}

/** The session view of one query client, which lives as long as the page. */
export function sessionView(client: QueryClient) {
  const store = storeOf(client);
  return {
    get: () => store.view,
    set(view: SessionView) {
      store.view = view.kind === "live" ? LIVE : view;
      for (const listener of store.listeners) listener();
    },
    /** Back to the app after an end that failed; its control takes focus once it is back. */
    returnToApp() {
      store.returnFocus = true;
      this.set(LIVE);
    },
    takeReturnFocus(): boolean {
      const take = store.returnFocus;
      store.returnFocus = false;
      return take;
    },
  };
}

export function useSessionView(): SessionView {
  const store = storeOf(useQueryClient());
  return useSyncExternalStore(
    (listener) => {
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    () => store.view,
  );
}
