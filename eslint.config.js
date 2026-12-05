import { builtinModules } from "node:module";
import tseslint from "typescript-eslint";

// The packages of ADR-0027 and what each may import from the workspace.
const packages = {
  core: [],
  memory: ["core"],
  "owner-tool": ["core"],
  "memory-server": ["memory", "signin"],
  cli: ["memory", "owner-tool", "signin"],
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
// contains "fetch". It may be called only by that plain name, so any
// other way of reaching it is refused outright.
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
    `${options}:not(:has(> ${manual}))`,
    // A spread after the flag can set it back.
    `${options}:has(> ${manual} ~ SpreadElement)`,
  ];
});
const typeWrapper =
  ":matches(TSNonNullExpression, TSAsExpression, TSSatisfiesExpression, TSTypeAssertion)";
const otherWay = [
  ...named("expression").map((fetch) => `${typeWrapper} > ${fetch}`),
  ...named("object").map(
    (fetch) =>
      `MemberExpression[property.name=/^(call|apply|bind)$/] > ${fetch}`,
  ),
  "MemberExpression[computed=true][property.value=/fetch/i]",
  "MemberExpression[computed=true] > TemplateLiteral.property > TemplateElement[value.raw=/fetch/i]",
  'CallExpression[callee.object.name="Reflect"] Identifier[name=/fetch/i]',
  ...named("expressions").map((fetch) => `SequenceExpression > ${fetch}`),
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
      "Reach a fetch only by its plain name, not behind !, as, a computed key, call, apply, bind, Reflect or a comma (ADR-0061).",
  })),
];

export default tseslint.config(
  // The demo keeps lint rules of its own (ADR-0038).
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "spikes/**",
      ".data/**",
      "demo/**",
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
  // package they test, since they import the test helpers.
  {
    files: ["packages/*/src/**/*.test.ts"],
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
    files: ["packages/*/src/**/*.ts"],
    ignores: ["packages/core/**", "**/*.test.ts"],
    rules: { "no-restricted-syntax": ["error", ...noRedirectRule] },
  },
);
