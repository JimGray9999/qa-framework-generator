import globals from "globals";

// Deliberately one rule: a name that is used but never defined only fails when that line runs,
// so tests can miss it. Style is not linted.
export default [
  { ignores: ["dist/", "node_modules/"] },
  {
    files: ["**/*.{js,jsx,mjs}"],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } }, globals: globals.node },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: { "no-undef": "error" },
  },
  // Browser code, including functions these files hand to a page to evaluate.
  { files: ["src/**", "pageRender.js", "plugin/**/*.mjs"], languageOptions: { globals: globals.browser } },
];
