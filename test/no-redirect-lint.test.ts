// The lint rule of ADR-0061: outside core, a fetch is called only
// through noRedirect or with redirect "manual" written in the call.
import { fileURLToPath } from "node:url";
import { ESLint, Linter } from "eslint";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const eslint = new ESLint({ cwd: root });

// The rule as the repository's configuration gives it for `file`.
async function ruleFor(file: string): Promise<Linter.RuleEntry | undefined> {
  const config = (await eslint.calculateConfigForFile(file)) as Linter.Config;
  return config.rules?.["no-restricted-syntax"];
}

async function refused(code: string): Promise<boolean> {
  const rule = await ruleFor("packages/owner-tool/src/share.ts");
  const messages = new Linter({ configType: "flat" }).verify(code, [
    { rules: { "no-restricted-syntax": rule ?? "off" } },
  ]);
  return messages.some((m) => m.ruleId === "no-restricted-syntax");
}

test("a direct fetch call outside core needs redirect manual in its own options", async () => {
  const cases: [string, boolean][] = [
    ["fetchFn(url);", true],
    ['fetchFn(url, { method: "GET" });', true],
    ['fetchFn(url, { redirect: "follow" });', true],
    ["fetchFn(url, { ...init, signal });", true],
    ['fetchFn(url, { body: f({ redirect: "manual" }) });', true],
    ['fetchFn(url, f({ redirect: "manual" }));', true],
    ['session.fetch(url, { method: "HEAD" });', true],
    ["globalThis.fetch(url);", true],
    ['fetchFn(url, { method: "GET", redirect: "manual" });', false],
    ['session.fetch(url, { method: "HEAD", redirect: "manual" });', false],
    ['globalThis.fetch(url, { redirect: "manual" });', false],
    ["noRedirect(fetchFn)(url, { ...init, signal });", false],
  ];
  const results = await Promise.all(cases.map(([code]) => refused(code)));
  expect(cases.map(([code], i) => [code, results[i]])).toEqual(cases);
});

test("the rule covers the source of every package but core, and no test", async () => {
  for (const name of ["memory", "owner-tool", "cli", "memory-server", "signin"])
    expect(await ruleFor(`packages/${name}/src/x.ts`)).toBeDefined();
  expect(await ruleFor("packages/core/src/solid.ts")).toBeUndefined();
  expect(
    await ruleFor("packages/owner-tool/src/share.test.ts"),
  ).toBeUndefined();
});
