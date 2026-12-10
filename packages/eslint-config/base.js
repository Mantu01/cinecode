import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import turboPlugin from "eslint-plugin-turbo";
import tseslint from "typescript-eslint";
import { plugin as noCommentsPlugin } from "./rules/no-comments.js";
import { plugin as noMathRandomPlugin } from "./rules/no-math-random.js";

export const config = [
  {
    ignores: ["**/dist/**", "**/dist-test/**", "**/coverage/**", "**/.turbo/**", "**/node_modules/**", "**/version.generated.ts"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  eslintConfigPrettier,
  {
    plugins: {
      turbo: turboPlugin,
      "@repo/no-comments": noCommentsPlugin,
      "@repo/no-math-random": noMathRandomPlugin,
    },
    rules: {
      "@repo/no-comments/no-comments": "error",
      "@repo/no-math-random/no-math-random": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "turbo/no-undeclared-env-vars": "warn",
    },
  },
  {
    files: ["**/dev/static/**/*.js"],
    languageOptions: {
      globals: {
        AbortController: "readonly",
        AudioContext: "readonly",
        Blob: "readonly",
        ClipboardItem: "readonly",
        DataView: "readonly",
        DOMParser: "readonly",
        Float32Array: "readonly",
        HTMLElement: "readonly",
        Headers: "readonly",
        Image: "readonly",
        OffscreenCanvas: "readonly",
        Request: "readonly",
        ResizeObserver: "readonly",
        Response: "readonly",
        TextDecoder: "readonly",
        TextEncoder: "readonly",
        Uint16Array: "readonly",
        Uint32Array: "readonly",
        Uint8Array: "readonly",
        URL: "readonly",
        WebGL2RenderingContext: "readonly",
        WebSocket: "readonly",
        cancelAnimationFrame: "readonly",
        clearInterval: "readonly",
        clearTimeout: "readonly",
        console: "readonly",
        createImageBitmap: "readonly",
        document: "readonly",
        fetch: "readonly",
        localStorage: "readonly",
        navigator: "readonly",
        performance: "readonly",
        requestAnimationFrame: "readonly",
        sessionStorage: "readonly",
        setInterval: "readonly",
        setTimeout: "readonly",
        window: "readonly",
      },
    },
  },
  {
    files: ["**/__tests__/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
];
