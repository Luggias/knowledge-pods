// The lint rule of ADR-0061: outside core, a fetch is called only
// through noRedirect or with redirect "manual" written in the call.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const eslint = new ESLint({ cwd: root });

// The rule as the repository's configuration gives it for `file`; a
// file no entry of the configuration matches has none.
async function ruleFor(file: string): Promise<Linter.RuleEntry | undefined> {
  const config = (await eslint.calculateConfigForFile(file)) as
    Linter.Config | undefined;
  return config?.rules?.["no-restricted-syntax"];
}

async function refused(code: string): Promise<boolean> {
  const rule = await ruleFor("packages/owner-tool/src/share.ts");
  // Parsed as TypeScript, as the packages are.
  const messages = new Linter({ configType: "flat" }).verify(code, [
    {
      languageOptions: { parser: tseslint.parser },
      rules: { "no-restricted-syntax": rule ?? "off" },
    },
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
    // A spread after the flag can set it back.
    ['fetchFn(url, { redirect: "manual", ...init });', true],
    ['fetchFn(url, { ...init, redirect: "manual" });', false],
    // The same fetch by other ways of calling it.
    ['fetchFn!(url, { method: "PUT" });', true],
    ['(fetchFn as typeof fetch)(url, { method: "PUT" });', true],
    ['context.fetch!(url, { method: "PUT" });', true],
    ['globalThis["fetch"](url);', true],
    ['fetchFn.call(null, url, { redirect: "manual" });', true],
    ["fetchFn.apply(null, [url]);", true],
    ["fetchFn.bind(null);", true],
    ["session.fetch.call(session, url);", true],
    ["Reflect.apply(fetchFn, null, [url]);", true],
    // Behind a type, a computed key, a comma or Reflect: refused outright.
    ["fetchFn!.call(null, url);", true],
    ["(fetchFn as typeof fetch).call(null, url);", true],
    ['globalThis["fetch"].call(null, url);', true],
    ["context.fetch!.bind(context);", true],
    ["Reflect.apply(session.fetch, session, [url]);", true],
    ["Reflect.apply(globalThis.fetch, null, [url]);", true],
    ["Reflect.apply(fetchFn!, null, [url]);", true],
    ["(fetchFn as any as typeof fetch)(url);", true],
    ["context[`fetch`](url);", true],
    ['context["fetchFn"](url);', true],
    ["(0, fetchFn)(url);", true],
    ['fetchFn(url, { [redirect]: "manual" });', true],
    ['fetchFn!(url, { redirect: "manual" });', true],
    ['(fetchFn as typeof fetch)(url, { redirect: "manual" });', true],
    ['(fetchFn ?? globalThis.fetch)(url, { method: "PUT" });', true],
    ["(c ? a.fetch : fetchFn)(url);", true],
    ["(session?.fetch ?? fetch)(url, {});", true],
    ["(await getFetch())(url);", true],
    ["globalThis.Reflect.apply(fetchFn, null, [url]);", true],
    ['Reflect.get(globalThis, "fetch")(url);', true],
    // Handing a fetch on, and naming its type, is no call.
    ["read(a.fetch ?? fetch, url);", false],
    ["read(fetchFn, url);", false],
    ["list(session.fetch, url);", false],
    ["recall(input, { fetch: fetchFn });", false],
    ["const f: typeof fetch = x as typeof fetch;", false],
    // A function called where it is written is no fetch; the calls
    // inside it are checked as any other.
    ["(async () => read(session.fetch, url))();", false],
    ["(async () => { await recall(input, { fetch: fetchFn }); })();", false],
    ["(function () { return list(fetchFn, url); })();", false],
    ["(async () => fetchFn(url))();", true],
    // call, apply or bind as a computed key, and a computed key after
    // the flag, which can set it back.
    ['fetchFn["call"](null, url);', true],
    ["fetchFn[`apply`](null, [url]);", true],
    ['session.fetch["bind"](session);', true],
    ["fetchFns[0](url);", true],
    ['fetchFn(url, { redirect: "manual", [k]: "follow" });', true],
    ['fetchFn(url, { [k]: v, redirect: "manual" });', false],
    // A member of anything but a name, a member or a call that holds a
    // fetch: call, apply, bind or a computed key on `??`, `?:`, `||`, a
    // comma or brackets around `?.`.
    ["(a ?? fetchFn).call(null, url);", true],
    ["(a ?? fetchFn).apply(null, [url]);", true],
    ["(a ?? fetchFn).bind(null)(url);", true],
    ["(c ? fetchFn : a.fetch).call(null, url);", true],
    ["(0, fetchFn).call(null, url);", true],
    ['(a ?? fetchFn)["call"](null, url);', true],
    ["(a || session.fetch).call(session, url);", true],
    ["(session?.fetch)?.call(session, url);", true],
    ["(a ?? b).length;", false],
    // A fetch only handed on inside such an expression is no call of it.
    ["(await read(fetchFn, url)).status;", false],
    ["(await recall(input, { fetch: session.fetch })).items;", false],
    ["(x ?? read(fetchFn, u)).then(f);", false],
    ['(await fetchFn(url, { redirect: "manual" })).status;', false],
    ["(await fetchFn(url)).status;", true],
    ["(a ?? (b ?? fetchFn)).call(null, url);", true],
    // A fetch used as the tag of a template is called too.
    ["fetchFn`x`;", true],
    ["session.fetch`x`;", true],
    ["(c ? fetchFn : f)`x`;", true],
    ["(0, fetchFn)`${url}`;", true],
    // A function written in place as the tag is no fetch either.
    ["(() => fetchFn)`x`;", false],
    // A later `redirect` sets the flag back (a JavaScript file has no
    // type check that refuses it).
    ['fetchFn(url, { redirect: "manual", redirect: "follow" });', true],
    ['fetchFn(url, { redirect: "manual", "redirect": "follow" });', true],
    ['fetchFn(url, { redirect: "manual", redirect });', true],
    [
      'fetchFn(url, { redirect: "manual", get redirect() { return "follow"; } });',
      true,
    ],
    ['fetchFn(url, { redirect: "manual", signal });', false],
    // A spread argument moves the options out of their place.
    ['fetchFn(...args, { redirect: "manual" });', true],
    ['session.fetch(...args, { redirect: "manual" });', true],
    ['fetchFn(url, { redirect: "manual" }, ...rest);', true],
    ["noRedirect(fetchFn)(...args);", false],
    ['globalThis["Reflect"].apply(fetchFn, null, [url]);', true],
    // A type or a text that only mentions a fetch is none.
    ["(response as FetchResult).status;", false],
    ["(response as Awaited<ReturnType<typeof fetch>>).ok;", false],
    ['(err.message ?? "fetch failed").length;', false],
  ];
  const results = await Promise.all(cases.map(([code]) => refused(code)));
  expect(cases.map(([code], i) => [code, results[i]])).toEqual(cases);
});

// Whether the repository's configuration refuses a call without the
// flag in `file` by the rule of ADR-0061. Another entry for
// no-restricted-syntax that matches the file would replace this one as
// a whole, so the message is checked, not only that a rule is there.
async function guarded(file: string): Promise<boolean> {
  const [result] = await eslint.lintText(
    "declare const fetchFn: typeof fetch;\nexport const x = fetchFn('u');\n",
    { filePath: file },
  );
  return (result?.messages ?? []).some((m) => m.message.includes("ADR-0061"));
}

test("the rule covers the source of every package, in core all but solid.ts, and no test", async () => {
  const names = readdirSync(new URL("../packages", import.meta.url), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expect(names).toContain("app");
  // A file of another TypeScript kind gets the rule too.
  for (const file of ["x.tsx", "x.mts", "x.cts"])
    expect(JSON.stringify(await ruleFor(`packages/app/src/${file}`))).toContain(
      "ADR-0061",
    );
  for (const name of names)
    expect([name, await guarded(`packages/${name}/src/index.ts`)]).toEqual([
      name,
      true,
    ]);
  expect(await guarded("packages/core/src/grants.ts")).toBe(true);
  expect(await guarded("packages/core/src/solid.ts")).toBe(false);
  // A test is read from the configuration only: linting it builds the
  // whole test project, which takes minutes.
  expect(
    String(
      JSON.stringify(await ruleFor("packages/owner-tool/src/share.test.ts")),
    ),
  ).not.toContain("ADR-0061");
});

const packages = new URL("../packages/", import.meta.url);

// Every source file of every package, tests left out, relative to
// packages/.
function sources(): string[] {
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) =>
      readdirSync(new URL(`${entry.name}/src/`, packages), {
        recursive: true,
        encoding: "utf8",
      }).map((path) => `${entry.name}/src/${path}`),
    )
    .filter((path) => /\.[mc]?[jt]sx?$/.test(path))
    .filter((path) => !/\.test\.[mc]?[jt]sx?$/.test(path));
}

test("a JavaScript source file of a package would get the rule too, its test not", async () => {
  for (const kind of ["js", "jsx", "mjs", "cjs"]) {
    expect(
      String(JSON.stringify(await ruleFor(`packages/memory/src/a.${kind}`))),
    ).toContain("ADR-0061");
    expect(
      String(
        JSON.stringify(await ruleFor(`packages/memory/src/a.test.${kind}`)),
      ),
    ).not.toContain("ADR-0061");
  }
});

test("every source file but core's solid.ts gets the rule, not a rule put in its place", async () => {
  const files = sources();
  expect(files.length).toBeGreaterThan(50);
  const covered = await Promise.all(
    files.map(async (path) =>
      String(JSON.stringify(await ruleFor(`packages/${path}`))).includes(
        "ADR-0061",
      ),
    ),
  );
  expect(files.map((path, i) => [path, covered[i]])).toEqual(
    files.map((path) => [path, path !== "core/src/solid.ts"]),
  );
});

// How many comments in `code` turn the rule off: a disable that names
// it or names no rule at all, or inline configuration of it.
function turnsOff(code: string): number {
  const disables = [
    ...code.matchAll(/eslint-disable(?:-next-line|-line)?(?![\w-])([^\n]*)/g),
  ].filter(([, rest = ""]) => {
    const rules = rest.split("*/")[0].split("--")[0].trim();
    return (
      rules === "" ||
      rules.split(",").some((rule) => rule.trim() === "no-restricted-syntax")
    );
  });
  const inline = code.match(/\/\*\s*eslint\s[^*]*no-restricted-syntax/g);
  return disables.length + (inline?.length ?? 0);
}

test("the sign-in module's raw connection is the one place the rule is turned off", () => {
  const places = sources().flatMap((path) =>
    Array<string>(turnsOff(readFileSync(new URL(path, packages), "utf8"))).fill(
      path,
    ),
  );
  expect(places).toEqual(["signin/src/index.ts"]);
});
