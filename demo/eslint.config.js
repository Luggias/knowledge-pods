import tseslint from "typescript-eslint";

// The demo's own lint (ADR-0038, ADR-0049): the type-checked rules of
// the root, without the root's rules on packages and imports.
export default tseslint.config(
  { ignores: ["node_modules/**", "test-results/**", "playwright-report/**"] },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["eslint.config.js"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  { files: ["**/*.js"], extends: [tseslint.configs.disableTypeChecked] },
);
