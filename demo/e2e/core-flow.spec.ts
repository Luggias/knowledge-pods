// The core flow live in the demo (task D.2, ADR-0038, ADR-0051): Richard's
// agent remembers through the adapter, Richard shares Product with Jonas
// with the review before the first reader as a sheet (ADR-0050), and
// Jonas's agent recalls from Richard's Pod. Two runs: the story on the
// placeholder, which the demo runs on until task 5.2, and the story the
// specification "Demo and interface design" tells, with the prepared
// memories classified by a stand-in for the model.
import { expect, test, type Page } from "@playwright/test";
import people from "../seed.json" with { type: "json" };
import { solidServer } from "../scripts/seed.ts";
import { prepare, store, storedItems } from "../scripts/prepare.ts";
import { signInAs } from "./signing-in.ts";
import { storyClassification } from "./story-classifier.ts";

const [richard, jonas] = people;
const personId = (name: string) => `${solidServer}${name}/profile/card#me`;
const agentId = (name: string) =>
  `${solidServer}${name}/knowledge-pods/agents/default#id`;

const deploy = "Our nightly deploy runs at 02:00";
const handover = "Jonas takes over the backend from Monday";
const sarah = "Pilot customer Sarah finds our pricing page confusing";

const pod = (page: Page) => page.getByRole("region", { name: "Richard's Pod" });
const row = (page: Page, topic: string) =>
  pod(page).getByRole("group", { name: topic, exact: true });

async function shareProductWithJonas(page: Page): Promise<void> {
  await row(page, "Product")
    .getByRole("button", { name: "Share Product with…" })
    .click();
  const popover = page.getByRole("dialog", { name: "Share Product with…" });
  await popover.getByRole("radio", { name: "Jonas Gruber" }).check();
  await popover.getByRole("button", { name: "Share" }).click();
}

async function ask(page: Page, question: string): Promise<void> {
  const chat = page.getByRole("region", { name: "Chat of Jonas's agent" });
  await chat.getByRole("textbox", { name: "Message" }).fill(question);
  await chat.getByRole("button", { name: "Send" }).click();
}

test.describe("core flow", () => {
  // Three sign-ins, the Pods prepared and every step of the story.
  test.setTimeout(180_000);

  test("the story on the placeholder: what is held back stays with Richard", async ({
    page,
  }) => {
    await prepare();
    await page.goto("/");
    await signInAs(page, "Richard's agent", richard, agentId("richard"));
    await signInAs(page, "Richard", richard, personId("richard"));
    await signInAs(page, "Jonas's agent", jonas, agentId("jonas"));

    // The chat says that it stands in for a harness (ADR-0051).
    await expect(
      page.getByText("The chats stand in for any agent harness"),
    ).toBeVisible();
    // The memory server says that no model classifies.
    await expect(page.getByText("Classification: placeholder.")).toBeVisible();

    // Steps 1 and 2: the message goes to `remember`; the reply comes from
    // its result.
    const chat = page.getByRole("region", { name: "Chat of Richard's agent" });
    await chat
      .getByRole("textbox", { name: "Message" })
      .fill(`Remember: ${deploy.toLowerCase()}.`);
    await chat.getByRole("button", { name: "Send" }).click();
    await expect(
      chat.getByText(/^Held back: no topic could be chosen/),
    ).toBeVisible();
    // Step 3: with the two prepared ones, three wait in "Held back".
    await expect(row(page, "Held back").getByRole("listitem")).toHaveCount(3);

    // Step 4: nothing in Product needs a review; Jonas gets access.
    await shareProductWithJonas(page);
    const sheet = page.getByRole("dialog", {
      name: "Share Product with Jonas",
    });
    await expect(
      sheet.getByText("Nothing in Product needs a review"),
    ).toBeVisible();
    await expect(sheet.getByText("Jonas can read Product")).toBeVisible();
    await expect(
      row(page, "Product").getByRole("img", { name: "Jonas Gruber" }),
    ).toBeVisible();

    // Richard closes the sheet, which covers Jonas's side.
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();

    // Step 7: the request reaches Richard's Pod and comes back empty.
    await ask(page, "How do we deploy?");
    const context = page.getByRole("region", {
      name: "Context of Jonas's agent",
    });
    await expect(context.getByText("Nothing in Product yet")).toBeVisible();
  });

  test("the story: Richard reviews, includes one, keeps one private, and Jonas reads what was included", async ({
    page,
  }) => {
    // Step 3, and the memory of steps 1 and 2 stored as the model would.
    await prepare({ classification: storyClassification });
    await store(deploy, storyClassification);

    await page.goto("/");
    await signInAs(page, "Richard", richard, personId("richard"));
    await signInAs(page, "Jonas's agent", jonas, agentId("jonas"));
    await expect(row(page, "Product").getByRole("listitem")).toHaveCount(3);

    // Step 4: the review lists the two about another person; the deploy
    // needs none.
    await shareProductWithJonas(page);
    const sheet = page.getByRole("dialog", {
      name: "Share Product with Jonas",
    });
    const item = (content: string) =>
      sheet.getByRole("listitem").filter({ hasText: content });
    await expect(item(deploy)).toContainText("no review needed");
    for (const content of [handover, sarah])
      await expect(item(content)).toContainText("about another person");

    // While the review waits for Richard, no second share starts.
    for (const topic of ["Product", "Investors"])
      await expect(
        row(page, topic).getByRole("button", { name: `Share ${topic} with…` }),
      ).toBeDisabled();

    // Step 5: one included, one kept private.
    await item(handover).getByRole("button", { name: "Include" }).click();
    await item(sarah).getByRole("button", { name: "Keep private" }).click();

    // Step 6: Jonas can read Product; what he reads has its eye, Sarah's
    // memory its lock.
    await expect(sheet.getByText("Jonas can read Product")).toBeVisible();
    const product = row(page, "Product");
    await expect(
      product.getByRole("img", { name: "Jonas Gruber" }),
    ).toBeVisible();
    await expect(
      product.getByRole("listitem", { name: `${sarah}, only you` }),
    ).toBeVisible();
    for (const content of [deploy, handover])
      await expect(
        product.getByRole("listitem", {
          name: `${content}, others can read it`,
        }),
      ).toBeVisible();

    // Richard closes the sheet, which covers Jonas's side.
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();

    // Step 7: Jonas's agent gets the two readable memories, from Richard.
    await ask(page, "How do we deploy?");
    const context = page.getByRole("region", {
      name: "Context of Jonas's agent",
    });
    await expect(context.getByRole("listitem")).toHaveCount(2);
    for (const content of [deploy, handover])
      await expect(
        context.getByRole("listitem").filter({ hasText: content }),
      ).toContainText("from Richard");
    await expect(context).not.toContainText("Sarah");

    // The decisions were carried out in the Pod.
    const stored = await storedItems();
    expect(stored.find((i) => i.content === sarah)).toMatchObject({
      container: "private",
      confirmation: "declined",
    });
    expect(stored.find((i) => i.content === handover)?.container).toBe(
      "product",
    );
  });
});
