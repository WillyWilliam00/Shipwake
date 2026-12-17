// ESLint for the new workspaces (frontend, backend, shared). The old src/, web/ and tests/ are not linted
// until phase 4 removes them. The rules below enforce what frontend/AGENTS.md and backend/AGENTS.md ask.
import js from "@eslint/js";
import pluginQuery from "@tanstack/eslint-plugin-query";
import pluginRouter from "@tanstack/eslint-plugin-router";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const memoMessage = "React Compiler memoizes for us: no useMemo, useCallback or memo (see frontend/AGENTS.md).";
const fetchMessage =
  "Fetch data only through the hc client in src/lib and query hooks in src/features (see frontend/AGENTS.md).";

export default defineConfig(
  globalIgnores([
    "src/",
    "web/",
    "tests/",
    "skills/",
    ".agents/",
    ".claude/skills/",
    "**/dist/",
    "**/coverage/",
    "frontend/src/routeTree.gen.ts",
    // shadcn components are generated and composed, never edited.
    "frontend/src/components/ui/",
  ]),

  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            "*.js",
            "frontend/vite.config.ts",
            "frontend/playwright.config.ts",
            "frontend/e2e/*.ts",
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },

  // Node code: backend, shared, tooling.
  {
    files: ["backend/**/*.ts", "shared/**/*.ts", "scripts/**/*.ts", "*.{js,ts}", "frontend/*.ts", "frontend/e2e/*.ts"],
    languageOptions: { globals: globals.node },
  },

  // Frontend app.
  {
    files: ["frontend/src/**/*.{ts,tsx}"],
    extends: [
      reactHooks.configs.flat["recommended-latest"],
      pluginQuery.configs["flat/recommended"],
      pluginRouter.configs["flat/recommended"],
    ],
    languageOptions: { globals: globals.browser },
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@devlog/backend", message: "Only `import type` from @devlog/backend.", allowTypeImports: true },
            { name: "react", importNames: ["useMemo", "useCallback", "memo"], message: memoMessage },
          ],
          patterns: [
            {
              group: ["@devlog/backend/*", "**/backend/**"],
              message: 'Only `import type { AppType } from "@devlog/backend"`.',
            },
            { group: ["node:*"], message: "The frontend runs in the browser." },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: fetchMessage },
        ...["process", "Buffer", "require", "__dirname", "__filename", "global"].map((name) => ({
          name,
          message: "The frontend runs in the browser.",
        })),
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.property.name='fetch']", message: fetchMessage },
        {
          selector: "MemberExpression[object.name='React'][property.name=/^(useMemo|useCallback|memo)$/]",
          message: memoMessage,
        },
      ],
    },
  },
  {
    // The hc client lives in src/lib; tests mock the network with msw.
    files: ["frontend/src/lib/**", "frontend/src/**/*.test.{ts,tsx}", "frontend/src/test/**"],
    rules: { "no-restricted-globals": "off", "no-restricted-syntax": "off" },
  },
  {
    // Integration tests run the real API in the same process (backend/src/testing.ts).
    files: ["frontend/src/test/integration/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        { paths: [{ name: "react", importNames: ["useMemo", "useCallback", "memo"], message: memoMessage }] },
      ],
    },
  },
  {
    // TanStack Router files export `Route` next to their components.
    files: ["frontend/src/routes/**"],
    rules: { "@typescript-eslint/only-throw-error": "off" },
  },

  // Backend and shared never depend on the frontend; shared depends on nothing of ours.
  {
    files: ["backend/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@devlog/frontend", "@devlog/frontend/*", "**/frontend/**"],
              message: "The backend never imports the frontend.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["shared/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@devlog/frontend", "@devlog/backend", "@devlog/*/*", "**/frontend/**", "**/backend/**"],
              message: "shared depends only on zod.",
            },
          ],
        },
      ],
    },
  },

  // Config files and scripts outside a tsconfig: no type-aware rules.
  { files: ["*.js", "frontend/*.ts", "frontend/e2e/*.ts"], extends: [tseslint.configs.disableTypeChecked] },
);
