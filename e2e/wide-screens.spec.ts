import { type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { uuidv7 } from "../src/lib/uuid";
import { SEED_BLOCK, SEED_BLOCK_125 } from "./accounts";
import { endActiveSession, ensureActiveSession, expect, adminRequest, test } from "./fixtures";

/*
 * The app at the widths a phone does not have (#283, D-283-1): a Fold
 * unfolded (the roomier phone, under 1024px, and above it on its larger
 * screen), a desktop, and an iPad turned sideways. Each wide project runs the
 * tests tagged @wide and nothing else.
 *
 * Which project a test is for is the project's name: a test that is about a
 * rail, or about a fold, says nothing on a screen that has neither.
 */

const FOLDABLE = "foldable-chromium";

function onlyOn(info: TestInfo, names: string[]) {
  test.skip(!names.includes(info.project.name), `for ${names.join(", ")}`);
}

/* Seeded by each test once it is known to run: a skipped project seeds nothing. */
async function withSession(api: APIRequestContext) {
  await ensureActiveSession(api);
}

test.afterAll(async ({ playwright, baseURL }) => {
  const api = await adminRequest(playwright, baseURL);
  await endActiveSession(api);
  await api.dispose();
});

const UNIT = "#21-41";
const NOTE = "Rang twice, a child answered. Back on Saturday.";

function viewport(page: Page): Promise<{ width: number; height: number }> {
  return page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
}

async function box(target: Locator) {
  const found = await target.boundingBox();
  if (found === null) throw new Error("not drawn");
  return found;
}

/* Read again, a couple of frames apart, until two reads agree: the scale-in
   has finished. */
async function settledBox(target: Locator) {
  let last = await box(target);
  await expect
    .poll(async () => {
      await target.page().evaluate(
        () =>
          new Promise<void>((done) => {
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                done();
              });
            });
          }),
      );
      const next = await box(target);
      const same =
        next.x === last.x &&
        next.y === last.y &&
        next.width === last.width &&
        next.height === last.height;
      last = next;
      return same;
    })
    .toBe(true);
  return last;
}

/* A short page leaves the Save bar where it falls; this gives it a page to be
   pinned to the screen's foot over. */
function pinDock(page: Page): Promise<void> {
  return page.evaluate(() => {
    const bar = document.querySelector('[data-dock="nav"]');
    const filler = document.createElement("div");
    filler.style.height = "3000px";
    bar?.before(filler);
    window.scrollTo(0, 0);
  });
}

/* What a tap at the middle of `target` lands on is `target`. */
function reachable(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const at = element.getBoundingClientRect();
    const top = document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
    return top !== null && element.contains(top);
  });
}

test.describe("the fold", () => {
  test("keeps the visit being typed as the phone unfolds and turns @wide", async ({
    memberPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, [FOLDABLE]);
    await withSession(adminApi);
    const nav = page.getByRole("navigation", { name: "Primary" });
    await page.setViewportSize({ width: 360, height: 764 });
    await page.goto("/");
    await page.getByRole("link", { name: /Blk 123/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Blk 123" })).toBeVisible();

    await page.getByLabel("Unit number").fill(UNIT);
    await page.getByRole("radio", { name: "High" }).click();
    await page.getByRole("button", { name: "Add details" }).click();
    await page.getByLabel("Notes").fill(NOTE);

    const kept = async () => {
      await expect(page.getByLabel("Unit number")).toHaveValue(UNIT);
      await expect(page.getByRole("radio", { name: "High" })).toBeChecked();
      await expect(page.getByLabel("Notes")).toHaveValue(NOTE);
    };

    // Unfolded: the roomier phone, still a bottom nav.
    await page.setViewportSize({ width: 984, height: 1016 });
    await kept();
    expect((await box(nav)).y + (await box(nav)).height).toBe((await viewport(page)).height);
    expect((await box(nav)).width).toBe(984);

    // A sideways tablet: the nav is a rail, and Save is on the screen's foot.
    await page.setViewportSize({ width: 1040, height: 932 });
    await kept();
    const rail = await box(nav);
    expect(rail.x).toBe(0);
    expect(rail.width).toBe(80);
    expect(rail.height).toBe(932);
    const save = page.getByRole("button", { name: "Save and next" });
    const saveBar = page.locator('[data-dock="nav"]');
    expect((await box(saveBar)).y + (await box(saveBar)).height).toBeCloseTo(932, 0);
    expect(await reachable(save)).toBe(true);

    await save.click();
    await expect(page.getByRole("status").filter({ hasText: `Saved ${UNIT}` })).toBeVisible();

    // Folded again.
    await page.setViewportSize({ width: 360, height: 764 });
    const foot = await box(nav);
    expect(foot.y + foot.height).toBe(764);
    expect(foot.width).toBe(360);
  });

  test("opens a confirmation narrower than the screen, with the bottom nav still there @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, [FOLDABLE]);
    await withSession(adminApi);
    await page.goto("/admin/sessions");
    await page.getByRole("button", { name: "End session" }).click();
    const confirm = page.getByRole("alertdialog", { name: "End session" });
    await expect(confirm).toBeVisible();

    const { width } = await viewport(page);
    const at = await box(confirm);
    expect(at.width).toBeLessThan(width);
    expect(at.x).toBeCloseTo(width - (at.x + at.width), 0);
    expect(await box(page.getByRole("navigation", { name: "Primary" }))).toMatchObject({
      x: 0,
      width,
    });

    await confirm.getByRole("button", { name: "Keep as it is" }).click();
    await expect(confirm).toBeHidden();
  });
});

test.describe("from 1024px", () => {
  test("is a rail down the left edge, with content to its right and a centred confirmation @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
    await withSession(adminApi);
    await page.goto("/admin/sessions");
    const nav = page.getByRole("navigation", { name: "Primary" });
    const { width, height } = await viewport(page);

    const rail = await box(nav);
    expect(rail).toMatchObject({ x: 0, y: 0, width: 80, height });
    for (const link of await nav.getByRole("link").all()) {
      const tab = await box(link);
      expect(tab.height).toBeGreaterThanOrEqual(44);
      expect(tab.width).toBeGreaterThanOrEqual(44);
    }
    expect((await box(page.getByRole("main"))).x).toBeGreaterThanOrEqual(rail.width);
    // Centred in what the rail leaves, not in the whole screen: at 1280 the
    // column clears the rail either way, so the offset itself is read.
    expect(
      await page
        .getByRole("main")
        .evaluate((main) => main.parentElement && getComputedStyle(main.parentElement).paddingLeft),
    ).toBe("80px");

    const end = page.getByRole("button", { name: "End session" });
    // By key: WebKit does not focus a button a click lands on, so none would be given back.
    await end.press("Enter");
    const confirm = page.getByRole("alertdialog", { name: "End session" });
    await expect(confirm).toBeVisible();
    const at = await settledBox(confirm);
    expect(at.width).toBeLessThan(width / 2);
    expect(Math.abs(at.x - (width - (at.x + at.width)))).toBeLessThanOrEqual(1);
    expect(at.y).toBeGreaterThan(0);
    expect(height - (at.y + at.height)).toBeGreaterThan(0);

    // Focus stays inside, and the rail cannot be reached.
    for (let i = 0; i < 12; i += 1) await page.keyboard.press("Tab");
    expect(await confirm.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    expect(await nav.evaluate((el) => el.closest("[inert]") !== null)).toBe(true);

    await page.keyboard.press("Escape");
    await expect(confirm).toBeHidden();
    await expect(end).toBeFocused();
    expect(await nav.evaluate((el) => el.closest("[inert]") !== null)).toBe(false);
  });
});

/*
 * A window dragged across 1024px, or a fold opened, while a sheet is coming
 * or going. Below lg the sheet rises, from lg it scales in; the one that
 * stopped partway left the dialog pushed down with its buttons off the screen
 * (narrow to wide) or faint and inert over the page (wide to narrow).
 */
test.describe("a screen crossing 1024px while a sheet moves", () => {
  const NARROW = { width: 900, height: 800 };
  const WIDE = { width: 1280, height: 800 };

  for (const [name, from, to] of [
    ["narrow to wide", NARROW, WIDE],
    ["wide to narrow", WIDE, NARROW],
  ] as const) {
    test(`comes to rest, and leaves, ${name} @wide`, async ({
      adminPage: page,
      adminApi,
    }, info) => {
      // Sets its own viewports, so the foldable would only repeat Chromium.
      onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
      await withSession(adminApi);
      await page.setViewportSize(from);
      await page.goto("/admin/sessions");
      await page.getByRole("button", { name: "End session" }).click();
      await page.setViewportSize(to);

      const confirm = page.getByRole("alertdialog", { name: "End session" });
      await expect(confirm).toBeVisible();
      // At rest, not frozen partway: the opacity and scale reach their ends.
      await expect
        .poll(() =>
          confirm.evaluate((el) => {
            const style = getComputedStyle(el);
            return [style.transform, style.opacity];
          }),
        )
        .toEqual(["none", "1"]);
      const at = await settledBox(confirm);
      expect(at.y).toBeGreaterThanOrEqual(0);
      expect(at.y + at.height).toBeLessThanOrEqual(to.height);
      const keep = confirm.getByRole("button", { name: "Keep as it is" });
      expect(await reachable(keep)).toBe(true);

      await keep.click();
      await page.setViewportSize(from);
      await expect(confirm).toBeHidden();
    });
  }
});

/*
 * An iPad installed and turned sideways has a home indicator (20px) and no
 * bottom nav, so the docked Save bar rests on the screen's edge and has to
 * fill the strip under its button itself. No Playwright tablet draws an
 * inset: the stylesheet is served with the iPad's.
 */
test.describe("with a home indicator", () => {
  test.use({ serviceWorkers: "block" });

  test("the docked Save bar sits on the bottom edge and fills the inset @wide", async ({
    memberPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["tablet-webkit"]);
    await withSession(adminApi);
    await page.route(/\/_next\/static\/[^?]*\.css(\?|$)/, async (route) => {
      const response = await route.fetch();
      const css = await response.text();
      await route.fulfill({
        status: response.status(),
        contentType: "text/css; charset=utf-8",
        body: css.replaceAll("env(safe-area-inset-bottom)", "20px"),
      });
    });
    await page.goto("/");
    await page.getByRole("link", { name: /Blk 123/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Blk 123" })).toBeVisible();
    const bar = page.locator('[data-dock="nav"]');
    await pinDock(page);
    const { height } = await viewport(page);
    const at = await box(bar);
    expect(at.y + at.height).toBeCloseTo(height, 0);
    expect(await bar.evaluate((element) => getComputedStyle(element).paddingBottom)).toBe("32px");
    const save = await box(page.getByRole("button", { name: "Save and next" }));
    expect(height - (save.y + save.height)).toBeGreaterThanOrEqual(20);
  });
});

/*
 * The session planner (#283, D-283-16): New session, Follow-up, from 1024px.
 * Three households are put on the follow-up list through the API, two in one
 * block and one in another, so what is sorted, filtered and ticked here is
 * known whatever the other specs left on the list. Each browser has its own
 * three units, so the two wide projects never meet.
 */
test.describe("the session planner", () => {
  type Seeded = { door: Record<"high" | "medium" | "low", string>; notes: string[] };

  /* `crowd` more households, listed too, so the list has the length a real one has:
     what the three above cannot show is what a long list pushes down the page. */
  async function seedList(
    api: APIRequestContext,
    info: TestInfo,
    crowd = 0,
    extraBlocks = 0,
  ): Promise<Seeded> {
    const own = info.project.name.includes("webkit") ? "92" : "91";
    const door = { high: `#${own}-11`, medium: `#${own}-12`, low: `#${own}-13` };
    await endActiveSession(api);
    const sessionId = await ensureActiveSession(api);
    expect(
      (
        await api.post(`/api/sessions/${sessionId}/blocks`, {
          data: { blockIds: [SEED_BLOCK_125] },
        })
      ).ok(),
    ).toBe(true);

    /* Blocks of this browser's own, found again when a rerun meets them: a real
       list spans many blocks, and each is a group in the pane's by-block list. */
    const tag = info.project.name.includes("webkit") ? "W" : "C";
    const spread: string[] = [SEED_BLOCK, SEED_BLOCK_125];
    if (extraBlocks > 0) {
      const attached: string[] = [];
      for (let index = 0; index < extraBlocks; index += 1) {
        const name = `P${tag}${String(index)}`;
        const made = await api.post("/api/blocks", {
          data: { name, street: "Planner Test Street" },
        });
        const found = made.ok()
          ? ((await made.json()) as { id: string })
          : (
              (await (await api.get(`/api/blocks?search=${name}`)).json()) as {
                data: { id: string; name: string }[];
              }
            ).data.find((block) => block.name === name);
        if (found === undefined) throw new Error(`block ${name} is neither made nor found`);
        attached.push(found.id);
      }
      spread.push(...attached);
      expect(
        (
          await api.post(`/api/sessions/${sessionId}/blocks`, { data: { blockIds: attached } })
        ).ok(),
      ).toBe(true);
    }

    const now = new Date().toISOString();
    const visit = (blockId: string, unitNumber: string, interestLevel: string) => ({
      id: uuidv7(),
      blockId,
      unitNumber,
      interestLevel,
      description: "",
      clientCreatedAt: now,
      updatedAt: now,
    });
    const synced = await api.post("/api/visits/sync", {
      data: {
        sentAt: now,
        items: [
          visit(SEED_BLOCK, door.high, "high"),
          visit(SEED_BLOCK, door.medium, "medium"),
          visit(SEED_BLOCK_125, door.low, "low"),
          ...Array.from({ length: crowd }, (_, index) =>
            visit(
              spread[index % spread.length] ?? SEED_BLOCK,
              `#81-${String(index + 10)}`,
              ["high", "medium", "low", "no_response"][index % 4] ?? "low",
            ),
          ),
        ],
      },
    });
    expect(synced.status()).toBe(200);
    const { results } = (await synced.json()) as {
      results: { status: string; visit: { householdId: string } | null }[];
    };
    expect(results.map((result) => result.status)).toEqual(
      Array.from({ length: 3 + crowd }, () => "applied"),
    );

    const notes: string[] = [];
    const due = ["2020-01-01T00:00:00.000Z", "2999-01-01T00:00:00.000Z", null];
    const dueOf = (index: number) => (index < 3 ? due[index] : due[index % 3]);
    for (const [index, result] of results.entries()) {
      const added = await api.post("/api/follow-ups", {
        data: {
          householdId: result.visit?.householdId,
          note: `Planner ${String(index)}`,
          dueDate: dueOf(index),
        },
      });
      expect(added.status()).toBe(201);
      notes.push(((await added.json()) as { id: string }).id);
    }
    return { door, notes };
  }

  async function cleanUp(api: APIRequestContext, notes: string[]) {
    for (const id of notes) {
      await api.post(`/api/follow-ups/${id}/remove`, { data: { reason: "E2E clean-up" } });
    }
  }

  async function openPlanner(page: Page, title: string) {
    await page.goto("/admin/sessions");
    await page.getByRole("button", { name: "New session" }).click();
    await page.getByRole("radio", { name: /Follow-up/ }).click();
    await page.getByLabel("Name this session").fill(title);
    const list = page.getByRole("table", { name: "Households on the follow-up list" });
    await expect(list).toBeVisible();
    return list;
  }

  const doorsShown = (list: Locator) => list.getByRole("checkbox", { name: /^Blk / });
  const pickerOf = (page: Page) => page.getByRole("group", { name: "Households to visit" });

  test("plans a follow-up session from a sortable list beside the session being built @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
    const { door, notes } = await seedList(adminApi, info);
    const title = `Planner ${door.high}`;
    let draft: string | undefined;
    try {
      await page.goto("/admin/sessions");
      const sessions = page.getByRole("table", { name: "Sessions" });
      await expect(sessions.getByRole("columnheader", { name: "Dates" })).toBeVisible();
      await expect(sessions.getByRole("columnheader", { name: "Visits" })).toBeVisible();

      const list = await openPlanner(page, title);
      const picker = pickerOf(page);
      // Side by side: the session being built, with Create draft, is right of the list.
      const create = page.getByRole("button", { name: "Create draft" });
      const listBox = await box(list);
      const createBox = await box(create);
      expect(createBox.x).toBeGreaterThanOrEqual(listBox.x + listBox.width);
      expect(
        await create.evaluate(
          (el) => getComputedStyle(el.parentElement?.parentElement ?? el).position,
        ),
      ).toBe("sticky");
      expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

      // Only these three: untick everything, then tick what the search leaves.
      await picker.getByRole("button", { name: "Untick all" }).click();
      await picker
        .getByRole("searchbox", { name: "Search households" })
        .fill(door.high.slice(0, 4));
      await expect(doorsShown(list)).toHaveCount(3);
      await picker.getByRole("button", { name: "Tick shown" }).click();
      await expect(picker.getByRole("status")).toContainText("3 of");

      // The keenest first, and the header says so.
      await list.getByRole("button", { name: "Interest" }).click();
      await expect(list.getByRole("columnheader", { name: /Interest/ })).toHaveAttribute(
        "aria-sort",
        "descending",
      );
      await expect(doorsShown(list).first()).toHaveAccessibleName(`Blk 123 · ${door.high}`);

      // Overdue only leaves the one with a past due day.
      await picker.getByRole("checkbox", { name: "Overdue only" }).check();
      await expect(doorsShown(list)).toHaveCount(1);
      await picker.getByRole("checkbox", { name: "Overdue only" }).uncheck();
      await expect(doorsShown(list)).toHaveCount(3);

      await list.getByRole("checkbox", { name: `Blk 125 · ${door.low}` }).uncheck();

      // A household's history opens at the right edge, the screen's full height.
      const history = list.getByRole("button", { name: `History for Blk 123 · ${door.high}` });
      await history.press("Enter");
      const panel = page.getByRole("dialog", { name: `History of Blk 123 · ${door.high}` });
      await expect(panel).toBeVisible();
      const { width, height } = await viewport(page);
      const at = await settledBox(panel);
      expect(at.x + at.width).toBeCloseTo(width, 0);
      expect(at.y).toBeCloseTo(0, 0);
      expect(at.height).toBeCloseTo(height, 0);
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(history).toBeFocused();
      await expect(list.getByRole("checkbox", { name: `Blk 125 · ${door.low}` })).not.toBeChecked();

      await create.click();
      await expect(page.getByRole("button", { name: "New session" })).toBeVisible();
      await page
        .getByRole("link", { name: new RegExp(title) })
        .first()
        .click();
      await expect(page.getByRole("heading", { name: /Households to revisit/ })).toBeVisible();
      draft = new URL(page.url()).pathname.split("/").pop();
      await expect(page.getByText(door.high, { exact: true })).toBeVisible();
      await expect(page.getByText(door.medium, { exact: true })).toBeVisible();
      await expect(page.getByText(door.low, { exact: true })).toBeHidden();
    } finally {
      // The draft would stay in the list for good; it can be deleted now (#382).
      if (draft !== undefined) {
        expect.soft((await adminApi.delete(`/api/sessions/${draft}`)).status()).toBe(204);
      }
      await cleanUp(adminApi, notes);
    }
  });

  /* Enter in a picker's field is not a submit: it once created a draft holding every tick. */
  test("is not submitted by Enter on its Block or Interest filter @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium"]);
    const { notes } = await seedList(adminApi, info);
    try {
      const created: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST" && request.url().endsWith("/api/sessions")) {
          created.push(request.url());
        }
      });
      const list = await openPlanner(page, "Planner enter");
      for (const name of ["Block", "Interest", "Search households"]) {
        const field = pickerOf(page).getByLabel(name);
        await field.focus();
        await page.keyboard.press("Enter");
      }
      await expect(list.getByRole("checkbox", { name: /^Blk / }).first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Create draft" })).toBeVisible();
      // A beat for a request that would have gone out with the key.
      await page.waitForTimeout(300);
      expect(created).toEqual([]);
    } finally {
      await cleanUp(adminApi, notes);
    }
  });

  /* A real list is long, and what the pane is for (the count, Create draft) must be
     in the first screen the planner opens on, not a scroll below it. */
  for (const size of [
    { width: 1280, height: 800 },
    { width: 1024, height: 768 },
  ]) {
    test(`opens with the count and Create draft in view at ${String(size.width)}px @wide`, async ({
      adminPage: page,
      adminApi,
    }, info) => {
      onlyOn(info, ["desktop-chromium"]);
      const { notes } = await seedList(adminApi, info, 16, 5);
      try {
        await page.setViewportSize(size);
        await openPlanner(page, "Planner in view");
        await page.evaluate(() => {
          window.scrollTo(0, 0);
        });
        const inView = async (target: Locator) => {
          const at = await box(target);
          return at.y >= 0 && at.y + at.height <= size.height;
        };
        const count = page.getByText(/^Visiting \d+ of \d+ households?$/);
        await expect(count).toBeVisible();
        expect(await inView(count)).toBe(true);
        await expect(page.getByRole("list", { name: "Households ticked, by block" })).toBeVisible();
        expect(
          await page
            .getByRole("list", { name: "Households ticked, by block" })
            .locator("li")
            .count(),
        ).toBeGreaterThanOrEqual(6);
        expect(await inView(page.getByRole("button", { name: "Create draft" }))).toBe(true);
      } finally {
        await cleanUp(adminApi, notes);
      }
    });
  }

  for (const pinned of [false, true]) {
    test(`keeps the control Shift+Tab reaches clear of the sticky header, ${
      pinned ? "with the sync row pinned" : "with it quiet"
    } @wide`, async ({ adminPage: page, adminApi }, info) => {
      onlyOn(info, ["desktop-chromium"]);
      const { notes } = await seedList(adminApi, info, 16);
      try {
        await page.setViewportSize({ width: 1280, height: 600 });
        const list = await openPlanner(page, "Planner focus");
        if (pinned) {
          // A stand-in for the bar a queue of unsent visits pins: it is what the header reads.
          await page.evaluate(() => {
            const bar = document.createElement("div");
            bar.setAttribute("data-sync-pinned", "");
            bar.style.cssText = "position:sticky;top:0;z-index:20;height:44px;background:#ccc";
            document.querySelector("main")?.prepend(bar);
          });
        }
        const header = list.getByRole("columnheader", { name: /Last visit/ });
        const histories = list.getByRole("button", { name: /^History for/ });
        await histories.last().focus();

        let stops = 0;
        for (let i = 0; i < 14; i += 1) {
          await page.keyboard.press("Shift+Tab");
          const focused = await page.evaluateHandle(() => document.activeElement);
          const element = focused.asElement();
          if (element === null || !(await list.evaluate((el, t) => el.contains(t), element))) {
            continue;
          }
          stops += 1;
          // Scrolling settles over a frame or two; the focused control is read after it.
          await page.evaluate(
            () =>
              new Promise<void>((done) => {
                requestAnimationFrame(() => {
                  requestAnimationFrame(() => {
                    done();
                  });
                });
              }),
          );
          const control = await element.boundingBox();
          const head = await box(header);
          if (control === null) throw new Error("focus is not drawn");
          expect(control.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
        }
        expect(stops).toBeGreaterThanOrEqual(10);
      } finally {
        await cleanUp(adminApi, notes);
      }
    });
  }

  test("stacks the pane under the list at the largest text, never squeezing the list @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium"]);
    const { notes } = await seedList(adminApi, info);
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/admin/sessions");
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "32px";
      });
      await page.getByRole("button", { name: "New session" }).click();
      await page.getByRole("radio", { name: /Follow-up/ }).click();
      const list = page.getByRole("table", { name: "Households on the follow-up list" });
      await expect(list).toBeVisible();
      const create = page.getByRole("button", { name: "Create draft" });
      // Under the list, not beside it: the list keeps the whole width.
      expect((await box(create)).y).toBeGreaterThanOrEqual(
        (await box(list)).y + (await box(list)).height,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      expect(
        await create.evaluate(
          (el) => getComputedStyle(el.parentElement?.parentElement ?? el).position,
        ),
      ).not.toBe("sticky");
    } finally {
      await cleanUp(adminApi, notes);
    }
  });

  /* A short window, so the page has to scroll to bring the table's foot up. */
  const SHORT = { width: 1280, height: 300 };

  /* What a tap just under the screen's top edge, over the table's header, lands on. */
  async function topmostAtHeader(page: Page, header: Locator) {
    const at = await box(header);
    return page.evaluate(
      ([x, y]) => {
        const top = document.elementFromPoint(x ?? 0, y ?? 0);
        return top === null ? "nothing" : (top.closest("thead")?.tagName ?? top.tagName);
      },
      [at.x + at.width / 2, 3],
    );
  }

  test("keeps the table's header at the top of the screen when the sync row has scrolled away @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium"]);
    const { notes } = await seedList(adminApi, info);
    try {
      await page.setViewportSize(SHORT);
      const list = await openPlanner(page, "Planner sticky");
      // Quiet queue: the sync row is not pinned, so nothing stands above the header.
      await expect(page.locator("[data-sync-pinned]")).toHaveCount(0);
      // The table's foot a little below the top, its header scrolled past.
      await list.evaluate((table) => {
        window.scrollTo(0, table.getBoundingClientRect().bottom + window.scrollY - 120);
      });
      const header = list.getByRole("columnheader", { name: /Last visit/ });
      await expect.poll(async () => Math.abs((await box(header)).y)).toBeLessThanOrEqual(1);
      expect(await topmostAtHeader(page, header)).toBe("THEAD");
    } finally {
      await cleanUp(adminApi, notes);
    }
  });

  test("keeps the header at the top of Add households' own scroll @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium"]);
    const { notes } = await seedList(adminApi, info);
    try {
      const listed = (await (await adminApi.get("/api/households/listed?limit=100")).json()) as {
        data: { household: { id: string } }[];
      };
      const first = listed.data[0]?.household.id;
      if (first === undefined) throw new Error("nothing on the list");
      const made = await adminApi.post("/api/sessions", {
        data: { title: "Planner adding", kind: "follow_up", householdIds: [first] },
      });
      expect(made.status()).toBe(201);
      const { id } = (await made.json()) as { id: string };

      await page.setViewportSize(SHORT);
      await page.goto(`/admin/sessions/${id}`);
      await page.getByRole("button", { name: "Add households" }).click();
      const adding = page.getByRole("dialog", { name: "Add households" });
      const header = adding.getByRole("columnheader", { name: /Last visit/ });
      await expect(header).toBeVisible();
      const body = adding.locator("[data-sheet-body]");
      await body.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await expect
        .poll(async () => Math.abs((await box(header)).y - (await box(body)).y))
        .toBeLessThanOrEqual(1);
    } finally {
      await cleanUp(adminApi, notes);
    }
  });

  test("keeps its table, and no sideways scroll, at 1024px @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium"]);
    const { notes } = await seedList(adminApi, info);
    const title = "Planner narrow";
    try {
      await page.setViewportSize({ width: 1024, height: 768 });
      await page.goto("/admin/sessions");
      await expect(page.getByRole("columnheader", { name: "Blocks" })).toBeVisible();
      const list = await openPlanner(page, title);
      await expect(list.getByRole("columnheader", { name: /Last visit/ })).toBeVisible();
      const create = page.getByRole("button", { name: "Create draft" });
      expect((await box(create)).x).toBeGreaterThanOrEqual(
        (await box(list)).x + (await box(list)).width,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);

      /* A word this short still needs a 44px target to sort by. */
      for (const name of ["Door", "Interest", "Last visit", "Due"]) {
        const sorter = await box(list.getByRole("button", { name, exact: true }));
        expect(sorter.height, `${name} is tall enough`).toBeGreaterThanOrEqual(44);
        expect(sorter.width, `${name} is wide enough`).toBeGreaterThanOrEqual(44);
      }

      /* A date keeps to a line, whatever the width of its column: Last visit
         and Due alike, the overdue one with its chip beside the date. */
      const lines = await list
        .getByRole("cell", { name: /\d{4}( Overdue)?$/ })
        .evaluateAll((cells) =>
          cells.map((cell) => {
            const tops = new Set<number>();
            const words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
              if (!/\d{4}/.test(node.textContent ?? "")) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              for (const rect of range.getClientRects()) tops.add(Math.round(rect.top));
            }
            return tops.size;
          }),
        );
      expect(lines.length).toBeGreaterThan(0);
      expect(Math.max(...lines)).toBe(1);
      await expect(list.getByRole("cell", { name: /Overdue$/ }).first()).toBeVisible();

      /* A classic 17px scrollbar takes from the page, not from the screen the
         panes are judged by: they hold at 1024px wide. */
      await page.addStyleTag({ content: "html { margin-right: 17px; }" });
      expect((await box(create)).x).toBeGreaterThanOrEqual(
        (await box(list)).x + (await box(list)).width,
      );
      await expect(list.getByRole("columnheader", { name: /Last visit/ })).toBeVisible();
    } finally {
      await cleanUp(adminApi, notes);
    }
  });
});

test.describe("the Sessions table at large text", () => {
  test("never scrolls sideways, and is cards once it has no room for a table @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
    await withSession(adminApi);
    // A draft among the first rows, so its stacked Delete draft is measured too (#382).
    const made = await adminApi.post("/api/sessions", {
      data: { title: `Large text ${Date.now().toString()}` },
    });
    expect(made.status()).toBe(201);
    const draft = ((await made.json()) as { id: string }).id;
    try {
      const root = info.project.name === "desktop-chromium" ? "24px" : "28px";
      if (info.project.name === "desktop-chromium") {
        await page.setViewportSize({ width: 1024, height: 768 });
      }
      await page.goto("/admin/sessions");
      const sessions = page.getByRole("table", { name: "Sessions" });
      await expect(sessions.getByRole("row").nth(1)).toBeVisible();

      for (const size of ["16px", "20px", root, "32px"]) {
        await page.evaluate((value) => {
          document.documentElement.style.fontSize = value;
        }, size);
        const end = sessions.getByRole("button", { name: /End session/ }).first();
        await expect(end, `End session at ${size}`).toBeVisible();
        const { overflow, edge } = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          edge: Math.max(
            ...[...document.querySelectorAll('table[aria-label="Sessions"] button')].map(
              (button) => button.getBoundingClientRect().right,
            ),
          ),
        }));
        expect(overflow, `scrolls sideways at ${size}`).toBeLessThanOrEqual(0);
        expect(edge, `an action is cut off at ${size}`).toBeLessThanOrEqual(
          (await viewport(page)).width,
        );
      }

      /* At this size it has gone to cards: no header row, the status under the title. */
      await page.evaluate((value) => {
        document.documentElement.style.fontSize = value;
      }, root);
      await expect(sessions.getByRole("columnheader", { name: "Dates" })).toBeHidden();
    } finally {
      expect.soft((await adminApi.delete(`/api/sessions/${draft}`)).status()).toBe(204);
    }
  });
});

/*
 * The admin lists as tables (#283, D-283-21 to D-283-23): Needs a return visit
 * and Records, and All records beside its filter pane.
 */
test.describe("the admin tables", () => {
  /* Each seeds a few dozen visits over six blocks and puts them back after, which
     alone takes 20s on a busy machine: the 30s default left no room to look. */
  test.describe.configure({ timeout: 60_000 });

  const BLOCK_NUMBERS = ["2", "9", "10", "11", "100", "12"];

  /* Doors that said yes and were never gone back to, over six blocks of this
     browser's own whose names sort differently as text and as numbers; three
     in four are high interest, so the high-only list runs past one page of 50. */
  async function seedAttention(api: APIRequestContext, info: TestInfo, count = 70) {
    const tag = info.project.name.includes("webkit") ? "W" : "C";
    await endActiveSession(api);
    const sessionId = await ensureActiveSession(api);
    const blockIds: string[] = [];
    for (const number of BLOCK_NUMBERS) {
      const name = `T${tag}${number}`;
      const made = await api.post("/api/blocks", { data: { name, street: "Table Test Street" } });
      const found = made.ok()
        ? ((await made.json()) as { id: string })
        : (
            (await (await api.get(`/api/blocks?search=${name}`)).json()) as {
              data: { id: string; name: string }[];
            }
          ).data.find((block) => block.name === name);
      if (found === undefined) throw new Error(`block ${name} is neither made nor found`);
      blockIds.push(found.id);
    }
    expect((await api.post(`/api/sessions/${sessionId}/blocks`, { data: { blockIds } })).ok()).toBe(
      true,
    );

    const now = new Date().toISOString();
    const NAMES = ["Mr Tan", "Mdm Lim", "Mr Ong", "Ms Koh", "Mr Lee Kuan Seng"];
    const door = (index: number) => ({
      blockId: blockIds[index % blockIds.length] ?? SEED_BLOCK,
      unitNumber: `#${String(((index * 7) % 30) + 1).padStart(2, "0")}-${String(100 + index)}`,
    });
    const sync = async (level: (index: number) => string, described: boolean) => {
      const items = Array.from({ length: count }, (_, index) => ({
        id: uuidv7(),
        ...door(index),
        interestLevel: level(index),
        description:
          described && index % 2 === 0
            ? `Asked about the Sunday talk, number ${String(index)}`
            : "",
        ...(described && index % 3 === 0 ? { name: NAMES[index % NAMES.length] } : {}),
        clientCreatedAt: now,
        updatedAt: now,
      }));
      const response = await api.post("/api/visits/sync", { data: { sentAt: now, items } });
      expect(response.status()).toBe(200);
    };
    await sync((index) => (index % 4 === 3 ? "medium" : "high"), true);

    return {
      tag,
      blockId: blockIds[0] ?? SEED_BLOCK,
      /* The last word at a door is what counts: a low visit takes it off the list. */
      cleanUp: async () => sync(() => "low", false),
    };
  }

  /* One record by a pair, with a long note: the longest cell the Records table
     has to give room to, beside the team chip whose words must stay whole. */
  const BEN = "00000000-0000-4000-8000-000000000003";
  async function seedTeamNote(
    member: APIRequestContext,
    partner: APIRequestContext,
    blockId: string,
  ) {
    const { session } = (await (await member.get("/api/sessions/active")).json()) as {
      session: { id: string };
    };
    await partner.post(`/api/sessions/${session.id}/join`);
    await member.post(`/api/sessions/${session.id}/join`);
    expect(
      (
        await member.post(`/api/sessions/${session.id}/teams`, {
          data: { name: "Sunrise", memberIds: [BEN] },
        })
      ).status(),
    ).toBe(201);
    const now = new Date().toISOString();
    const note = "Spoke with the daughter at the gate; her mother was out at the market. ".repeat(
      12,
    );
    const sent = await member.post("/api/visits/sync", {
      data: {
        sentAt: now,
        items: [
          {
            id: uuidv7(),
            blockId,
            unitNumber: "#30-199",
            interestLevel: "low",
            description: note.trim(),
            clientCreatedAt: now,
            updatedAt: now,
          },
        ],
      },
    });
    expect(sent.status()).toBe(200);
  }

  /* The block names of a table's rows, in order, from its Door buttons. */
  const doorsOf = (table: Locator) => table.getByRole("button", { name: /^History for / });

  const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

  const ATTENTION = "Households that need a return visit";
  const RECORDS = "Records of this session";

  /* [block, unit] of each row's door, in the order drawn. */
  async function doorsIn(table: Locator): Promise<[string, string][]> {
    const labels = await doorsOf(table).evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label") ?? ""),
    );
    return labels.map((label) => {
      const [block = "", unit = ""] = label.replace("History for Blk ", "").split(" · ");
      return [block, unit];
    });
  }

  const inDoorOrder = (doors: [string, string][]) =>
    doors.every(
      (door, index) =>
        index === 0 ||
        natural(doors[index - 1]?.[0] ?? "", door[0]) < 0 ||
        (doors[index - 1]?.[0] === door[0] && natural(doors[index - 1]?.[1] ?? "", door[1]) <= 0),
    );

  const interestsIn = (table: Locator) =>
    table
      .getByRole("row")
      .evaluateAll((rows) =>
        rows
          .slice(1)
          .map((row) => row.querySelectorAll('[role="cell"]')[1]?.textContent.trim() ?? ""),
      );

  test("sorts Needs a return visit on the server across Show more, and a door opens its history @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
    const seeded = await seedAttention(adminApi, info);
    try {
      if (info.project.name === "desktop-chromium") {
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      await page.goto("/admin/attention");
      const table = page.getByRole("table", { name: ATTENTION });
      const head = (name: string) => table.getByRole("columnheader", { name });
      await expect(head("Door")).toBeVisible();
      await expect(head("Last visit")).toHaveAttribute("aria-sort", "ascending");

      // The server's order, across pages: the whole list, then more of it.
      await table.getByRole("button", { name: "Door" }).click();
      await expect(page).toHaveURL(/\?sort=door$/);
      await expect(head("Door")).toHaveAttribute("aria-sort", "ascending");
      // The heads say it; the line for a screen without them does not.
      await expect(page.getByText(/^Sorted by/)).toBeHidden();
      // The page for the old order stays until the sorted one lands.
      await expect.poll(async () => inDoorOrder(await doorsIn(table))).toBe(true);
      await expect(doorsOf(table)).toHaveCount(50);
      const first = await doorsIn(table);
      await page.getByRole("button", { name: /^Show more/ }).click();
      await expect.poll(() => doorsOf(table).count()).toBeGreaterThan(50);
      const all = await doorsIn(table);
      expect(inDoorOrder(all)).toBe(true);
      // The first page is where it was: more doors came after it, none in among it.
      expect(all.slice(0, 50)).toEqual(first);
      // 9 before 10 and 100: numbers in a block's name are read as numbers.
      const mine = all
        .map(([block]) => block)
        .filter((block) => block.startsWith(`T${seeded.tag}`));
      expect([...new Set(mine)]).toEqual(
        BLOCK_NUMBERS.map((number) => `T${seeded.tag}${number}`).sort(natural),
      );

      // It survives a reload and Back.
      await page.reload();
      await expect(head("Door")).toHaveAttribute("aria-sort", "ascending");
      await page.goto("/admin/history");
      await page.goBack();
      await expect(page).toHaveURL(/\?sort=door$/);
      await expect(head("Door")).toHaveAttribute("aria-sort", "ascending");

      // Interest turns it to the keenest first, with medium widened in.
      await page.getByRole("button", { name: "Include medium interest" }).click();
      await table.getByRole("button", { name: "Interest" }).click();
      await expect(page).toHaveURL(/sort=interest/);
      await expect(head("Interest")).toHaveAttribute("aria-sort", "descending");
      await expect(doorsOf(table).first()).toBeVisible();
      await expect.poll(async () => (await interestsIn(table)).length).toBeGreaterThan(0);
      await expect
        .poll(async () => {
          const levels = await interestsIn(table);
          return (
            levels.lastIndexOf("High") < levels.indexOf("Medium") || !levels.includes("Medium")
          );
        })
        .toBe(true);

      // The door opens the household's history beside the list.
      await doorsOf(table).first().click();
      const dialog = page.getByRole("dialog", { name: /^History of Blk / });
      await expect(dialog).toBeVisible();
      const panel = await settledBox(dialog);
      expect(panel.x + panel.width).toBeCloseTo((await viewport(page)).width, 0);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    } finally {
      await seeded.cleanUp();
    }
  });

  test("sorts Records on the device, and keeps the order in the address @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
    const seeded = await seedAttention(adminApi, info, 40);
    try {
      if (info.project.name === "desktop-chromium") {
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      await page.goto("/admin/records");
      const table = page.getByRole("table", { name: RECORDS });
      const head = (name: string) => table.getByRole("columnheader", { name });
      await expect(head("Door")).toBeVisible();
      await expect(head("Recorded")).toHaveAttribute("aria-sort", "descending");

      await table.getByRole("button", { name: "Door" }).click();
      await expect(page).toHaveURL(/\?sort=door$/);
      await expect(head("Door")).toHaveAttribute("aria-sort", "ascending");
      await expect(page.getByText(/^Sorted by/)).toBeHidden();
      expect(inDoorOrder(await doorsIn(table))).toBe(true);

      // A second press turns it round.
      await table.getByRole("button", { name: "Door" }).click();
      await expect(page).toHaveURL(/sort=door&dir=desc/);
      const backwards = await doorsIn(table);
      expect(inDoorOrder([...backwards].reverse())).toBe(true);

      await table.getByRole("button", { name: "Interest" }).click();
      await expect(head("Interest")).toHaveAttribute("aria-sort", "descending");
      const levels = await interestsIn(table);
      expect(levels.at(0)).toBe("High");
      expect(levels.lastIndexOf("High")).toBeLessThan(
        levels.includes("Medium") ? levels.indexOf("Medium") : levels.length,
      );

      await page.reload();
      await expect(head("Interest")).toHaveAttribute("aria-sort", "descending");

      // A door opens its history; the Amend button opens the amend sheet.
      await doorsOf(table).first().click();
      await expect(page.getByRole("dialog", { name: /^History of Blk / })).toBeVisible();
      await page.keyboard.press("Escape");
      await table
        .getByRole("button", { name: /^Amend the record at / })
        .first()
        .click();
      await expect(page.getByRole("dialog", { name: /^Amend / })).toBeVisible();
    } finally {
      await seeded.cleanUp();
    }
  });

  test("keeps All records' households together, beside a pane of filters, with their history in a panel @wide", async ({
    adminPage: page,
    adminApi,
  }, info) => {
    onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
    const seeded = await seedAttention(adminApi, info, 12);
    try {
      if (info.project.name === "desktop-chromium") {
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      await page.goto("/admin/history");
      const groups = page
        .getByRole("list")
        .filter({ has: page.getByRole("listitem") })
        .first();
      await expect(groups.getByRole("listitem").first()).toBeVisible();
      const filter = await box(page.getByLabel("Filter by block"));
      const firstGroup = await box(groups.getByRole("listitem").first());
      // A pane beside the households, not above them.
      expect(filter.x + filter.width).toBeLessThanOrEqual(firstGroup.x);
      // Still one card a household, its visits under it.
      await expect(groups.getByRole("listitem").first().getByRole("list")).toBeVisible();

      await page
        .getByRole("button", { name: /^History for Blk / })
        .first()
        .click();
      const dialog = page.getByRole("dialog", { name: /^History of Blk / });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    } finally {
      await seeded.cleanUp();
    }
  });

  /* The page never scrolls sideways, in either set of fonts: the cards where a
     table has no room, the table where it has. */
  const SIZES = [16, 18, 20, 22, 24];
  const SCREENS: [string, string | null][] = [
    ["/admin/attention", ATTENTION],
    ["/admin/records", RECORDS],
    ["/admin/history", null],
  ];

  for (const [label, scrollbar] of [
    ["at its width", false],
    ["with a 17px scrollbar", true],
  ] as const) {
    test(`never scrolls sideways at 16 to 24px, ${label} @wide`, async ({
      adminPage: page,
      adminApi,
      memberPage,
      partnerPage,
    }, info) => {
      onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
      onlyOn(info, scrollbar ? ["desktop-chromium"] : ["desktop-chromium", "tablet-webkit"]);
      const seeded = await seedAttention(adminApi, info, 30);
      try {
        await seedTeamNote(memberPage.request, partnerPage.request, seeded.blockId);
        await page.setViewportSize(
          scrollbar || info.project.name === "tablet-webkit"
            ? scrollbar
              ? { width: 1024, height: 768 }
              : { width: 1194, height: 834 }
            : { width: 1280, height: 800 },
        );
        for (const face of [null, "Verdana"]) {
          for (const [path, name] of SCREENS) {
            await page.goto(path);
            if (scrollbar) await page.addStyleTag({ content: "html { margin-right: 17px; }" });
            if (face !== null) {
              await page.addStyleTag({ content: `* { font-family: ${face} !important; }` });
            }
            await expect(page.getByRole("main")).toBeVisible();
            for (const size of SIZES) {
              await page.evaluate((px) => {
                document.documentElement.style.fontSize = `${String(px)}px`;
              }, size);
              await expect
                .poll(
                  () =>
                    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
                  {
                    message: `${path} scrolls sideways at ${String(size)}px in ${face ?? "the default font"}`,
                  },
                )
                .toBeLessThanOrEqual(0);
              if (name === null) continue;
              const table = page.getByRole("table", { name });
              const sorter = table.getByRole("columnheader").first();
              // At the smallest size there is room for the table everywhere here.
              if (size === SIZES[0]) await expect(sorter).toBeVisible();
              if (!(await sorter.isVisible())) continue;
              // A table that is drawn fits its page, and its dates keep to a line.
              const fits = await table.evaluate(
                (element) =>
                  element.getBoundingClientRect().right <= document.documentElement.clientWidth,
              );
              expect(fits, `${path} table overflows at ${String(size)}px`).toBe(true);
              for (const button of await table
                .getByRole("columnheader")
                .getByRole("button")
                .all()) {
                const sorterBox = await box(button);
                expect(sorterBox.height).toBeGreaterThanOrEqual(44);
                expect(sorterBox.width).toBeGreaterThanOrEqual(44);
              }
              const lines = await table.getByRole("cell", { name: /\d{4}/ }).evaluateAll((cells) =>
                cells.map((cell) => {
                  const tops = new Set<number>();
                  const words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
                  for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
                    if (!/\d{4}$/.test(node.textContent?.trim() ?? "")) continue;
                    const range = document.createRange();
                    range.selectNodeContents(node);
                    for (const rect of range.getClientRects()) tops.add(Math.round(rect.top));
                  }
                  return tops.size;
                }),
              );
              expect(
                Math.max(0, ...lines),
                `a date wraps in ${path} at ${String(size)}px`,
              ).toBeLessThanOrEqual(1);
              /* A long note in the table must not squeeze the Member column
                 until a team's name splits inside a word. */
              if (path === "/admin/records") {
                const chips = table.getByText("Team: Sunrise").filter({ visible: true });
                await expect(chips).not.toHaveCount(0);
                /* The words of "Team: " and of the name, in the text nodes React makes. */
                const split = await chips.evaluateAll((found) =>
                  found.flatMap((chip) =>
                    [...chip.childNodes].flatMap((text) =>
                      [...(text.textContent ?? "").matchAll(/\S+/g)]
                        .filter((word) => {
                          const range = document.createRange();
                          range.setStart(text, word.index);
                          range.setEnd(text, word.index + word[0].length);
                          const tops = [...range.getClientRects()].map((r) => Math.round(r.top));
                          return new Set(tops).size > 1;
                        })
                        .map((word) => word[0]),
                    ),
                  ),
                );
                expect(split, `a team name splits in ${path} at ${String(size)}px`).toEqual([]);
              }
            }
          }
        }
      } finally {
        await seeded.cleanUp();
      }
    });
  }
});
