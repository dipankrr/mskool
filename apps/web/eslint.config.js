module.exports = [
  ...require("@repo/eslint-config/base"),
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/link.tsx"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "next/link", message: "Use @/components/link: it fetches a page when pointed at, not when it scrolls into view (ADR-120)." }] }],
    },
  },
];
