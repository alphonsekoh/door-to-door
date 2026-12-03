import { expect, test } from "./fixtures";

/*
 * #297: a screen that throws while rendering is replaced by the app's own
 * error state, inside the shell. Where Next's boundary sits and whether a tab
 * leaves it are what jsdom cannot see (D-37-6). It is raised after a
 * client-side navigation, not on a cold load, so the hydration watch of the
 * fixtures is not involved.
 */
test("a screen that throws keeps the nav, and a tab leaves the error state", async ({
  memberPage: page,
}) => {
  // A list that is not a list: the History screen throws drawing it.
  await page.route("**/api/history/mine/sessions*", (route) =>
    route.fulfill({ json: { data: 5, pagination: { total: 1, limit: 20, offset: 0 } } }),
  );

  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await expect(nav).toBeVisible();

  await nav.getByRole("link", { name: "History" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeVisible();
  await expect(nav).toBeVisible();
  // Not Next's default page.
  await expect(page.getByText("This page couldn’t load")).toBeHidden();

  // Try again is above the nav, not under it.
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeVisible();
  const [button, bar] = await Promise.all([tryAgain.boundingBox(), nav.boundingBox()]);
  expect(button).not.toBeNull();
  expect(bar).not.toBeNull();
  expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);

  await nav.getByRole("link", { name: "Session" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeHidden();
});
