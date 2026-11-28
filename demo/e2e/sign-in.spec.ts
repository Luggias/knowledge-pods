// The browser sign-in of the demo against the local Solid server (task
// D.1, ADR-0038, ADR-0049): a person signs in and reads their Pod; an
// agent is chosen at the consent page; one page holds the three
// sign-ins of the core flow, with Jonas's agent as the reader or, for
// the film run, Lea's (specification "Demo and interface design").
import { expect, test, type Page } from "@playwright/test";
import people from "../seed.json" with { type: "json" };
import { solidServer } from "../scripts/seed.ts";

const [richard, jonas, lea] = people;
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
    await signInAs(page, "Richard", richard, personId("richard"));
    const person = region(page, "Richard");
    await person.getByRole("button", { name: "Read Pod" }).click();
    await expect(person.getByTestId("status")).toHaveText([
      `GET ${folder("richard")}: 200`,
    ]);
    await expect(person.getByTestId("body").first()).toContainText("agents/");
  });

  test("an agent signs in with the WebID chosen at the consent page and reads its document", async ({
    page,
  }) => {
    await page.goto("/");
    await signInAs(page, "Richard's agent", richard, agentId("richard"));
    const agent = region(page, "Richard's agent");
    await expect(agent.getByTestId("webid")).toHaveText(agentId("richard"));
    await agent.getByRole("button", { name: "Read Pod" }).click();
    await expect(agent.getByTestId("status")).toHaveText([
      `GET ${agentDocument("richard")}: 200`,
      `GET ${folder("richard")}: 403`,
    ]);
    await expect(agent.getByTestId("body").first()).toContainText(
      personId("richard"),
    );
  });

  test("while one sign-in runs, the others cannot start", async ({ page }) => {
    await page.goto("/");
    const opened = page.waitForEvent("popup");
    await region(page, "Richard's agent")
      .getByRole("button", { name: "Sign in" })
      .click();
    const popup = await opened;
    for (const role of ["Richard", "Jonas's agent"]) {
      await expect(
        region(page, role).getByRole("button", { name: "Sign in" }),
      ).toBeDisabled();
    }
    await popup.close();
  });

  test("a sign-in refused at the consent page says so", async ({ page }) => {
    await page.goto("/");
    const opened = page.waitForEvent("popup");
    const agent = region(page, "Richard's agent");
    await agent.getByRole("button", { name: "Sign in" }).click();
    const popup = await opened;
    await popup.getByLabel("Email").fill(richard.email);
    await popup.getByLabel("Password").fill(richard.password);
    await popup.getByRole("button", { name: "Log in" }).click();
    await expect(
      popup.getByLabel(agentId("richard"), { exact: true }),
    ).toBeVisible();
    await popup.getByRole("button", { name: "Cancel" }).click();
    await expect(agent.getByRole("alert")).toContainText("access_denied");
    await expect(agent.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  test("a sign-in window closed by hand says so", async ({ page }) => {
    await page.goto("/");
    const opened = page.waitForEvent("popup");
    const agent = region(page, "Richard's agent");
    await agent.getByRole("button", { name: "Sign in" }).click();
    await (await opened).close();
    await expect(agent.getByRole("alert")).toContainText("closed");
    await expect(agent.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  test("an agent's panel refuses the person's WebID", async ({ page }) => {
    await page.goto("/");
    const opened = page.waitForEvent("popup");
    const agent = region(page, "Richard's agent");
    await agent.getByRole("button", { name: "Sign in" }).click();
    const popup = await opened;
    await popup.getByLabel("Email").fill(richard.email);
    await popup.getByLabel("Password").fill(richard.password);
    await popup.getByRole("button", { name: "Log in" }).click();
    // The wrong choice: the person, who holds acl:Control, in the panel
    // that must show the agent's reads (ADR-0038).
    await popup.getByLabel(personId("richard"), { exact: true }).check();
    await popup.getByRole("button", { name: "Authorize" }).click();
    await expect(agent.getByRole("alert")).toContainText(agentId("richard"));
    await expect(agent.getByTestId("webid")).toHaveCount(0);
    await expect(agent.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  test("the film run's reader panel refuses the person's WebID and stays the film run", async ({
    page,
  }) => {
    await page.goto("/?reader=lea");
    const opened = page.waitForEvent("popup");
    const agent = region(page, "Lea's agent");
    await agent.getByRole("button", { name: "Sign in" }).click();
    const popup = await opened;
    await popup.getByLabel("Email").fill(lea.email);
    await popup.getByLabel("Password").fill(lea.password);
    await popup.getByRole("button", { name: "Log in" }).click();
    await popup.getByLabel(personId("lea"), { exact: true }).check();
    await popup.getByRole("button", { name: "Authorize" }).click();
    await expect(agent.getByRole("alert")).toContainText(agentId("lea"));
    await expect(agent.getByTestId("webid")).toHaveCount(0);
    await expect(page).toHaveURL(/\/\?reader=lea$/);
  });

  test("the film run keeps its address through a sign-in, so a reload keeps Lea", async ({
    page,
  }) => {
    await page.goto("/?reader=lea");
    await signInAs(page, "Richard's agent", richard, agentId("richard"));
    await expect(page).toHaveURL(/\/\?reader=lea$/);
    await page.reload();
    await expect(region(page, "Lea's agent")).toBeVisible();
  });

  test("the film run's reader is found in any case and with spaces", async ({
    page,
  }) => {
    await page.goto("/?reader=%20Lea%20");
    await expect(page.getByRole("region")).toHaveCount(3);
    await expect(region(page, "Lea's agent")).toBeVisible();
  });

  test("any other reader keeps Jonas", async ({ page }) => {
    await page.goto("/?reader=x");
    await expect(page.getByRole("region")).toHaveCount(3);
    await expect(region(page, "Jonas's agent")).toBeVisible();
  });

  const readers = [
    { name: "Jonas", person: jonas, pod: "jonas", path: "/" },
    { name: "Lea", person: lea, pod: "lea", path: "/?reader=lea" },
  ];
  for (const reader of readers) {
    test(`one page holds the three sign-ins of the core flow, with ${reader.name}'s agent as the reader`, async ({
      page,
    }) => {
      await page.goto(reader.path);
      // Never more than three sign-ins on the page (ADR-0038).
      await expect(page.getByRole("region")).toHaveCount(3);
      const readerRole = `${reader.name}'s agent`;
      await signInAs(page, "Richard's agent", richard, agentId("richard"));
      await signInAs(page, "Richard", richard, personId("richard"));
      await signInAs(page, readerRole, reader.person, agentId(reader.pod));

      // Each region still holds its own sign-in. The server tells them
      // apart: only the person may read the app folder; an agent has no
      // rights there until the owner grants them (specification 1.3,
      // steps 7 to 10, not part of the seed). A shared sign-in would get
      // the same answers in every region.
      const expected: [string, string, string[]][] = [
        [
          "Richard's agent",
          agentId("richard"),
          [
            `GET ${agentDocument("richard")}: 200`,
            `GET ${folder("richard")}: 403`,
          ],
        ],
        ["Richard", personId("richard"), [`GET ${folder("richard")}: 200`]],
        [
          readerRole,
          agentId(reader.pod),
          [
            `GET ${agentDocument(reader.pod)}: 200`,
            `GET ${folder(reader.pod)}: 403`,
          ],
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
  }
});
