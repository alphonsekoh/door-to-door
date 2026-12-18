import { uuidv7 } from "../src/lib/uuid";
import { SEED_BLOCK } from "./accounts";
import { endActiveSession, ensureActiveSession, expect, test } from "./fixtures";

/*
 * #246: Needs a return visit keeps its block and medium toggle in the address
 * through the History API, as useSearchTerm does (D-163-6). router.replace
 * waits on a server round trip the page has no use for, and offline falls
 * back to a page load the worker answers with Offline. That leans on how
 * Next's router patches replaceState and keeps its state in the entry, which
 * Vitest models by hand, so only a real browser on the production build shows
 * the filters still move, stay put offline and come back on Back.
 *
 * The filters need no door on the list. The press test below records one, in a
 * session of its own that it ends, with a low visit last so nothing is left on
 * the list.
 */

const SCREEN = "/admin/attention";

test("the block and the toggle move the address without the server, come back on Back, and fail in place offline", async ({
  adminPage: page,
}) => {
  /* The screen's own server round trips, which a filter must not make. */
  const roundTrips: string[] = [];
  page.on("request", (request) => {
    if (request.headers()["rsc"] === "1" && new URL(request.url()).pathname === SCREEN) {
      roundTrips.push(request.url());
    }
  });

  await page.goto(SCREEN);
  const picker = page.getByLabel("Filter by block");
  await expect(picker.getByRole("option", { name: "Blk 123" })).toBeAttached();
  await picker.selectOption({ label: "Blk 123" });
  await expect(page).toHaveURL(`${SCREEN}?blockId=${SEED_BLOCK}`);
  await page.getByRole("button", { name: "Include medium interest" }).click();
  const filtered = `${SCREEN}?blockId=${SEED_BLOCK}&minimumInterest=medium`;
  await expect(page).toHaveURL(filtered);
  const toggle = page.getByRole("button", { name: "High interest only" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(roundTrips).toEqual([]);

  /* Any link away is the same client navigation as a door's, and Back the
     same restore from the entry. */
  await page.getByRole("link", { name: "Back to Sessions" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sessions" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(filtered);
  await expect(picker).toHaveValue(SEED_BLOCK);
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  await page.context().setOffline(true);
  await picker.selectOption({ label: "All blocks" });
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Could not load the list.");
  await expect(page.getByRole("heading", { level: 1, name: "Needs a return visit" })).toBeVisible();
  await expect(page).toHaveURL(`${SCREEN}?minimumInterest=medium`);

  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(picker).toHaveValue("");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
});

/* A card's interest chip sits over the card's link, which dims on a press and
   would raise the chip above the link's overlay; the press must still open the
   household. jsdom has no hit testing, so a real browser decides. */
test("a press on a card's interest chip opens the household", async ({
  adminPage: page,
  adminApi,
}) => {
  const now = new Date().toISOString();
  const id = uuidv7();
  await endActiveSession(adminApi);
  const sessionId = await ensureActiveSession(adminApi);
  expect(
    (
      await adminApi.post(`/api/sessions/${sessionId}/blocks`, { data: { blockIds: [SEED_BLOCK] } })
    ).ok(),
  ).toBe(true);
  const sent = await adminApi.post("/api/visits/sync", {
    data: {
      sentAt: now,
      items: [
        {
          id,
          blockId: SEED_BLOCK,
          unitNumber: "#31-301",
          interestLevel: "high",
          description: "",
          clientCreatedAt: now,
          updatedAt: now,
        },
      ],
    },
  });
  expect(sent.status()).toBe(200);
  try {
    await page.goto(SCREEN);
    const chip = page.getByRole("main").getByText("High", { exact: true }).first();
    await chip.scrollIntoViewIfNeeded();
    const found = await chip.boundingBox();
    if (found === null) throw new Error("the chip is not drawn");
    await page.mouse.move(found.x + found.width / 2, found.y + found.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(/\/households\/[0-9a-f-]+/);
  } finally {
    await adminApi.post("/api/visits/sync", {
      data: {
        sentAt: now,
        items: [
          {
            id: uuidv7(),
            blockId: SEED_BLOCK,
            unitNumber: "#31-301",
            interestLevel: "low",
            description: "",
            clientCreatedAt: now,
            updatedAt: now,
          },
        ],
      },
    });
    await endActiveSession(adminApi);
  }
});
