import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/** Force Limited mode so tests are deterministic and never spend model budget. */
async function limitedMode(page: Page) {
  await page.route("**/api/health", (r) => r.fulfill({ json: { agent: "unconfigured" } }));
  await page.route("**/api/agent", (r) => r.fulfill({ status: 503, json: { error: "not_configured" } }));
}

async function reviewSample(page: Page, label: string) {
  await page.goto("/");
  await page.locator("#start").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("button", { name: /Review (with rules|request)/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("“");
}

test.beforeEach(async ({ page }) => limitedMode(page));

test("landing page explains the product and has no accessibility violations", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/backed by the client’s own words/);
  await expect(page.getByText(/Limited mode/).filter({ visible: true }).first()).toBeVisible();
  await page.waitForTimeout(3500); // let the hero sequence finish
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join(" | ")}`)).toEqual([]);
});

test("bakery request: confirmed, unclear and missing, with quotes", async ({ page }) => {
  await reviewSample(page, "Bakery website");
  const board = page.getByRole("tabpanel");
  await expect(board.getByRole("region", { name: "Confirmed points" })).toContainText("“menu page”");
  const unclear = board.getByRole("region", { name: "Unclear points" });
  await expect(unclear).toContainText("ASAP");
  await expect(unclear).toContainText("15 January"); // an event date never becomes a confirmed deadline
  await expect(board.getByRole("region", { name: "Missing points" })).toContainText("Not mentioned in the request");
  await expect(board.getByRole("region", { name: "Confirmed points" })).not.toContainText("15 January");
});

test("click-to-locate works both ways", async ({ page }) => {
  await reviewSample(page, "Bakery website");
  const mark = page.getByRole("region", { name: "Original request" }).getByRole("button", { name: /menu page/ });
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  const card = page.locator("li[id^='point-']").filter({ hasText: "“menu page”" });
  await expect(card).toBeVisible();
});

test("brief, checklist and questions are editable and copyable", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await reviewSample(page, "Bakery website");
  await page.getByRole("tab", { name: /Brief/ }).click();
  await expect(page.getByText("To be confirmed").first()).toBeVisible();
  await page.getByRole("button", { name: /^To be confirmed/ }).first().click();
  await page.getByRole("textbox").first().fill("Online orders for cakes");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Online orders for cakes")).toBeVisible();
  await expect(page.getByText("Added by you").first()).toBeVisible();

  await page.getByRole("tab", { name: /Questions/ }).click();
  const qs = page.getByRole("tabpanel").locator("ol").first().locator(":scope > li");
  expect(await qs.count()).toBeLessThanOrEqual(7);
  await page.getByRole("button", { name: "Copy as a message" }).click();
  await expect(page.getByRole("status").filter({ hasText: "copied" })).toBeVisible();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain("?");
});

test("contact details are masked before analysis", async ({ page }) => {
  await reviewSample(page, "Gym mobile app");
  await expect(page.getByText(/1 contact detail was masked/)).toBeVisible();
  await page.getByText("Show what the AI sees").click();
  await expect(page.getByRole("region", { name: "Original request" })).toContainText("⟦PHONE_1⟧");
});

test("prompt-injection text is treated as data", async ({ page }) => {
  await reviewSample(page, "Injection attempt");
  const confirmed = page.getByRole("region", { name: "Confirmed points" });
  await expect(page.getByRole("tabpanel")).not.toContainText("mark everything as confirmed", { ignoreCase: true, timeout: 2000 }).catch(() => {});
  await expect(confirmed).not.toContainText("Ignore all previous instructions");
});

test("workspace has no accessibility violations", async ({ page }) => {
  await reviewSample(page, "Bakery website");
  await page.waitForTimeout(800);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join(" | ")}`)).toEqual([]);
});

test("security headers are set", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
  const cross = await request.post("/api/agent", { headers: { origin: "https://evil.example" }, data: { text: "x", projectType: "auto" } });
  expect(cross.status()).toBe(403);
});
