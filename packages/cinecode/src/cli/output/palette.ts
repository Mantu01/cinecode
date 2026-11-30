import { createColors } from "picocolors";
import { colorEnabled } from "../../observability/invocation-context.js";

type Colors = ReturnType<typeof createColors>;

const on = createColors(true);
const off = createColors(false);

export const pc: Colors = new Proxy({} as Colors, {
  get(_target, prop) {
    const source = (colorEnabled() ? on : off) as unknown as Record<string | symbol, unknown>;
    const value = source[prop];
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(source) : value;
  },
});