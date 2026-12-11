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

export default tseslint.config(
  // The demo keeps lint rules of its own (ADR-0038).
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "spikes/**",
      ".data/**",
      "demo/**",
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
