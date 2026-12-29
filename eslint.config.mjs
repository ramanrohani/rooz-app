import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    "dist/**",
    "public/offline-app.js", // Generated from app/calendar-app.tsx.
    "public/rooz-admin-picker.js", // Generated from components/admin-range.tsx.
    "rooz-app/**",
    ".next/**",
    ".vinext/**",
    ".wrangler/**",
    "deployment/.wrangler/**",
    ".seo-launch-worktree/**",
    ".sites-runtime/**",
    "outputs/**",
    "work/**",
    ".cache/**",
  ]),
  {
    files: ["components/ui/**/*.{ts,tsx}", "hooks/use-mobile.ts"],
    rules: {
      // These files are vendored verbatim from shadcn@4.17.0. Keep the
      // registry source intact while applying the stricter rules to Site code.
      "@typescript-eslint/no-unused-vars": "off",
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
