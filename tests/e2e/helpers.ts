import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_DB_PORT } from "../../playwright.config";

/** For states a test cannot wait for, such as booking having closed. */
export async function runSql(query: string, params: unknown[] = []) {
  const client = new Client({ connectionString: `postgres://postgres:postgres@127.0.0.1:${E2E_DB_PORT}/ptm` });
  await client.connect();
  try {
    return (await client.query(query, params)).rows;
  } finally {
    await client.end();
  }
}

/** Automated accessibility scan (WCAG 2.1 A and AA). */
export async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

export async function signInParent(page: Page, phone: string) {
  await page.goto("/");
  await page.getByLabel("Your mobile number").fill(phone);
  await page.getByRole("button", { name: /Find my child/ }).click();
  await page.waitForURL("**/my");
  await expect(page.getByRole("heading", { name: "Your children" })).toBeVisible();
}

/** The card for one child within the December meeting. */
export function childCard(page: Page, name: string) {
  return page.getByLabel("December PTM").locator("article", { has: page.getByRole("heading", { name }) });
}

export async function pickSlot(page: Page, name: string, time: string, confirm: RegExp = /Yes, book it/) {
  const card = childCard(page, name);
  const choose = card.getByRole("button", { name: /Choose a time/ });
  if (await choose.isVisible()) await choose.click();
  await card.getByRole("button", { name: new RegExp(`^${time}`) }).click();
  await page.getByRole("button", { name: confirm }).click();
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

/** Our own alert boxes (Next.js adds a hidden route announcer that is also role=alert). */
export function alertBox(scope: Page | import("@playwright/test").Locator) {
  return scope.locator('[role="alert"]:not(#__next-route-announcer__)');
}
