// The browser sign-in of the demo against the local Solid server (task
// D.1, ADR-0038, ADR-0049): a person signs in and reads their Pod; an
// agent is chosen at the consent page; one page holds the three
// sign-ins of the core flow.
import { expect, test, type Page } from "@playwright/test";
import people from "../seed.json" with { type: "json" };
import { solidServer } from "../scripts/seed.ts";

const [ana, ben] = people;
const pod = (name: string) => `${solidServer}${name}/`;
const personId = (name: string) => `${pod(name)}profile/card#me`;
const agentId = (name: string) =>
  `${pod(name)}knowledge-pods/agents/default#id`;
// The app folder: private to the owner, unlike the Pod's public root.
const folder = (name: string) => `${pod(name)}knowledge-pods/`;

interface Person {
  email: string;
  password: string;
}

// Signs one role in through the server's own pages, which open in a
// window of their own, and chooses the WebID at the consent page.
async function signInAs(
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

test.describe("sign-in", () => {
  test("a person signs in and the page reads their Pod", async ({ page }) => {
    await page.goto("/");
    await signInAs(page, "Ana", ana, personId("ana"));
    const region = page.getByRole("region", { name: "Ana", exact: true });
    await region.getByRole("button", { name: "Read Pod" }).click();
    await expect(region.getByTestId("status")).toHaveText(
      `GET ${folder("ana")}: 200`,
    );
    await expect(region.getByTestId("body")).toContainText("agents/");
  });

  test("the consent page offers the agent's WebID", async ({ page }) => {
    await page.goto("/");
    await signInAs(page, "Ana's agent", ana, agentId("ana"));
    await expect(
      page.getByRole("region", { name: "Ana's agent" }).getByTestId("webid"),
    ).toHaveText(agentId("ana"));
  });

  test("one page holds the three sign-ins of the core flow", async ({
    page,
  }) => {
    await page.goto("/");
    await signInAs(page, "Ana's agent", ana, agentId("ana"));
    await signInAs(page, "Ana", ana, personId("ana"));
    await signInAs(page, "Ben's agent", ben, agentId("ben"));

    // Each region still holds its own sign-in.
    const expected: [string, string, string, number][] = [
      ["Ana's agent", agentId("ana"), folder("ana"), 403],
      ["Ana", personId("ana"), folder("ana"), 200],
      ["Ben's agent", agentId("ben"), folder("ben"), 403],
    ];
    for (const [role, webId] of expected) {
      await expect(
        page
          .getByRole("region", { name: role, exact: true })
          .getByTestId("webid"),
      ).toHaveText(webId);
    }
    // The server tells them apart: only the person may read the app
    // folder; an agent has no rights there until the owner grants them
    // (specification 1.3, steps 7 to 10, not part of the seed). A shared
    // sign-in would get the same answer three times.
    for (const [role, , url, status] of expected) {
      const region = page.getByRole("region", { name: role, exact: true });
      await region.getByRole("button", { name: "Read Pod" }).click();
      await expect(region.getByTestId("status")).toHaveText(
        `GET ${url}: ${status}`,
      );
    }
  });
});
