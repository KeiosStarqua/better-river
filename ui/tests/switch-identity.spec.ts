import { test, expect } from "@playwright/test";
import { openRoomWithComposer, panicsOf } from "./example-room";
import { callRiverTest } from "./river-test";

// Switch identity lists the room's current identity and every other identity
// the device has for it (identities are per room, not per account).

const dialog = (page: import("@playwright/test").Page) => page.locator("#switch-identity-modal");

test.describe("Switch identity", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("shows the current identity, explains an empty list, and can open Import identity", async ({ page }) => {
    const panics = panicsOf(page);
    await openRoomWithComposer(page);
    const opener = page.getByTestId("switch-identity-button");
    await expect(opener).toHaveText("Switch identity");
    await opener.focus();
    await page.keyboard.press("Enter");

    await expect(dialog(page).getByRole("heading", { name: "Switch identity", exact: true })).toBeVisible();
    const current = dialog(page).locator('[data-testid^="identity-row-"][data-current="true"]');
    await expect(current).toHaveCount(1);
    await expect(current).toContainText("Current");
    await expect(dialog(page)).toContainText("Choose who you post as in Your Private Room.");

    await expect(dialog(page).getByTestId("identity-switcher-empty")).toBeVisible();
    await expect(dialog(page).getByTestId("identity-switcher-empty")).toContainText(
      "Your current identity stays saved, so you can switch back."
    );
    await expect(dialog(page).getByTestId("identity-switcher-create")).toBeVisible();

    // Escape closes and returns focus to the control that opened the dialog.
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(opener).toBeFocused();

    await opener.click();
    await dialog(page).getByTestId("identity-switcher-import").click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator("#import-identity-modal")).toBeVisible();
    expect(panics).toEqual([]);
  });

  test("lists a saved alternate identity and keeps the current one first", async ({ page }) => {
    const panics = panicsOf(page);
    await openRoomWithComposer(page);
    await callRiverTest(page, "seedAlternateIdentity", "Earlier Me");
    await page.getByTestId("switch-identity-button").click();

    await expect(dialog(page).getByTestId("identity-switcher-empty")).toHaveCount(0);
    const rows = dialog(page).locator('[data-testid^="identity-row-"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAttribute("data-current", "true");
    await expect(rows.nth(0)).toContainText("Current");

    const alternate = rows.nth(1);
    await expect(alternate).toHaveAttribute("data-current", "false");
    await expect(alternate).toContainText("Earlier Me");
    await expect(alternate).toContainText("Switch");
    await expect(alternate).not.toContainText("Not a member");
    await expect(alternate).toHaveAccessibleName("Switch to Earlier Me");
    expect(panics).toEqual([]);
  });

  test("marks a saved identity that is no longer in the room", async ({ page }) => {
    const panics = panicsOf(page);
    await openRoomWithComposer(page);
    // The example member is not the owner of this room, so the seeded copy is
    // not added to its member list.
    await page.getByTestId("room-list").getByRole("button", { name: "Team Chat Room" }).click();
    await expect(page.getByTestId("message-composer")).toBeVisible({ timeout: 5_000 });
    await callRiverTest(page, "seedAlternateIdentity", "Former Member");
    await page.getByTestId("switch-identity-button").click();

    const rows = dialog(page).locator('[data-testid^="identity-row-"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("Former Member");
    await expect(rows.nth(1)).toContainText("Not a member");
    await expect(rows.nth(1)).toHaveAccessibleName("Switch to Former Member (not a member)");
    expect(panics).toEqual([]);
  });

  test("creates a new identity in the room and keeps the old one to switch back", async ({ page }) => {
    const panics = panicsOf(page);
    await openRoomWithComposer(page);
    await page.getByTestId("switch-identity-button").click();
    const current = dialog(page).locator('[data-testid^="identity-row-"][data-current="true"]');
    const beforeTestId = await current.getAttribute("data-testid");

    await dialog(page).getByTestId("identity-switcher-create").click();

    await expect(dialog(page).getByTestId("identity-switcher-notice")).toContainText(
      "You're now using"
    );
    const rows = dialog(page).locator('[data-testid^="identity-row-"]');
    await expect(rows).toHaveCount(2);
    await expect(current).toHaveCount(1);
    expect(await current.getAttribute("data-testid")).not.toBe(beforeTestId);
    await expect(current).toContainText("Current");
    await expect(rows.nth(1)).toContainText("Switch");

    // Rename the new identity from the dialog; the current name updates at once.
    await dialog(page).getByTestId("identity-rename-start").click();
    const renameInput = dialog(page).getByTestId("identity-rename-input");
    await expect(renameInput).toBeFocused();
    await renameInput.fill("Second Me");
    await renameInput.press("Enter");
    await expect(current).toContainText("Second Me");
    await expect(dialog(page).getByTestId("identity-switcher-notice")).toContainText(
      "Renamed to Second Me."
    );
    expect(panics).toEqual([]);
  });

  test("refuses an identity name another member uses and keeps editing open", async ({ page }) => {
    const panics = panicsOf(page);
    await openRoomWithComposer(page);
    await callRiverTest(page, "seedAlternateIdentity", "Earlier Me");
    await page.getByTestId("switch-identity-button").click();

    const current = dialog(page).locator('[data-testid^="identity-row-"][data-current="true"]');
    await expect(current).not.toContainText("Earlier Me");
    await dialog(page).getByTestId("identity-rename-start").click();
    const renameInput = dialog(page).getByTestId("identity-rename-input");
    await renameInput.fill("Earlier Me");
    await renameInput.press("Enter");

    await expect(dialog(page).getByTestId("identity-rename-error")).toContainText(
      "already uses this name"
    );
    await expect(renameInput).toBeVisible();
    await renameInput.press("Escape");
    await expect(dialog(page).getByTestId("identity-rename-input")).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    expect(panics).toEqual([]);
  });
});

test.describe("Switch identity on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("opens from the Members view and fits the screen", async ({ page }) => {
    const panics = panicsOf(page);
    await openRoomWithComposer(page);
    await page.getByTestId("header-members-button").click();
    await page.getByTestId("switch-identity-button").click();
    await expect(dialog(page)).toBeVisible();
    const box = await dialog(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    await page.getByTestId("identity-switcher-close").click();
    await expect(dialog(page)).toHaveCount(0);
    expect(panics).toEqual([]);
  });
});
