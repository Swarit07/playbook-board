import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { STORAGE_KEY, expect, test } from "./fixtures.ts";
import type { TasksBackend } from "./tasksBackend.ts";

/*
 * axe on every screen and state, on each screen size. A serious or critical violation of WCAG 2.2
 * A or AA fails the test. Moderate and minor ones are attached to the test's report, so they can
 * be read without failing the run.
 */

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];
const FAILING = new Set(["serious", "critical"]);

/**
 * Waits until every animation that ends has ended, so nothing is read halfway through a fade. A
 * layer in its first frames has no transition yet (the menu library holds it at its starting
 * style with `transition: none`), so that state is waited out too.
 */
const settled = (page: Page) =>
  page.waitForFunction(
    () =>
      !document.querySelector("[data-starting-style], [data-ending-style]") &&
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== "running" ||
            animation.effect?.getComputedTiming().endTime === Infinity,
        ),
  );

/** One rule set aside for one element, with the reason it is a false positive there. */
interface Ignored {
  rule: string;
  selector: string;
  why: string;
}

async function audit(page: Page, where: string, ignored: readonly Ignored[] = []) {
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const skip = async (rule: string, element: string[]) => {
    for (const ignore of ignored) {
      if (ignore.rule !== rule) continue;
      const matches = await page
        .locator(ignore.selector)
        .evaluateAll(
          (nodes, path) => nodes.some((node) => node === document.querySelector(path)),
          element.join(" "),
        );
      if (matches) return true;
    }
    return false;
  };
  const kept: typeof violations = [];
  for (const violation of violations) {
    const nodes: typeof violation.nodes = [];
    for (const node of violation.nodes) {
      if (!(await skip(violation.id, node.target.map(String)))) nodes.push(node);
    }
    if (nodes.length > 0) kept.push({ ...violation, nodes });
  }
  const describe = (failing: boolean) =>
    kept
      .filter((violation) => FAILING.has(violation.impact ?? "") === failing)
      .flatMap((violation) =>
        violation.nodes.map(
          (node) =>
            `${violation.impact ?? "?"} ${violation.id}: ${node.html.slice(0, 160)} ${node.failureSummary?.split("\n")[1]?.trim() ?? ""}`,
        ),
      );
  const lesser = describe(false);
  if (lesser.length > 0) {
    await test.info().attach(`axe, lesser findings: ${where}`, { body: lesser.join("\n") });
  }
  expect(describe(true), `serious or critical axe violations in ${where}`).toEqual([]);
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const isDesktop = () => test.info().project.name === "desktop";
const board = (page: Page) => page.getByRole("region", { name: "Board", exact: true });
const cardTitle = (page: Page, title: string) =>
  board(page)
    .getByRole("article", { name: title })
    .getByRole("button", { name: title, exact: true });
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });
const boardHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Board" });

const TITLE = "Plan customer interviews";

/** The sample board, with one task carrying people, labels, subtasks and comments. */
function seedFullTask(tasks: TasksBackend) {
  tasks.seed(DEMO_TASKS);
  const task = tasks.rows.find((row) => row.title === TITLE);
  if (!task) throw new Error(`no seeded task ${TITLE}`);
  const [ada] = tasks.seedMembers(["Ada Lee", "Bo Chen"]);
  const [docs] = tasks.seedLabels(["Docs", "Research"]);
  if (ada) tasks.assignees.push({ task_id: task.id, ref_id: ada, user_id: "any" });
  if (docs) tasks.taskLabels.push({ task_id: task.id, ref_id: docs, user_id: "any" });
  tasks.seedSubtasks(task.id, [
    { title: "Write the questions", done: true },
    { title: "Book rooms" },
  ]);
  tasks.seedComments(task.id, ["Five people agreed so far."]);
}

async function openSidebar(page: Page) {
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(sidebar(page).getByRole("list", { name: "Team members" })).toBeVisible();
}

async function openTask(page: Page) {
  await cardTitle(page, TITLE).click();
  const drawer = page.getByRole("dialog", { name: TITLE });
  await expect(drawer.getByRole("list", { name: "Comments" })).toContainText("Five people");
  return drawer;
}

test.describe("the board", () => {
  test("with tasks, under normal and reduced motion", async ({ page, tasks }) => {
    seedFullTask(tasks);
    await page.goto("/");
    await expect(cardTitle(page, TITLE)).toBeVisible();
    await audit(page, "the board with tasks");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await expect(cardTitle(page, TITLE)).toBeVisible();
    await audit(page, "the board under reduced motion");
  });

  test("empty", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
    await audit(page, "the empty board");
  });

  test("loading", async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    const load = tasks.holdNextLoad();
    await page.goto("/");
    await expect(boardHeading(page)).toBeVisible();
    await expect(board(page)).toHaveAttribute("aria-busy", "true");
    await audit(page, "the loading board");
    load.release();
    await expect(cardTitle(page, TITLE)).toBeVisible();
  });

  test("load error", async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    tasks.failLoads(2);
    await page.goto("/");
    await expect(board(page).getByRole("alert")).toContainText("Could not load your board");
    await audit(page, "the board's load error");
  });

  test("no results", async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    await page.goto("/?q=nothing-matches-this");
    await expect(page.getByText("No tasks match these filters.")).toBeVisible();
    await audit(page, "the board with no results");
  });

  test("offline", async ({ page, context, tasks }) => {
    tasks.seed(DEMO_TASKS);
    await page.goto("/");
    await expect(cardTitle(page, TITLE)).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText("You are offline.")).toBeVisible();
    await audit(page, "the offline banner");
    await context.setOffline(false);
  });
});

test.describe("the drawer", () => {
  test.beforeEach(async ({ page, tasks }) => {
    seedFullTask(tasks);
    await page.goto("/");
    await expect(cardTitle(page, TITLE)).toBeVisible();
  });

  test("open with every section", async ({ page }) => {
    const drawer = await openTask(page);
    await expect(drawer.getByText("Book rooms")).toBeVisible();
    await audit(page, "the drawer");
  });

  test("with a save error", async ({ page, tasks }) => {
    const drawer = await openTask(page);
    tasks.failNextWrite();
    await drawer
      .getByRole("radiogroup", { name: "Priority" })
      .getByRole("radio", { name: "Low" })
      .click();
    await expect(drawer.getByRole("alert")).toContainText("Could not save the change");
    await audit(page, "the drawer with a save error");
  });

  test("status menu", async ({ page }) => {
    const drawer = await openTask(page);
    await drawer.getByRole("button", { name: /^Status:/ }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await audit(page, "the status menu");
  });

  test("date popover", async ({ page }) => {
    const drawer = await openTask(page);
    await drawer.getByRole("button", { name: /^Due date:/ }).click();
    await expect(page.getByRole("dialog", { name: "Choose a due date" })).toBeVisible();
    await audit(page, "the date popover", [
      {
        rule: "color-contrast",
        selector: '[aria-label="Clear date"]',
        // axe skips the drawer's own glass between the popover and the page, so where a label
        // tile sits behind it reads that tile's colour (about 3.6:1). On screen the text is
        // light on a near-black surface; contrast.spec.ts measures these glass surfaces.
        why: "axe misreads stacked glass layers",
      },
    ]);
  });

  test("assignee picker", async ({ page }) => {
    const drawer = await openTask(page);
    await drawer.getByRole("combobox", { name: /^Assignees:/ }).click();
    await expect(page.getByRole("option", { name: /Bo Chen/ })).toBeVisible();
    await audit(page, "the assignee picker");
  });

  test("label editor", async ({ page }) => {
    const drawer = await openTask(page);
    await drawer.getByRole("button", { name: "Edit labels" }).click();
    await expect(page.getByRole("dialog", { name: "Edit labels" })).toBeVisible();
    await audit(page, "the label editor");
  });

  test("with a failed comment and field errors", async ({ page, tasks }) => {
    const drawer = await openTask(page);
    tasks.failNextWrite();
    await drawer.getByRole("textbox", { name: "Comment" }).fill("Ready for review");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(drawer.getByRole("alert")).toContainText("This comment was not sent.");
    const subtask = drawer.getByRole("textbox", { name: "New subtask" });
    await subtask.fill("x".repeat(201));
    await subtask.press("Enter");
    await expect(subtask).toHaveAccessibleDescription("Use 200 characters or fewer.");
    await audit(page, "the drawer with a failed comment and a field error");
  });

  test("a toast with Undo", async ({ page }) => {
    const drawer = await openTask(page);
    await drawer.getByRole("button", { name: "Delete task" }).click();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    // Read once the drawer has gone: mid-fade, its text is part transparent.
    await expect(drawer).toBeHidden();
    await audit(page, "the Undo toast");
  });
});

test("the command menu with results", async ({ page, tasks }) => {
  tasks.seed(DEMO_TASKS);
  await page.goto("/");
  await expect(cardTitle(page, TITLE)).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Search tasks or run a command" })
    .click();
  const menu = page.getByRole("dialog", { name: "Command menu" });
  await menu.getByRole("combobox", { name: "Search tasks or run a command" }).fill("plan");
  await expect(menu.getByRole("option", { name: new RegExp(TITLE) }).first()).toBeVisible();
  await audit(page, "the command menu");
});

test.describe("the sidebar with Team", () => {
  test.beforeEach(async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    tasks.seedMembers(["Ada Lee", "Bo Chen"]);
    await page.goto("/");
    await expect(cardTitle(page, TITLE)).toBeVisible();
  });

  test("expanded, or as the phone drawer", async ({ page }) => {
    await openSidebar(page);
    await audit(page, isPhone(page) ? "the phone sidebar drawer" : "the expanded sidebar");
  });

  test("collapsed", async ({ page }) => {
    test.skip(!isDesktop(), "the sidebar collapses on desktop only");
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await audit(page, "the collapsed sidebar");
  });

  test("with a refused name", async ({ page }) => {
    await openSidebar(page);
    const name = sidebar(page).getByRole("textbox", { name: "Name" });
    await name.fill("x".repeat(61));
    await sidebar(page).getByRole("button", { name: "Add member" }).click();
    await expect(name).toHaveAccessibleDescription("Use 60 characters or fewer.");
    await audit(page, "the Team section with a refused name");
  });

  test("the session confirmation", async ({ page }) => {
    if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("button", { name: /Start a new guest session/ }).click();
    await expect(
      page.getByRole("alertdialog", { name: "Start a new guest session?" }),
    ).toBeVisible();
    await audit(page, "the session confirmation");
  });
});

test("Insights", async ({ page, tasks }) => {
  seedFullTask(tasks);
  await page.goto("/insights");
  await expect(page.getByRole("button", { name: /Plan customer interviews, To Do/ })).toBeVisible();
  await audit(page, "Insights");
});

test.describe("Sign in", () => {
  test("ready", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.getByRole("button", { name: "Continue as guest" })).toBeVisible();
    await audit(page, "Sign in");
  });

  test("failed", async ({ page, auth }) => {
    auth.reply = "disabled";
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Continue as guest" }).click();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await audit(page, "Sign in when it fails");
  });
});

test.describe("second-tab cards", () => {
  test("the session ended in another tab", async ({ page, context, tasks }) => {
    tasks.seed(DEMO_TASKS);
    await page.goto("/");
    await expect(cardTitle(page, TITLE)).toBeVisible();
    const other = await context.newPage();
    await other.goto("/sign-in");
    await expect(boardHeading(other)).toBeVisible();
    await other.evaluate((key) => {
      localStorage.removeItem(key);
      localStorage.setItem("playbook:session-ended", "1");
    }, STORAGE_KEY);
    await expect(page.getByRole("alert")).toContainText("Guest session ended");
    await audit(page, "the session-ended card");
  });

  test("a different guest in another tab", async ({ page, context }) => {
    await page.goto("/");
    await expect(boardHeading(page)).toBeVisible();
    const other = await context.newPage();
    await other.goto("/sign-in");
    await expect(boardHeading(other)).toBeVisible();
    await other.evaluate((key) => {
      localStorage.removeItem(key);
    }, STORAGE_KEY);
    await other.reload();
    await expect(boardHeading(other)).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Guest session changed");
    await audit(page, "the session-changed card");
  });
});
