// SPDX-FileCopyrightText: 2026 LibreCode coop and contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const fixture = path.resolve("e2e/fixtures/mixed-pages.pdf");
const SAMPLE_URL = "https://mozilla.github.io/pdf.js/web/compressed.tracemonkey-pldi-09.pdf";

async function loadViewer(page: Page, height: string) {
  await page.route(SAMPLE_URL, route => route.fulfill({
    path: fixture,
    contentType: "application/pdf",
    headers: { "access-control-allow-origin": "*" },
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Load sample PDF" }).click();
  await expect(page.locator(".page-wrapper")).toHaveCount(5);
  await expect(page.getByTestId("current-page")).toHaveText("Document 1 · Page 1");
  await page.locator(".pdf-elements-root").evaluate(async (el, height) => {
    const instance = (el as any).__vueParentComponent;
    instance.props.height = height;
    instance.props.showThumbnails = true;
    await instance.proxy.$nextTick();
  }, height);
  await expect(page.locator(".pdf-thumbnail")).toHaveCount(5);
}

for (const height of ["300px", "auto"]) {
  test(`keeps the active thumbnail visible in a ${height} viewer`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await loadViewer(page, height);
    // A later page is outside the initially visible thumbnail area.
    await page.locator(".pdf-elements-root").evaluate(el => {
      (el as any).__vueParentComponent.proxy.goToPage(3);
    });
    const active = page.locator('.pdf-thumbnail[aria-current="page"]');
    await expect(active).toHaveAttribute("data-page-index", "3");
    await expect(page.getByTestId("current-page")).toHaveText("Document 1 · Page 4");
    await expect.poll(() => active.evaluate(el => {
      const root = el.closest(".pdf-elements-root")!.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return rect.top >= Math.max(root.top, 0) - 1
        && rect.bottom <= Math.min(root.bottom, window.innerHeight) + 1;
    })).toBe(true);
    // Thumbnail navigation must not shift the selected PDF page away.
    await expect(page.getByTestId("current-page")).toHaveText("Document 1 · Page 4");
    await page.locator('.pdf-thumbnail[data-page-index="2"]').click();
    await expect(page.getByTestId("current-page")).toHaveText("Document 1 · Page 3");
  });
}

test("keeps the sidebar within the window when the viewer is taller than the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await loadViewer(page, "1000px");
  const sidebar = page.locator(".thumbnails-sidebar");
  const root = page.locator(".pdf-elements-root");
  await expect.poll(() => root.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThan(0);
  await root.evaluate(el => (el as any).__vueParentComponent.proxy.goToPage(4));
  await expect(page.locator('.pdf-thumbnail[aria-current="page"]')).toHaveAttribute("data-page-index", "4");
  const withinWindow = () => sidebar.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.top >= -1 && rect.bottom <= window.innerHeight + 1;
  });
  await expect.poll(withinWindow).toBe(true);

  // The enclosing window may also scroll, clipping the top of the viewer.
  await root.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top + 100));
  await expect.poll(() => root.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(0);
  await expect.poll(withinWindow).toBe(true);
  await expect(page.getByTestId("current-page")).toHaveText("Document 1 · Page 5");
});
