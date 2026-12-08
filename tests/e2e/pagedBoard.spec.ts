import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });

const TITLES = [
  "Draft the brief",
  "Book the venue",
  "Order badges",
  "Plan the agenda",
  "Send invites",
];
const MEMBERS = ["Ada Lee", "Bo Chen", "Cy Diaz"];
const LABELS = ["Bug", "Docs", "Ops"];

test("a board read in several pages shows every task, with its people and labels", async ({
  page,
  tasks,
}) => {
  // Two rows per request, so every list here takes more than one page.
  tasks.maxRows = 2;
  tasks.seed(TITLES.map((title, i) => ({ title, status: "todo", position: (i + 1) * 1000 })));
  const members = tasks.seedMembers(MEMBERS);
  const labels = tasks.seedLabels(LABELS);
  // Task i gets i % 3 + 1 of each, so a page can end partway through one task's rows. Each
  // task's links are stored in falling key order, and the fake returns ties in stored order, so
  // only a read ordered by its whole key (task, then member or label) reads each link once.
  const people = (i: number) => [0, 1, 2].slice(0, (i % 3) + 1);
  const falling = (i: number, ids: string[]) =>
    people(i)
      .map((n) => ids[n] ?? "")
      .sort()
      .reverse();
  for (const [i, row] of tasks.rows.entries()) {
    for (const ref of falling(i, members)) {
      tasks.assignees.push({ task_id: row.id, ref_id: ref, user_id: "any" });
    }
    for (const ref of falling(i, labels)) {
      tasks.taskLabels.push({ task_id: row.id, ref_id: ref, user_id: "any" });
    }
  }
  const reads: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname.startsWith("/rest/v1/")) {
      reads.push(url.pathname.replace("/rest/v1/", ""));
    }
  });

  await page.goto("/");

  for (const [i, title] of TITLES.entries()) {
    const shown = card(page, title);
    await expect(shown).toBeVisible();
    for (const n of people(i)) {
      await expect(shown.getByRole("img", { name: MEMBERS[n] })).toBeVisible();
    }
    await expect(shown.getByRole("list", { name: "Labels" })).toHaveText(
      new RegExp(
        people(i)
          .map((n) => LABELS[n])
          .join(".*"),
      ),
    );
  }
  const pagesOf = (table: string) => reads.filter((read) => read === table).length;
  expect(pagesOf("tasks")).toBeGreaterThanOrEqual(3);
  expect(pagesOf("team_members")).toBeGreaterThanOrEqual(2);
  expect(pagesOf("labels")).toBeGreaterThanOrEqual(2);
  expect(pagesOf("task_assignees")).toBeGreaterThanOrEqual(5);
  expect(pagesOf("task_labels")).toBeGreaterThanOrEqual(5);
});
