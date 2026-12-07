import { useCallback, useMemo } from "react";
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

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * The board's filters, kept only in the URL beside the open task, so a reload, a link, Back and
 * Forward all restore them. Writes are applied at once (`flushSync`) rather than in a transition:
 * the title field shows the URL's text, and a deferred update would drop keys typed quickly and
 * let a change made right after another build on the older filters.
 */
export function useBoardFilters(): BoardFiltersInUrl {
  const [params, setSearchParams] = useSearchParams();
  const state: unknown = useLocation().state;
  const search = params.toString();
  const filters = useMemo(() => filtersFromSearch(new URLSearchParams(search)), [search]);

  const write = useCallback(
    (next: BoardFilters, replace: boolean) => {
      const current = new URLSearchParams(search);
      const written = filtersToSearch(next, current);
      if (written.toString() === current.toString()) return;
      // Replacing keeps the entry's state, such as an open task's "opened here" mark.
      setSearchParams(
        written,
        replace ? { replace: true, state, flushSync: true } : { flushSync: true },
      );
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
