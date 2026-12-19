import { builtinModules } from "node:module";
import tseslint from "typescript-eslint";

// The packages of ADR-0027 and what each may import from the workspace.
const packages = {
  core: [],
  memory: ["core"],
  "owner-tool": ["core"],
  "memory-server": ["memory", "signin"],
  // Never memory or memory-server: it starts the memory server's
  // executable instead (ADR-0062).
  app: ["owner-tool", "signin"],
  cli: ["app", "memory", "owner-tool", "signin"],
  // Node only, depends on no package of ours (ADR-0034).
  signin: [],
};
// Libraries run in Node and in a browser, so they import no Node module.
const libraries = ["core", "memory", "owner-tool"];

const nodeModules = {
  paths: builtinModules.map((name) => ({
    name,
    message: "Libraries run in a browser too: no Node modules (ADR-0027).",
  })),
  patterns: [
    {
      regex: "^node:",
      message: "Libraries run in a browser too: no Node modules (ADR-0027).",
    },
  ],
};

// The same for what Node provides without an import: a library does not
// read the environment either (ADR-0027).
const nodeGlobals = [
  "process",
  "Buffer",
  "global",
  "require",
  "module",
  "__dirname",
  "__filename",
].map((name) => ({
  name,
  message: "Libraries run in a browser too: no Node globals (ADR-0027).",
}));

const packageRules = Object.entries(packages).map(([name, allowed]) => {
  const forbidden = Object.keys(packages).filter(
    (other) => other !== name && !allowed.includes(other),
  );
  const patterns = [
    {
      group: forbidden.flatMap((other) => [
        `@knowledge-pods/${other}`,
        `@knowledge-pods/${other}/*`,
      ]),
      message: `${name} does not depend on this package (ADR-0027).`,
    },
  ];
  const isLibrary = libraries.includes(name);
  return {
    files: [`packages/${name}/src/**/*.ts`],
    rules: {
      "no-restricted-imports": [
        "error",
        isLibrary
          ? {
              paths: nodeModules.paths,
              patterns: [...nodeModules.patterns, ...patterns],
            }
          : { patterns },
      ],
      ...(isLibrary && {
        "no-restricted-globals": ["error", ...nodeGlobals],
      }),
    },
  };
});

// Outside core, a fetch is called only through noRedirect or with
// redirect "manual" written in its own options, so that a foreign
// server cannot send a signed-in request to the user's own Pod
// (ADR-0048, ADR-0061). A fetch is known by its name: any name that
// contains "fetch". A call by that plain name needs the flag, and the
// other ways of reaching a fetch listed below are refused outright.
// What the rule does not see (a fetch under another name, among
// others) is listed in ADR-0061, Consequences.
const manual =
  'Property[computed=false][key.name="redirect"][value.value="manual"]';
const named = (field) => [
  `Identifier.${field}[name=/fetch/i]`,
  `MemberExpression.${field}[property.name=/fetch/i]`,
  `MemberExpression.${field}[property.value=/fetch/i]`,
];
const directCall = ["name", "property.name"].flatMap((callee) => {
  const call = `CallExpression[callee.${callee}=/fetch/i]`;
  const options = `${call} > ObjectExpression.arguments:nth-child(2)`;
  return [
    `${call}:not([arguments.1.type="ObjectExpression"])`,
    // A spread argument can move the options out of their place.
    `${call} > SpreadElement.arguments`,
    `${options}:not(:has(> ${manual}))`,
    // A spread, a computed key or another `redirect` after the flag can
    // set it back.
    `${options}:has(> ${manual} ~ SpreadElement)`,
    `${options}:has(> ${manual} ~ Property[computed=true])`,
    `${options}:has(> ${manual} ~ Property:matches([key.name="redirect"], [key.value="redirect"]))`,
    // A fetch as the tag of a template is called with no options.
    `TaggedTemplateExpression[tag.${callee}=/fetch/i]`,
  ];
});
const anyFetch =
  ":matches(Identifier[name=/fetch/i], MemberExpression[property.name=/fetch/i], Literal[value=/fetch/i])";
// A fetch held in `expression`: its direct operand, or one deeper that
// is not only handed to a call or a property there, nor a member's name,
// nor a name in a type. A text that says "fetch" holds none.
const heldFetch =
  ":matches(Identifier[name=/fetch/i], MemberExpression[property.name=/fetch/i])";
const heldIn = (expression) => [
  `${expression} > ${heldFetch}`,
  `${expression} :not(CallExpression, NewExpression, TaggedTemplateExpression, Property, MemberExpression, [type=/^TS(?!.*Expression$|TypeAssertion$)/]) > ${heldFetch}`,
];
const typeWrapper =
  ":matches(TSNonNullExpression, TSAsExpression, TSSatisfiesExpression, TSTypeAssertion)";
const otherWay = [
  ...named("expression").map((fetch) => `${typeWrapper} > ${fetch}`),
  ...named("object").map(
    (fetch) =>
      `MemberExpression[property.name=/^(call|apply|bind)$/] > ${fetch}`,
  ),
  // Any computed key on a fetch, `call`, `apply` or `bind` among them.
  ...named("object").map(
    (fetch) => `MemberExpression[computed=true] > ${fetch}`,
  ),
  "MemberExpression[computed=true][property.value=/fetch/i]",
  "MemberExpression[computed=true] > TemplateLiteral.property > TemplateElement[value.raw=/fetch/i]",
  // A member of anything but a name, a member or a call that holds a
  // fetch: call, apply, bind or a computed key on `??`, `?:`, a comma.
  ...heldIn(
    "MemberExpression > :not(Identifier, MemberExpression, CallExpression, ThisExpression, Super).object",
  ),
  // Anything inside Reflect that names a fetch.
  `CallExpression:matches([callee.object.name="Reflect"], [callee.object.property.name="Reflect"], [callee.object.property.value="Reflect"]) ${anyFetch}`,
  // A callee that is neither a name, a member, a call nor a function
  // written in place (`??`, `?:`, await, a comma, brackets around `?.`)
  // and holds a fetch. A function called where it is written is no
  // fetch, and the calls inside it are checked as any other.
  ...heldIn(
    "CallExpression > :not(Identifier, MemberExpression, CallExpression, ArrowFunctionExpression, FunctionExpression).callee",
  ),
  // The same for the tag of a template, which is called too.
  ...heldIn(
    "TaggedTemplateExpression > :not(Identifier, MemberExpression, CallExpression, ArrowFunctionExpression, FunctionExpression).tag",
  ),
];
const noRedirectRule = [
  ...directCall.map((selector) => ({
    selector,
    message:
      'Call a fetch through noRedirect from core, or with redirect: "manual" in its options (ADR-0061).',
  })),
  ...otherWay.map((selector) => ({
    selector,
    message:
      "Reach a fetch only by its plain name, not behind !, as, ??, ?:, a computed key, call, apply, bind, Reflect or a comma (ADR-0061).",
  })),
];

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "spikes/**",
      ".data/**",
      // Local only and git-ignored: working material and agent worktrees.
      "shared-data/**",
      ".claude/worktrees/**",
    ],
  },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        // vitest.config.ts lies outside the packages and is type-checked with test/.
        projectService: { allowDefaultProject: ["vitest.config.ts"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  { files: ["**/*.js"], extends: [tseslint.configs.disableTypeChecked] },
  // Tests of the packages belong to the project in test/, not to the
  // package they test, since they import the test helpers; the stand's
  // scripts are checked there too.
  {
    files: ["packages/*/src/**/*.test.ts", "stand/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./test/tsconfig.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  ...packageRules,
  {
    files: ["packages/*/src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
    // Solid access in core sets the flag itself (ADR-0048).
    ignores: [
      "packages/core/src/solid.ts",
      "**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
    ],
    rules: { "no-restricted-syntax": ["error", ...noRedirectRule] },
  },
  // The app's page puts text from a Pod, a model or the memory server in
  // as text, never as HTML (ADR-0063; specification of the app, "The
  // page"): no way of writing HTML, and no eval.
  {
    files: ["packages/app/page/**/*.ts", "packages/app/page/**/*.tsx"],
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-properties": [
        "error",
        ...[
          "innerHTML",
          "outerHTML",
          "insertAdjacentHTML",
          "write",
          "writeln",
        ].map((property) => ({
          property,
          message: "The page writes no HTML (ADR-0063).",
        })),
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "The page writes no HTML (ADR-0063).",
        },
        {
          selector: "Property[key.name='dangerouslySetInnerHTML']",
          message: "The page writes no HTML (ADR-0063).",
        },
        {
          selector:
            "CallExpression[callee.property.name='createContextualFragment']",
          message: "The page writes no HTML (ADR-0063).",
        },
        {
          selector: "NewExpression[callee.name='DOMParser']",
          message: "The page writes no HTML (ADR-0063).",
        },
      ],
    },
  },
);
