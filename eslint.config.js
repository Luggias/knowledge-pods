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
// (ADR-0048, ADR-0061). A fetch is known by its name, also behind `!`,
// `as` or a computed key; any name that contains "fetch" counts.
const manual = 'Property[key.name="redirect"][value.value="manual"]';
const message =
  'Call a fetch through noRedirect from core, or with redirect: "manual" in its options (ADR-0061).';
const callees = [
  "name",
  "property.name",
  "property.value",
  "expression.name",
  "expression.property.name",
];
const noRedirectRule = [
  ...callees.flatMap((callee) => {
    const call = `CallExpression[callee.${callee}=/fetch/i]`;
    const options = `${call} > ObjectExpression.arguments:nth-child(2)`;
    return [
      `${call}:not([arguments.1.type="ObjectExpression"])`,
      `${options}:not(:has(> ${manual}))`,
      // A spread after the flag can set it back.
      `${options}:has(> ${manual} ~ SpreadElement)`,
    ];
  }),
  // Calling a fetch by call, apply or bind hides its options.
  ...["object.name", "object.property.name"].map(
    (object) =>
      `CallExpression[callee.${object}=/fetch/i][callee.property.name=/^(call|apply|bind)$/]`,
  ),
  'CallExpression[callee.object.name="Reflect"][arguments.0.name=/fetch/i]',
].map((selector) => ({ selector, message }));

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
