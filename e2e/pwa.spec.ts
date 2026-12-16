import type { Page } from "@playwright/test";
import {
  SEED_BLOCK,
  SEED_LISTED_HOUSEHOLD,
  SEED_MEMBER,
  SEED_MEMBER_ID,
  SEED_PARTNER,
  SEED_PASSWORD,
} from "./accounts";
import {
  endActiveSession,
  ensureActiveSession,
  expect,
  offerInstall,
  startFollowUpSession,
  test,
} from "./fixtures";

/*
 * The PWA layer in a real browser. jsdom cannot register a service worker, so
 * this is the only place the worker, the manifest and the offline fallback are
 * seen working together.
 */

test.use({ serviceWorkers: "allow" });

/* Whose local copy is on the phone, or null when there is none. */
function savedCopyMember(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      new Promise<string | null>((resolve) => {
        const open = indexedDB.open("door-to-door-local");
        open.onupgradeneeded = () => {
          open.result.createObjectStore("copy");
        };
        open.onsuccess = () => {
          const db = open.result;
          const get = db.transaction("copy").objectStore("copy").get("current");
          get.onsuccess = () => {
            const copy = get.result as { member?: { name?: string } } | undefined;
            db.close();
            resolve(copy?.member?.name ?? null);
          };
        };
      }),
  );
}

/* What the local copy holds for the shell: the list's length (null when
   none was read), how many blocks were opened, how many threads it holds, and
   the session's own blocks (null when none were saved). */
type CopyShape = {
  revisits: number | null;
  blocks: number;
  threads: number;
  outingBlocks: number | null;
};

function savedCopyShape(page: Page): Promise<CopyShape | null> {
  return page.evaluate(
    () =>
      new Promise<CopyShape | null>((resolve) => {
        const open = indexedDB.open("door-to-door-local");
        open.onupgradeneeded = () => {
          open.result.createObjectStore("copy");
        };
        open.onsuccess = () => {
          const db = open.result;
          const get = db.transaction("copy").objectStore("copy").get("current");
          get.onsuccess = () => {
            const copy = get.result as
              | {
                  revisits: unknown[] | null;
                  blocks: unknown[];
                  threads: unknown[];
                  outingBlocks?: unknown[];
                }
              | undefined;
            db.close();
            resolve(
              copy === undefined
                ? null
                : {
                    revisits: copy.revisits?.length ?? null,
                    blocks: copy.blocks.length,
                    threads: copy.threads.length,
                    outingBlocks: copy.outingBlocks?.length ?? null,
                  },
            );
          };
        };
      }),
  );
}

/* Every record in the queue on this phone, whoever saved it. */
function queuedRecords(page: Page): Promise<{ unit: string; state: string }[]> {
  return page.evaluate(
    () =>
      new Promise<{ unit: string; state: string }[]>((resolve) => {
        const open = indexedDB.open("door-to-door");
        open.onsuccess = () => {
          const db = open.result;
          const all = db.transaction("visits").objectStore("visits").getAll();
          all.onsuccess = () => {
            const rows = all.result as { state: string; item: { unitNumber: string } }[];
            db.close();
            resolve(rows.map((row) => ({ unit: row.item.unitNumber, state: row.state })));
          };
        };
      }),
  );
}

/* Waits for the worker to be in charge of this page. clientsClaim is off by
   design, so a page is controlled from its second load, not its first. */
async function controlled(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

test.describe("installability, signed out", () => {
  test("the manifest is served without a session and is installable", async ({ request }) => {
    const response = await request.get("/manifest.webmanifest");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("json");

    const manifest = (await response.json()) as {
      name: string;
      display: string;
      start_url: string;
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    expect(manifest).toMatchObject({ name: "Door to Door", display: "standalone", start_url: "/" });
    expect(manifest.icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);

    for (const icon of manifest.icons) {
      const file = await request.get(icon.src);
      expect(file.status(), icon.src).toBe(200);
      expect(file.headers()["content-type"]).toContain("image/png");
    }
  });

  test("the page declares what a phone needs to render it properly", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /manifest/);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /width=device-width/,
    );
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveCount(1);
  });

  test("the worker script is public, JavaScript, and never cached", async ({ request }) => {
    const response = await request.get("/serwist/sw.js");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("javascript");
    expect(response.headers()["cache-control"]).toContain("no-cache");
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(await response.text()).toContain("/offline");
  });

  test("guarded endpoints stay guarded", async ({ request }) => {
    const response = await request.get("/api/sessions/active", { maxRedirects: 0 });
    expect(response.status()).toBe(401);
  });

  test("the image optimizer is off, so it fetches and decodes nothing for anyone", async ({
    request,
  }) => {
    // The icon is there to optimise, so a 404 means the endpoint, not the file (#118).
    expect((await request.get("/icon-192.png")).status()).toBe(200);
    const optimised = await request.get("/_next/image?url=%2Ficon-192.png&w=64&q=75");
    expect(optimised.status()).toBe(404);
  });
});

test.describe("the worker in charge", () => {
  test("activates, and takes control of the next load", async ({ memberPage }) => {
    await memberPage.goto("/");
    await controlled(memberPage);
    // The page can be in the worker's charge before its copy of the worker
    // hears that activation finished: WebKit has read "activating" here (#166).
    await expect
      .poll(() =>
        memberPage.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          return registration?.active?.state;
        }),
      )
      .toBe("activated");
  });

  test("the offline page is precached, ready for a dead spot", async ({ memberPage }) => {
    await memberPage.goto("/");
    await controlled(memberPage);

    const html = await memberPage.evaluate(async () => {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          if (new URL(request.url).pathname === "/offline") {
            return (await cache.match(request))?.text();
          }
        }
      }
      return undefined;
    });
    expect(html).toContain("Offline");
    // The same file is served to whoever holds the phone (D-32-4, D-77-7).
    expect(html).not.toContain("Alice");
    expect(html).not.toContain("Blk 123");
  });

  test("a failed navigation shows the offline page, and recovers on retry", async ({
    memberPage,
    browserName,
  }) => {
    // Playwright's WebKit fails every request at the network layer, offline or
    // routed, before the worker can answer - even for a precached URL - so the
    // fallback cannot be exercised there. The precache test above covers what
    // WebKit can; the rest is a manual check on a real iPhone.
    test.skip(browserName === "webkit", "Playwright WebKit fails requests before the worker");
    await memberPage.goto("/");
    await controlled(memberPage);

    // A dead spot the phone does not know about, as with one bar: every
    // request fails, yet the browser stays online, so no `online` event comes
    // and Try again is the only way back. Going offline instead would race
    // the tap against the page's own reload on `online` (D-33-22), which
    // Playwright 1.64 fires there and 1.62 never did.
    const context = memberPage.context();
    await context.route("**/*", (route) => route.abort("internetdisconnected"));
    await memberPage.goto("/history").catch(() => undefined);
    await expect(memberPage.getByRole("heading", { level: 1, name: "Offline" })).toBeVisible();
    // Nothing opened yet to record with, so the shell says so.
    await expect(memberPage.getByText(/Nothing is saved on this phone/)).toBeVisible();
    expect(await memberPage.evaluate(() => navigator.onLine)).toBe(true);

    await context.unroute("**/*");
    await memberPage.getByRole("button", { name: "Try again" }).click();
    await expect(
      memberPage.getByRole("heading", { level: 1, name: "Active session" }),
    ).toBeVisible();
  });

  /* #77. Chromium only, for the same reason as the fallback test above. */
  test("a cold offline reload records, and sends when signal returns, with no reload", async ({
    memberPage: page,
    adminApi,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "Playwright WebKit offline emulation bypasses the worker");
    const sessionId = await ensureActiveSession(adminApi);
    const unit = `#3${String(Date.now() % 10)}-${String(Date.now() % 97).padStart(2, "0")}`;

    await page.goto("/");
    await page.getByRole("link", { name: /Blk 123/ }).click();
    await expect(page.getByRole("button", { name: "Save and next" })).toBeVisible();
    await controlled(page);
    // The block page wrote it into the local copy once its units loaded.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<string[]>((resolve) => {
              const open = indexedDB.open("door-to-door-local");
              open.onsuccess = () => {
                const db = open.result;
                const get = db.transaction("copy").objectStore("copy").get("current");
                get.onsuccess = () => {
                  const copy = get.result as { blocks?: { block: { id: string } }[] } | undefined;
                  db.close();
                  resolve((copy?.blocks ?? []).map((b) => b.block.id));
                };
              };
            }),
        ),
      )
      .toContain(SEED_BLOCK);

    await page.context().setOffline(true);
    await page.reload().catch(() => undefined);
    await expect(page.getByRole("heading", { level: 1, name: "Offline" })).toBeVisible();
    // Nobody records, and no queue runs, until the phone is told who is holding it.
    await expect(page.getByRole("button", { name: "Save and next" })).toBeHidden();
    await page.getByRole("button", { name: /^Continue as Alice/ }).click();

    // The block it was reloaded on opens as the member continues.
    await expect(page.getByRole("heading", { level: 1, name: "Blk 123" })).toBeVisible();
    await page.getByLabel("Unit number").fill(unit);
    await page.getByRole("radio", { name: "High" }).click();
    await page.getByRole("button", { name: "Save and next" }).click();
    await expect(page.getByText(`Saved ${unit} on this phone.`)).toBeVisible();
    await expect(page.getByRole("button", { name: /1 waiting to send/ })).toBeVisible();
    // Counted with the blocks, a tap back: the open block is the form alone.
    await page.getByRole("button", { name: "All blocks" }).click();
    await expect(page.getByText("1 record is saved on this phone.")).toBeVisible();
    await page.getByRole("button", { name: /Blk 123/ }).click();

    const saved = await page.evaluate(
      (target) =>
        new Promise<{ ownerId: string; sessionId: string } | undefined>((resolve) => {
          const open = indexedDB.open("door-to-door");
          open.onsuccess = () => {
            const db = open.result;
            const all = db.transaction("visits").objectStore("visits").getAll();
            all.onsuccess = () => {
              const rows = all.result as {
                ownerId: string;
                item: { unitNumber: string; sessionId: string };
              }[];
              const row = rows.find((r) => r.item.unitNumber === target);
              db.close();
              resolve(row && { ownerId: row.ownerId, sessionId: row.item.sessionId });
            };
          };
        }),
      unit,
    );
    expect(saved).toEqual({ ownerId: SEED_MEMBER_ID, sessionId });

    // A pull while offline would be a cold reload; neither scroller lets it start.
    const overscroll = await page.evaluate(() => [
      getComputedStyle(document.documentElement).overscrollBehaviorY,
      getComputedStyle(document.body).overscrollBehaviorY,
    ]);
    expect(overscroll).toEqual(["none", "none"]);
    // The Save bar sits on the bottom edge, with no nav to clear.
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeHidden();

    await page.evaluate(() => {
      Reflect.set(window, "__stillHere", true);
    });
    await page.context().setOffline(false);
    // Playwright 1.62 keeps navigator.onLine true in a document loaded offline,
    // so setOffline(false) fires no `online` there; a phone, and Playwright
    // 1.64, do. Without this the queue's own retry timer sends, and neither the
    // wake nor the no-reload is tested. A second `online` changes nothing.
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText("All visits sent")).toBeVisible();
    // No reload happened: the page's own state survived.
    expect(await page.evaluate(() => Reflect.get(window, "__stillHere") === true)).toBe(true);
    // Sent, and still listed: the shell cannot re-read the server's units.
    await page.getByRole("tab", { name: /All units/ }).click();
    await expect(page.getByText(unit)).toBeVisible();
    await expect(page.getByText("Sent", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Continue", exact: true }).click();
    // The online block screen, which links back to the session; the shell,
    // also titled for the block, goes back to its blocks in-page.
    await expect(page.getByRole("link", { name: "Back to Session" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: /^Blk / })).toBeVisible();
    await page.getByRole("tab", { name: /All units/ }).click();
    await expect(page.getByText(unit)).toBeVisible();
  });

  /*
   * The stairwell: a follow-up session's list read with signal, then a
   * household tapped in a block never opened, with none. Chromium only, as
   * above.
   */
  test("a household on the follow-up list records from the shell with no block opened", async ({
    memberPage: page,
    adminApi,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "Playwright WebKit offline emulation bypasses the worker");
    const sessionId = await startFollowUpSession(adminApi, "Stairwell revisits");
    try {
      const listed = "#05-123";
      await page.goto("/");
      await controlled(page);
      const row = page
        .getByRole("region", { name: "Households to revisit" })
        .locator(`a[href*="?unit=${encodeURIComponent(listed)}"]`);
      await expect(row).toBeVisible();
      // The session screen saved its list, and the unit's thread; no block was ever opened.
      await expect
        .poll(() => savedCopyShape(page))
        .toEqual({
          revisits: 1,
          blocks: 0,
          threads: 1,
          outingBlocks: 1,
        });

      await page.context().setOffline(true);
      await row.click();
      await expect(page.getByRole("heading", { level: 1, name: "Offline" })).toBeVisible();
      await page.getByRole("button", { name: /^Continue as Alice/ }).click();

      // Straight to the household it was tapped for, as online.
      await expect(page.getByRole("heading", { level: 1, name: "Blk 123" })).toBeVisible();
      await expect(page.getByLabel("Unit number")).toHaveValue(listed);
      // The thread read with signal sits above the interest level, with its age.
      const thread = page.getByRole("region", { name: "What we know about this unit" });
      await expect(thread).toContainText("Polite but not interested");
      await expect(thread).toContainText("As last read with signal");
      const above = await thread.boundingBox();
      const picker = await page.getByRole("radiogroup", { name: "Interest level" }).boundingBox();
      expect(above !== null && picker !== null && above.y < picker.y).toBe(true);
      await page.getByRole("radio", { name: "High" }).click();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText(`Saved ${listed} on this phone.`)).toBeVisible();
      // Reopened, the record not yet sent is at the top of the thread.
      await page.getByRole("button", { name: "The list" }).click();
      await page.getByRole("button", { name: /^#05-123/ }).click();
      await expect(
        page.getByRole("list", { name: "Timeline" }).getByRole("listitem").first(),
      ).toContainText("Not sent yet");

      await page.getByRole("button", { name: "The list" }).click();
      const list = page.getByRole("region", { name: "Households to revisit" });
      await expect(list).toContainText("1 of 1 visited or done");
      // The session's blocks, from the copy the Session screen wrote, are offered too.
      await expect(page.getByRole("region", { name: "Blocks in this session" })).toContainText(
        "Blk 123",
      );

      // A block opened from far down the home opens at its top, naming itself (#278).
      await page.setViewportSize({ width: 320, height: 300 });
      await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
      });
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await page
        .getByRole("region", { name: "Blocks in this session" })
        .getByRole("button", { name: /Blk 123/ })
        .click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await expect(page.getByRole("heading", { level: 1, name: "Blk 123" })).toBeInViewport();
      await expect(page.getByLabel("Unit number")).toBeInViewport();
      await page.getByRole("button", { name: "The list" }).click();

      await page.context().setOffline(false);
      // As in the test above: no `online` fires for a document loaded offline.
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await expect(page.getByText("All visits sent")).toBeVisible();

      const door = (await (
        await adminApi.get(`/api/households/${SEED_LISTED_HOUSEHOLD}`)
      ).json()) as { visits: { sessionId: string; member: { name: string | null } }[] };
      expect(
        door.visits.filter((visit) => visit.sessionId === sessionId).map((v) => v.member.name),
      ).toEqual(["Alice Tan"]);
    } finally {
      await page.context().setOffline(false);
      await endActiveSession(adminApi);
    }
  });

  // On a sign-in of her own, as she signs out (#125).
  test("the next member to sign in on the phone sees nothing of the last one's", async ({
    ownMemberPage: page,
    adminApi,
    browserName,
  }) => {
    test.skip(browserName === "webkit", "Playwright WebKit offline emulation bypasses the worker");
    await ensureActiveSession(adminApi);
    await page.goto("/");
    await page.getByRole("link", { name: /Blk 123/ }).click();
    await expect(page.getByRole("button", { name: "Save and next" })).toBeVisible();
    // One of Alice's records sent, which leaves the phone with her (#130)...
    await page.getByLabel("Unit number").fill("#38-01");
    await page.getByRole("radio", { name: "Low" }).click();
    await page.getByRole("button", { name: "Save and next" }).click();
    await expect(page.getByText(/^Saved #38-01/)).toBeVisible();
    await expect
      .poll(async () => (await queuedRecords(page)).find((r) => r.unit === "#38-01")?.state)
      .toBe("synced");
    // ...and one not sent, which must outlive every clear to send when she is back (D-33-1).
    // On the context, which also sees what passes through the worker.
    await page.context().route("**/api/visits/sync", (route) => route.abort());
    await page.getByLabel("Unit number").fill("#38-02");
    await page.getByRole("radio", { name: "Low" }).click();
    await page.getByRole("button", { name: "Save and next" }).click();
    await expect(page.getByText(/^Saved #38-02 on this phone/)).toBeVisible();

    await expect.poll(() => savedCopyMember(page)).not.toBeNull();

    await page.goto("/account");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Sign out anyway" }).click();
    await expect(page).toHaveURL(/sign-in/);
    /* Not to the outing screen: that writes Ben's own copy over Alice's,
       which would pass this test even if nothing ever cleared hers. */
    await page.goto("/sign-in?callbackUrl=%2Faccount");
    await page.getByLabel("Email").fill(SEED_PARTNER);
    await page.getByLabel("Password").fill(SEED_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
    await controlled(page);
    await expect.poll(() => savedCopyMember(page)).toBeNull();

    const queued = (await queuedRecords(page)).map((r) => r.unit);
    expect(queued).toContain("#38-02");
    expect(queued).not.toContain("#38-01");

    await page.context().setOffline(true);
    await page.reload().catch(() => undefined);
    await expect(page.getByText(/Nothing is saved on this phone/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Alice");
    await expect(page.locator("body")).not.toContainText("Blk 123");
    await page.context().setOffline(false);
  });

  test("an ended outing is not shown stale after a reload", async ({ memberPage, adminApi }) => {
    await ensureActiveSession(adminApi);
    await memberPage.goto("/");
    await controlled(memberPage);
    await expect(memberPage.getByRole("link", { name: /Blk 123/ })).toBeVisible();

    await endActiveSession(adminApi);
    await memberPage.reload();

    await expect(memberPage.getByRole("link", { name: /Blk 123/ })).toBeHidden();
    // And the live-state endpoints were never put in the cache to begin with.
    const cached = await memberPage.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
      }
      return urls;
    });
    expect(
      cached.filter((url) => /\/api\/(sessions|follow-ups|history|households|visits)/.test(url)),
    ).toEqual([]);
    expect(cached.filter((url) => url.includes("/api/auth"))).toEqual([]);
  });

  test("the block list is cached, and forgotten on request", async ({ memberPage }) => {
    await memberPage.goto("/");
    await controlled(memberPage);

    await memberPage.evaluate(() => fetch("/api/blocks").then((r) => r.json()));
    await expect
      .poll(() =>
        memberPage.evaluate(
          async () => (await (await caches.open("api-reference-v1")).keys()).length,
        ),
      )
      .toBeGreaterThan(0);

    await memberPage.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      registration?.active?.postMessage({ type: "CLEAR_CACHES" });
    });
    await expect.poll(() => memberPage.evaluate(() => caches.has("api-reference-v1"))).toBe(false);
  });
});

test.describe("signing in and out with the worker active", () => {
  test("both still work, and no credentials land in a cache", async ({ page }) => {
    await page.goto("/sign-in");
    await controlled(page);

    await page.getByLabel("Email").fill(SEED_MEMBER);
    await page.getByLabel("Password").fill(SEED_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Active session" })).toBeVisible();

    // The real button, and state rather than timing: the redirect to /sign-in
    // only comes after the session cookie is gone.
    await page.goto("/account");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/sign-in/);
    await page.goto("/history");
    await expect(page).toHaveURL(/sign-in/);

    const cachedAuth = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
      }
      return urls.filter((url) => url.includes("/api/auth"));
    });
    expect(cachedAuth).toEqual([]);
  });
});

test.describe("phone layout", () => {
  test("no horizontal scroll on the main screens @wide", async ({ memberPage }) => {
    for (const path of ["/", "/history", "/follow-ups", "/account"]) {
      await memberPage.goto(path);
      await expect(memberPage.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await memberPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    }
  });

  /* iOS WebKit ignores min-height on a native select and drew the admin
     filters 26px tall, under the 44px rule (D-30-8); selects carry h-12.
     It draws a native date input content-box, 32px tall and past its cell
     (#245), which neither engine here does, so the date fields are checked
     for the cause too: no native appearance. */
  test("admin filters are at least 44px tall @wide", async ({ adminPage, adminApi }) => {
    await ensureActiveSession(adminApi);
    for (const [path, label] of [
      ["/admin/records", "Filter by block"],
      ["/admin/history?sessionId=00000000-0000-4000-8002-000000000001", "Filter by block"],
    ] as const) {
      await adminPage.goto(path);
      await expect(adminPage.getByLabel(label)).toBeVisible();
      const selects = await adminPage.locator("main select").all();
      expect(selects.length, `${path} has its filters`).toBeGreaterThan(2);
      for (const select of selects) {
        const id = await select.getAttribute("id");
        await expect
          .poll(async () => (await select.boundingBox())?.height ?? 0, {
            message: `${path} #${String(id)}`,
          })
          .toBeGreaterThanOrEqual(44);
      }
    }
    for (const [label, id] of [
      ["Recorded from", "history-from"],
      ["Recorded to", "history-to"],
    ] as const) {
      const date = adminPage.getByLabel(label);
      await expect(date, label).toHaveCSS("appearance", "none");
      const caption = adminPage.locator(`label[for="${id}"]`);
      await expect(caption, label).toBeVisible();
      /* An sr-only label is a 1x1 box, which toBeVisible accepts. */
      const captionBox = await caption.boundingBox();
      const dateBox = await date.boundingBox();
      expect(captionBox?.height ?? 0, label).toBeGreaterThanOrEqual(16);
      expect(captionBox?.width ?? 0, label).toBeGreaterThan(8);
      expect((captionBox?.y ?? 0) + (captionBox?.height ?? 0), label).toBeLessThanOrEqual(
        dateBox?.y ?? 0,
      );
      expect(dateBox?.height ?? 0, label).toBeGreaterThanOrEqual(44);
    }
    // The follow-up list has one select, and its own date fields.
    await adminPage.goto("/admin/follow-ups");
    const session = adminPage.locator("main select");
    await expect(session).toHaveCount(1);
    await expect
      .poll(async () => (await session.boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(44);
    for (const [label, id] of [
      ["Suggested or added from", "follow-ups-from"],
      ["Suggested or added to", "follow-ups-to"],
    ] as const) {
      const date = adminPage.getByLabel(label);
      await expect(date, label).toHaveCSS("appearance", "none");
      const captionBox = await adminPage.locator(`label[for="${id}"]`).boundingBox();
      const dateBox = await date.boundingBox();
      expect(captionBox?.height ?? 0, label).toBeGreaterThanOrEqual(16);
      expect((captionBox?.y ?? 0) + (captionBox?.height ?? 0), label).toBeLessThanOrEqual(
        dateBox?.y ?? 0,
      );
      expect(dateBox?.height ?? 0, label).toBeGreaterThanOrEqual(44);
    }
    await endActiveSession(adminApi);
  });

  test("nav tap targets are at least 44px @wide", async ({ memberPage }) => {
    await memberPage.goto("/");
    const links = memberPage.getByRole("navigation", { name: "Primary" }).getByRole("link");
    for (const link of await links.all()) {
      const box = await link.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe("the install banner", () => {
  test("never covers the last item or a docked Save, and stays off the recording screen", async ({
    memberPage,
    adminApi,
  }) => {
    const banner = memberPage.getByRole("region", { name: "Install the app" });

    await memberPage.goto("/history");
    await expect(memberPage.getByRole("heading", { level: 1 })).toBeVisible();
    await offerInstall(memberPage);
    await expect(banner).toBeVisible();
    await expect(banner).toHaveCSS("position", "fixed");

    /* Scrolled and measured together, and polled: the page keeps growing
       after the heading shows (the list loads, the reservation is applied),
       and a scroll issued before that stops short of the real bottom. That
       was the whole of the WebKit flake - the reservation was always right.
       A banner that really covers the last item stays negative until the
       timeout, so this cannot pass a genuine overlap. */
    await expect
      .poll(
        () =>
          memberPage.evaluate(() => {
            window.scrollTo(0, document.body.scrollHeight);
            const banner = document.querySelector('section[aria-label="Install the app"]');
            // The banner is rendered in main too, so it is not the last item.
            const items = [...(document.querySelector("main")?.children ?? [])].filter(
              (item) => item !== banner,
            );
            const last = items.at(-1);
            return banner && last
              ? banner.getBoundingClientRect().top - last.getBoundingClientRect().bottom
              : null;
          }),
        { message: "the banner covers the last item" },
      )
      .toBeGreaterThanOrEqual(0);

    // The seeded pages are short, so also check the room itself: the
    // content's bottom padding must clear the nav and the whole banner.
    const room = await memberPage.evaluate(() => {
      const main = document.querySelector("main");
      const banner = document.querySelector('section[aria-label="Install the app"]');
      const nav = document.querySelector("nav[aria-label=Primary]");
      return main && banner && nav
        ? parseFloat(getComputedStyle(main).paddingBottom) -
            (banner.getBoundingClientRect().height + nav.getBoundingClientRect().height)
        : null;
    });
    expect(room, "no room reserved for the banner").toBeGreaterThanOrEqual(0);

    /* A screen with a docked Save keeps the banner in the page, after
       everything: floating, it would sit on the Save once that is pinned. */
    await memberPage.goto("/account");
    await expect(memberPage.getByRole("heading", { level: 1 })).toBeVisible();
    await offerInstall(memberPage);
    await expect(banner).toBeVisible();
    await expect(banner).toHaveCSS("position", "static");
    expect(
      await memberPage.evaluate(() =>
        document.documentElement.style.getPropertyValue("--banner-bottom"),
      ),
      "room reserved for a banner that is in the page",
    ).toBe("");

    await ensureActiveSession(adminApi);
    await memberPage.goto("/");
    await memberPage.getByRole("link", { name: /Blk 123/ }).click();
    await expect(memberPage.getByRole("button", { name: "Save and next" })).toBeVisible();
    await offerInstall(memberPage);
    await expect(memberPage.getByRole("region", { name: "Install the app" })).toBeHidden();
    await endActiveSession(adminApi);
  });
});
