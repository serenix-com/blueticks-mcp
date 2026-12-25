module.exports = {
  root: true,
  parser: "@typescript-eslint/parser",
  parserOptions: { ecmaVersion: 2022, sourceType: "module" },
  plugins: ["@typescript-eslint"],
  extends: ["eslint:recommended", "plugin:@typescript-eslint/recommended"],
  overrides: [
    // Copied verbatim from the backend by scripts/sync-tool-defs.mjs: its combining-mark classes are intended.
    { files: ["src/tool-defs/vendor/search-match.ts"], rules: { "no-misleading-character-class": "off" } },
    // Vendored without comments, so a catch that only held one is empty here.
    { files: ["src/tool-defs/**/*.ts"], rules: { "no-empty": ["error", { allowEmptyCatch: true }] } },
  ],
  rules: {
    "@typescript-eslint/no-explicit-any": "off",
    "@typescript-eslint/no-unused-vars": [
      "error",
      { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
    ],
  },
};
