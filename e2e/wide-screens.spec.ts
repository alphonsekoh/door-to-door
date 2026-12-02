import { type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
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
