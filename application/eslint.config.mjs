import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Une liste préremplie du backoffice : <Liste>, qui suit la valeur que le serveur rend (components/console/Liste.tsx).
    files: ["src/app/%5Fconsole/**/*.tsx", "src/components/console/**/*.tsx"],
    ignores: ["src/components/console/Liste.tsx"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "JSXOpeningElement[name.name='select'] > JSXAttribute[name.name='defaultValue']",
        message: "Une liste préremplie s'écrit <Liste defaultValue> (components/console/Liste.tsx) : React n'actualise pas <select defaultValue> après un enregistrement en place.",
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
