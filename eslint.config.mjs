import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

export default [
  { ignores: ["convex/_generated/**", ".next/**", "node_modules/**", "scripts/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
];
