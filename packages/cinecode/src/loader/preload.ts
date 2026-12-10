import { ensureUnifiedModuleHook } from "./ts-hook.js";

ensureUnifiedModuleHook({
  rootDir: process.env.CINECODE_PROJECT_ROOT,
  mediaDir: process.env.CINECODE_MEDIA_DIR,
});
