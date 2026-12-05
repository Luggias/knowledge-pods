// Signing a role of the demo in through the server's own pages, for the
// browser tests (ADR-0049).
import { expect, type Page } from "@playwright/test";

export interface Person {
  email: string;
  password: string;
}

// Signs one role in through the server's own pages, which open in a
// window of their own, and chooses the WebID at the consent page.
export async function signInAs(
  page: Page,
  role: string,
  person: Person,
  webId: string,
): Promise<void> {
  const region = page.getByRole("region", { name: role, exact: true });
  const opened = page.waitForEvent("popup");
  await region.getByRole("button", { name: "Sign in" }).click();
  const popup = await opened;

  // The server remembers the last account in this browser: switch when
  // it is another one, sign in when none is signed in.
  const choice = popup.getByLabel(webId, { exact: true });
  const email = popup.getByLabel("Email");
  const listed = popup.locator("#webIdList input").first();
  await expect(email.or(listed)).toBeVisible();
  if ((await listed.isVisible()) && !(await choice.isVisible())) {
    await popup
      .getByRole("button", { name: "Use a different account" })
      .click();
    await expect(email).toBeVisible();
  }
  if (await email.isVisible()) {
    await email.fill(person.email);
    await popup.getByLabel("Password").fill(person.password);
    await popup.getByRole("button", { name: "Log in" }).click();
  }

  // The consent page lists every WebID linked to the account.
  await choice.check();
  const closed = popup.waitForEvent("close");
  await popup.getByRole("button", { name: "Authorize" }).click();
  await closed;
  await expect(region.getByTestId("webid")).toHaveText(webId);
}

export const region = (page: Page, role: string) =>
  page.getByRole("region", { name: role, exact: true });

/** The bar that holds the sign-ins, apart from the stage. */
export const signIns = (page: Page) =>
  page.getByRole("group", { name: "Sign-ins", exact: true });
