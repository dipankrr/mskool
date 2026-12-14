// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

/**
 * Family side guards (family screens plan, sections 2 and 5): every colour
 * and radius comes from `src/family/theme/`, and every visible string from
 * the language files. A redesign or a new language then never needs a
 * screen change.
 */
const familyFiles = ["src/family/**/*.{ts,tsx}", "src/app/family/**/*.{ts,tsx}"];
const familyTheme = ["src/family/theme/**"];
const familyTests = ["src/family/**/*.test.{ts,tsx}"];

const familyLookRules = [
  {
    selector: "Literal[value=/^#[0-9a-fA-F]{3,8}$/]",
    message: "Family: colours come from src/family/theme, not hex literals.",
  },
  {
    selector: "Literal[value=/^rgba?\\(/]",
    message: "Family: colours come from src/family/theme, not rgb() literals.",
  },
  {
    selector: "Property[key.name=/^border(Top|Bottom)?(Left|Right|Start|End)?Radius$/][value.type='Literal']",
    message: "Family: radii come from src/family/theme (a component block or theme.radius).",
  },
];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    // None of these work in a browser; the wrappers have a web version.
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/lib/alert.ts",
      "src/lib/fee-print.ts",
      "src/lib/files.ts",
      "src/lib/local-file.ts",
      "src/components/date-time-picker*.tsx",
      "src/components/bottom-sheet.tsx",
      "src/components/switch.tsx",
      "src/components/switch.web.tsx",
    ],
    rules: {
      "no-restricted-imports": ["error", { paths: [
        { name: "react-native", importNames: ["Alert"], message: "Use src/lib/alert: React Native's Alert does nothing on web." },
        { name: "react-native", importNames: ["Switch"], message: "Use src/components/switch: React Native's is teal on web." },
        { name: "@expo/ui/community/datetime-picker", message: "Use src/components/date-time-picker: this one is empty on web." },
        { name: "@expo/ui/community/bottom-sheet", message: "Use src/components/bottom-sheet: on web this one opens under other sheets." },
        { name: "expo-print", message: "Use src/lib/fee-print: on web this prints the app's own screen." },
        { name: "expo-sharing", message: "Use src/lib/files or src/lib/fee-print: this can't share files on web." },
        { name: "expo-file-system", message: "Use src/lib/files or src/lib/local-file: this does nothing on web." },
      ] }],
    },
  },
  {
    files: familyFiles,
    ignores: [...familyTheme, ...familyTests],
    rules: {
      "no-restricted-syntax": ["error", ...familyLookRules],
      "react/jsx-no-literals": ["error", { noStrings: true, ignoreProps: true }],
    },
  },
]);
