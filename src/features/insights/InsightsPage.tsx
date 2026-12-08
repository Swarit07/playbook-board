import { useIsMutating } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { OfflineBanner } from "../../components/OfflineBanner";
import { todayLocal } from "../../lib/dates";
import { supabase } from "../../lib/supabase";
import { BoardLoadErrorCard } from "../board/BoardLoadErrorCard";
import { BOARD_NAME } from "../../app/boardName";
import { useBoardPeople } from "../board/boardPeople";
import { BoardSkeleton } from "../board/components/BoardSkeleton";
import { taskMutationKey } from "../board/data/mutationSupport";
import { useDemoTaskIds } from "../board/demoTasks";
import { usePendingDeletes } from "../board/data/pendingDeletes";
import { useTasks } from "../board/data/useTasks";
import { useOnline } from "../board/useOnline";
import { InsightsGrid } from "./components/InsightsGrid";
import type { SessionInfo } from "./components/widgets";

/** Used only with no storage: with no guest id yet, the order lives in memory and is saved nowhere. */
const NO_GUEST_KEY = "playbook:insights-order";

/** What the page keeps of the browser's session: whether there is one, and when it began. */
type SessionFacts = { active: boolean; startedAt: string | null };

/**
 * Reads the session from the browser's own storage, and keeps only its start time. The user id
 * and tokens are never copied into state, props or the page. `null` until the read finishes.
 */
function useSessionFacts(): SessionFacts | null {
  const [facts, setFacts] = useState<SessionFacts | null>(null);
  useEffect(() => {
    let current = true;
    const settle = (next: SessionFacts) => {
      if (current) setFacts(next);
    };
    if (!supabase.ok) {
      settle({ active: false, startedAt: null });
      return;
    }
    supabase.client.auth.getSession().then(
      ({ data }) => {
        const created = data.session?.user.created_at;
        settle({ active: data.session !== null, startedAt: created ?? null });
      },
      // The page is behind the session gate, so a failed read still means a session exists.
      () => {
        settle({ active: true, startedAt: null });
      },
    );
    return () => {
      current = false;
    };
  }, []);
  return facts;
}

export function InsightsPage() {
  const { tasks, isPending, error, reload } = useTasks();
  const { labels, taskLabels } = useBoardPeople();
  const online = useOnline();
  const navigate = useNavigate();
  const facts = useSessionFacts();

  // Same test as the leave-the-page warning: a task write in flight, or a delete waiting on Undo.
  const writes = useIsMutating({ mutationKey: taskMutationKey });
  const deletes = usePendingDeletes().size;
  const hasUnsavedChanges = writes + deletes > 0;

  // A failed refresh of a board that is already loaded keeps it, as on the board.
  const loadFailed = error !== null && !isPending && tasks.length === 0;
  // Every row the server gave carries the guest's id; an optimistic row has none yet.
  const guestId = tasks.find((task) => task.user_id !== "")?.user_id ?? null;
  // With no task yet there is no guest id: the order cannot be saved or read until one exists.
  const demoIds = useDemoTaskIds(guestId);
  const showDemo = demoIds.some((id) => tasks.some((task) => task.id === id));
  const storageKey = guestId ? `playbook:insights-order:${guestId}` : null;

  const session = useMemo<SessionInfo>(
    () => ({
      active: facts?.active ?? false,
      startedAt: facts?.startedAt ?? null,
      isOnline: online,
      hasUnsavedChanges,
    }),
    [facts, online, hasUnsavedChanges],
  );

  const onOpenTask = useCallback(
    (id: string) => {
      void navigate({ pathname: "/", search: `?task=${encodeURIComponent(id)}` });
    },
    [navigate],
  );

  const ready = !isPending && !loadFailed && facts !== null;
  const today = todayLocal();

  return (
    <>
      <title>Insights · Playbook</title>
      <div className="flex flex-col gap-1.5">
        <p className="m-0 text-control text-fg-2">
          {showDemo ? `${BOARD_NAME} · demo data` : BOARD_NAME}
        </p>
        <h1 className="m-0 text-page-title font-(--weight-semibold)">Insights</h1>
      </div>
      {online ? null : <OfflineBanner />}
      <section
        aria-label="Insights"
        aria-busy={!ready && !loadFailed}
        className="flex flex-col gap-3.5"
      >
        {loadFailed ? (
          <BoardLoadErrorCard message={error.message} onReload={reload} />
        ) : ready ? (
          <InsightsGrid
            tasks={tasks}
            today={today}
            labels={labels}
            taskLabels={taskLabels}
            session={session}
            storageKey={storageKey ?? NO_GUEST_KEY}
            storage={storageKey ? undefined : null}
            onOpenTask={onOpenTask}
          />
        ) : (
          <div className="surface-pane flex flex-col gap-3.5 rounded-pane p-(--pane-padding-lg)">
            <BoardSkeleton />
          </div>
        )}
      </section>
    </>
  );
}
