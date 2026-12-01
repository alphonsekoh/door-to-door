import { type Locator, type Page, type TestInfo } from "@playwright/test";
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

test.beforeEach(async ({ adminApi }) => {
  await ensureActiveSession(adminApi);
});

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
  }, info) => {
    onlyOn(info, [FOLDABLE]);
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
  }, info) => {
    onlyOn(info, [FOLDABLE]);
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
  }, info) => {
    onlyOn(info, ["desktop-chromium", "tablet-webkit"]);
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
    // Done sliding in: the box is read at rest.
    await expect.poll(async () => Math.round((await box(confirm)).width)).toBeGreaterThan(300);
    const at = await box(confirm);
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
