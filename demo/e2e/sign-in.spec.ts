// The browser sign-in of the demo against the local Solid server (task
// D.1, ADR-0038, ADR-0049): a person signs in and reads their Pod; an
// agent is chosen at the consent page; one page holds the three
// sign-ins of the core flow.
import { expect, test, type Page } from "@playwright/test";
import people from "../seed.json" with { type: "json" };
import { solidServer } from "../scripts/seed.ts";

const [julia, jonas] = people;
const pod = (name: string) => `${solidServer}${name}/`;
const personId = (name: string) => `${pod(name)}profile/card#me`;
const agentDocument = (name: string) =>
  `${pod(name)}knowledge-pods/agents/default`;
const agentId = (name: string) => `${agentDocument(name)}#id`;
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

const region = (page: Page, role: string) =>
  page.getByRole("region", { name: role, exact: true });

test.describe("sign-in", () => {
  test("a person signs in and the page reads their Pod", async ({ page }) => {
    await page.goto("/");
    await signInAs(page, "Julia", julia, personId("julia"));
    const person = region(page, "Julia");
    await person.getByRole("button", { name: "Read Pod" }).click();
    await expect(person.getByTestId("status")).toHaveText([
      `GET ${folder("julia")}: 200`,
    ]);
    await expect(person.getByTestId("body").first()).toContainText("agents/");
  });

  test("an agent signs in with the WebID chosen at the consent page and reads its document", async ({
    page,
  }) => {
    await page.goto("/");
    await signInAs(page, "Julia's agent", julia, agentId("julia"));
    const agent = region(page, "Julia's agent");
    await expect(agent.getByTestId("webid")).toHaveText(agentId("julia"));
    await agent.getByRole("button", { name: "Read Pod" }).click();
    await expect(agent.getByTestId("status")).toHaveText([
      `GET ${agentDocument("julia")}: 200`,
      `GET ${folder("julia")}: 403`,
    ]);
    await expect(agent.getByTestId("body").first()).toContainText(
      personId("julia"),
    );
  });

  test("while one sign-in runs, the others cannot start", async ({ page }) => {
    await page.goto("/");
    const opened = page.waitForEvent("popup");
    await region(page, "Julia's agent")
      .getByRole("button", { name: "Sign in" })
      .click();
    const popup = await opened;
    for (const role of ["Julia", "Jonas's agent"]) {
      await expect(
        region(page, role).getByRole("button", { name: "Sign in" }),
      ).toBeDisabled();
    }
    await popup.close();
  });

  test("a sign-in refused at the consent page says so", async ({ page }) => {
    await page.goto("/");
    const opened = page.waitForEvent("popup");
    const agent = region(page, "Julia's agent");
    await agent.getByRole("button", { name: "Sign in" }).click();
    const popup = await opened;
    await popup.getByLabel("Email").fill(julia.email);
    await popup.getByLabel("Password").fill(julia.password);
    await popup.getByRole("button", { name: "Log in" }).click();
    await expect(
      popup.getByLabel(agentId("julia"), { exact: true }),
    ).toBeVisible();
    await popup.getByRole("button", { name: "Cancel" }).click();
    await expect(agent.getByRole("alert")).toContainText("access_denied");
    await expect(agent.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  test("a sign-in window closed by hand says so", async ({ page }) => {
    await page.goto("/");
    const opened = page.waitForEvent("popup");
    const agent = region(page, "Julia's agent");
    await agent.getByRole("button", { name: "Sign in" }).click();
    await (await opened).close();
    await expect(agent.getByRole("alert")).toContainText("closed");
    await expect(agent.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  test("an agent's panel refuses the person's WebID", async ({ page }) => {
    await page.goto("/");
    const opened = page.waitForEvent("popup");
    const agent = region(page, "Julia's agent");
    await agent.getByRole("button", { name: "Sign in" }).click();
    const popup = await opened;
    await popup.getByLabel("Email").fill(julia.email);
    await popup.getByLabel("Password").fill(julia.password);
    await popup.getByRole("button", { name: "Log in" }).click();
    // The wrong choice: the person, who holds acl:Control, in the panel
    // that must show the agent's reads (ADR-0038).
    await popup.getByLabel(personId("julia"), { exact: true }).check();
    await popup.getByRole("button", { name: "Authorize" }).click();
    await expect(agent.getByRole("alert")).toContainText(agentId("julia"));
    await expect(agent.getByTestId("webid")).toHaveCount(0);
    await expect(agent.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  test("one page holds the three sign-ins of the core flow", async ({
    page,
  }) => {
    await page.goto("/");
    await signInAs(page, "Julia's agent", julia, agentId("julia"));
    await signInAs(page, "Julia", julia, personId("julia"));
    await signInAs(page, "Jonas's agent", jonas, agentId("jonas"));

    // Each region still holds its own sign-in. The server tells them
    // apart: only the person may read the app folder; an agent has no
    // rights there until the owner grants them (specification 1.3,
    // steps 7 to 10, not part of the seed). A shared sign-in would get
    // the same answers in every region.
    const expected: [string, string, string[]][] = [
      [
        "Julia's agent",
        agentId("julia"),
        [`GET ${agentDocument("julia")}: 200`, `GET ${folder("julia")}: 403`],
      ],
      ["Julia", personId("julia"), [`GET ${folder("julia")}: 200`]],
      [
        "Jonas's agent",
        agentId("jonas"),
        [`GET ${agentDocument("jonas")}: 200`, `GET ${folder("jonas")}: 403`],
      ],
    ];
    for (const [role, webId] of expected) {
      await expect(region(page, role).getByTestId("webid")).toHaveText(webId);
    }
    for (const [role, , statuses] of expected) {
      await region(page, role)
        .getByRole("button", { name: "Read Pod" })
        .click();
      await expect(region(page, role).getByTestId("status")).toHaveText(
        statuses,
      );
    }
  });
});
