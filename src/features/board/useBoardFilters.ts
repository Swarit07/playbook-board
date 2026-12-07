import { useCallback, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import {
  filtersFromSearch,
  filtersToSearch,
  NO_FILTERS,
  type BoardFilters,
} from "../../lib/filters";

export interface BoardFiltersInUrl {
  filters: BoardFilters;
  /**
   * Writes the whole filter set. A change to the title text alone replaces the history entry, so
   * typing is not one entry per keystroke; any other change pushes one, so Back undoes it.
   */
  update: (next: BoardFilters) => void;
  /** Removes every filter in one new history entry. */
  clear: () => void;
}

interface Local {
  filters: BoardFilters;
  /** The queries this hook wrote that the URL may still pass through before it catches up. */
  written: readonly string[];
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * The board's filters, kept in the URL beside the open task, so a reload or a link restores them.
 * The router applies URL changes a moment later, so the filters are also held here: typing shows
 * every key at once, and a quick change right after another builds on it. The URL's own value
 * wins whenever it changes from outside, such as Back or a link.
 */
export function useBoardFilters(): BoardFiltersInUrl {
  const [params, setSearchParams] = useSearchParams();
  const state: unknown = useLocation().state;
  const search = params.toString();
  const fromUrl = useMemo(() => filtersFromSearch(new URLSearchParams(search)), [search]);
  const [local, setLocal] = useState<Local>({ filters: fromUrl, written: [] });
  const [seen, setSeen] = useState(search);

  if (search !== seen) {
    setSeen(search);
    if (search === local.written.at(-1)) setLocal({ filters: local.filters, written: [] });
    else if (!local.written.includes(search)) setLocal({ filters: fromUrl, written: [] });
  }
  const { filters } = local;

  const write = useCallback(
    (next: BoardFilters, replace: boolean) => {
      const current = new URLSearchParams(search);
      const written = filtersToSearch(next, current).toString();
      setLocal((before) => ({ filters: next, written: [...before.written, written].slice(-50) }));
      if (written === current.toString()) return;
      // Replacing keeps the entry's state, such as an open task's "opened here" mark.
      setSearchParams(written, replace ? { replace: true, state } : undefined);
    },
    [search, setSearchParams, state],
  );

  const update = useCallback(
    (next: BoardFilters) => {
      const textOnly =
        next.quick === filters.quick &&
        sameIds(next.assigneeIds, filters.assigneeIds) &&
        sameIds(next.labelIds, filters.labelIds) &&
        sameIds(next.taskIds ?? [], filters.taskIds ?? []);
      write(next, textOnly);
    },
    [filters, write],
  );

  const clear = useCallback(() => {
    write(NO_FILTERS, false);
  }, [write]);

  return { filters, update, clear };
}
