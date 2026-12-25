import { expect, test } from "@playwright/test";
import { teacherLinkToken } from "../../src/lib/links";
import { E2E_SECRET } from "../../playwright.config";
import { alertBox, expectAccessible, expectNoSidewaysScroll } from "./helpers";

const ADMIN_PASSWORD = "e2e-password-123";

async function signInAdmin(page: import("@playwright/test").Page) {
  await page.goto("/admin");
  await page.waitForURL("**/admin/login");
  await page.getByLabel("Username").fill("office");
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

test("the admin area is closed to visitors", async ({ page, request }) => {
  await page.goto("/admin/meetings");
  await page.waitForURL("**/admin/login");
  await page.getByLabel("Username").fill("office");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(alertBox(page)).toContainText("Wrong username or password");
  const csv = await request.get("/admin/meetings/anything/export");
  expect(csv.status()).toBe(401);
});

test("the office creates and publishes a meeting, books for a parent, and prints", async ({ page }) => {
  await signInAdmin(page);
  await page.goto("/admin/meetings/new");
  await page.getByLabel("Title", { exact: true }).fill("January PTM");
  const date = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Meeting date").fill(date);
  await page.getByLabel("First slot starts").fill("09:00");
  await page.getByLabel("Last slot ends by").fill("09:20");
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  // Two slots for three Nursery A children: the page says so before publishing.
  await expect(page.getByText(/3 children but only 2 slots/)).toBeVisible();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Published. Share the parent link")).toBeVisible();
  await expect(page.getByLabel("Parent link")).toHaveValue(/\/m\/ptm-/);

  await page.getByRole("link", { name: /free — book or block/ }).first().click();
  await page.getByLabel("Book for a child").selectOption({ label: "Zoya Khan (Nursery A)" });
  await page.getByRole("button", { name: "Book this time" }).click();
  await expect(page.getByText(/Booked\. Ref/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Zoya Khan" }).first()).toBeVisible();
  await expectNoSidewaysScroll(page);

  // Cancelling asks who wanted it, offers a message for the parent, and can be undone.
  const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Cancel", exact: true }) });
  await row.getByRole("link", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("Who asked?")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectAccessible(page);
  await page.getByLabel("The parent asked").check();
  await page.getByRole("button", { name: "Cancel this booking" }).click();
  await expect(page.getByText("Booking cancelled")).toBeVisible();
  await expect(page.getByText(/as you asked, Zoya's January PTM time/)).toBeVisible();
  await expect(page.getByText("Needs a new time")).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Undo cancellation" }).click();
  await expect(page.getByText("Booking put back at the same time.")).toBeVisible();

  // Moving also offers the message, with the new time.
  await row.getByRole("link", { name: "Move" }).click();
  await page.getByLabel(/Move Zoya Khan to/).selectOption({ index: 1 });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("Booking moved.")).toBeVisible();
  await expect(page.getByText(/is now .*9:10 am/)).toBeVisible();

  await row.getByRole("link", { name: "Cancel", exact: true }).click();
  await page.getByLabel(/The school needs to/).check();
  await page.getByLabel(/Reason/).fill("Teacher leaves early");
  await page.getByRole("button", { name: "Cancel this booking" }).click();
  await expect(page.getByText(/Reason: Teacher leaves early/)).toBeVisible();
  await expect(page.getByText("Needs a new time")).toBeVisible();
  const recent = page.locator("details").filter({ hasText: "Recent changes" });
  await recent.locator("summary").click();
  await expect(recent).toContainText("moved from 9:00 am to 9:10 am");
  await expect(recent.getByRole("button", { name: "Put back Zoya Khan's booking" })).toHaveCount(1);
  await expectNoSidewaysScroll(page);
  await expectAccessible(page);

  await page.getByRole("link", { name: "Print sheets" }).click();
  await expect(page.getByRole("heading", { name: /January PTM/ }).first()).toBeVisible();
  await expect(page.getByText("Ms. Kaur").first()).toBeVisible();

  const id = new URL(page.url()).pathname.split("/")[3];
  const csv = await page.request.get(`/admin/meetings/${id}/export`);
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("Teacher,Date,Time,Status");
});

test("a teacher's private link shows only their slots, without phone numbers, and marks attendance", async ({ page }) => {
  const link = `/t/${teacherLinkToken(E2E_SECRET, "teach2", 1)}`;
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Ms. Sharma" })).toBeVisible();
  const today = page.getByLabel(/Today PTM/);
  await expect(today.getByText("Noor Gill")).toBeVisible();
  await expect(page.getByText(/9000000004|90000 00004/)).toHaveCount(0);
  await expect(page.getByText("Kabir")).toHaveCount(0); // another teacher's class

  await today.getByRole("button", { name: /^Came$/ }).click();
  await expect(today.getByRole("button", { name: /^Came$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(today.getByText(/1 came/)).toBeVisible();
  await expectNoSidewaysScroll(page);

  // On a small phone the buttons must not squeeze the child's name into "N…".
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await today.getByText("Noor Gill").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // A tampered link, and a link for a later version, do not work.
  await page.goto(link.slice(0, -2) + "zz");
  await expect(page.getByText("This link does not work")).toBeVisible();
  await page.goto(`/t/${teacherLinkToken(E2E_SECRET, "teach2", 2)}`);
  await expect(page.getByText("This link does not work")).toBeVisible();
});
