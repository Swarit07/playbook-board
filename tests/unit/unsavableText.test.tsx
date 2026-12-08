import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts, useToasts } from "../../src/components/toast/toastStore";
import { createQueryClient } from "../../src/lib/queryClient";
import { createFakeServer } from "./helpers/fakeServer";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

const { UNSAVABLE_TEXT } = await import("../../src/lib/storable");
const { taskPatchSchema } = await import("../../src/features/board/data/schemas");
const { memberNameSchema, labelNameSchema } = await import("../../src/features/team/data/schemas");
const { useTasks } = await import("../../src/features/board/data/useTasks");
const { useUpdateTask } = await import("../../src/features/board/data/useUpdateTask");
const { useMembers, useMemberWrites } = await import("../../src/features/team/data/useMembers");
const { useLabels, useLabelWrites } = await import("../../src/features/labels/data/useLabels");
const { useTitleDraft } = await import("../../src/features/task/components/useTitleDraft");

const TASK = "00000000-0000-4000-8000-0000000000f1";
const MEMBER = "00000000-0000-4000-8000-0000000000f2";
const LABEL = "00000000-0000-4000-8000-0000000000f3";

/** Text the database cannot store: U+0000, and a high and a low surrogate with no partner. */
const NUL = "Plan\u0000B";
const HIGH = "Plan \uD83D";
const LOW = "\uDE00 Plan";
const UNSAVABLE = [NUL, HIGH, LOW];
/** A paired surrogate is one character, and saves. */
const EMOJI = "Plan \u{1F600}";

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = createQueryClient();
  server.db.tasks.push({
    id: TASK,
    title: "Plan",
    description: "Notes",
    status: "todo",
    priority: "normal",
    position: "1000",
  });
  server.db.team_members.push({ id: MEMBER, name: "Ada", color: "blue" });
  server.db.labels.push({ id: LABEL, name: "Bug", color: "red" });
});

afterEach(() => {
  client.clear();
  server.reset();
  dismissAllToasts();
});

describe("the schemas", () => {
  it.each(UNSAVABLE)("refuse %j in a task title, a description and a name", (text) => {
    for (const result of [
      taskPatchSchema.safeParse({ title: text }),
      taskPatchSchema.safeParse({ description: text }),
      memberNameSchema.safeParse(text),
      labelNameSchema.safeParse(text),
    ]) {
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((issue) => issue.message)).toContain(UNSAVABLE_TEXT);
    }
  });

  it("accept a character made of a surrogate pair", () => {
    expect(taskPatchSchema.safeParse({ title: EMOJI, description: EMOJI }).success).toBe(true);
    expect(memberNameSchema.safeParse(EMOJI).success).toBe(true);
    expect(labelNameSchema.safeParse(EMOJI).success).toBe(true);
  });
});

describe("a task edit with unsavable text", () => {
  it.each([
    ["title", NUL],
    ["title", HIGH],
    ["description", LOW],
  ] as const)("is not sent, shows no toast and says why: %s %j", async (field, text) => {
    const view = renderHook(
      () => ({ tasks: useTasks(), update: useUpdateTask(), toasts: useToasts() }),
      { wrapper },
    );
    await waitFor(() => {
      expect(view.result.current.tasks.tasks).toHaveLength(1);
    });

    let result: unknown;
    act(() => {
      result = view.result.current.update({ id: TASK, patch: { [field]: text } });
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(result).toBe("unsavable");
    expect(server.writes()).toEqual([]);
    expect(view.result.current.toasts).toEqual([]);
    expect(view.result.current.tasks.tasks[0]?.[field]).toBe(field === "title" ? "Plan" : "Notes");
  });
});

describe("the title draft", () => {
  it("keeps unsavable text, unsent, and says why", () => {
    const onCommit = vi.fn();
    const draft = renderHook(() => useTitleDraft("Plan", onCommit));

    act(() => {
      draft.result.current.change(NUL);
    });
    act(() => {
      draft.result.current.commit();
    });

    expect(onCommit).not.toHaveBeenCalled();
    expect(draft.result.current.draft).toBe(NUL);
    expect(draft.result.current.message).toBe(UNSAVABLE_TEXT);
    expect(draft.result.current.dirty).toBe(true);
  });
});

describe("member and label names with unsavable text", () => {
  it("are neither added nor renamed, and nothing is sent", async () => {
    const view = renderHook(
      () => ({
        members: useMembers(),
        labels: useLabels(),
        memberWrites: useMemberWrites(),
        labelWrites: useLabelWrites(),
        toasts: useToasts(),
      }),
      { wrapper },
    );
    await waitFor(() => {
      expect(view.result.current.members.members).toHaveLength(1);
      expect(view.result.current.labels.labels).toHaveLength(1);
    });

    act(() => {
      expect(view.result.current.memberWrites.add({ name: NUL, color: "blue" })).toBe(null);
      expect(view.result.current.labelWrites.add({ name: HIGH, color: "red" })).toBe(null);
      expect(view.result.current.memberWrites.rename(MEMBER, LOW)).toBe(false);
      expect(view.result.current.labelWrites.rename(LABEL, NUL)).toBe(false);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(server.writes()).toEqual([]);
    expect(view.result.current.toasts).toEqual([]);
  });
});
