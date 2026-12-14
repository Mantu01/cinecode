import type { ComponentDef } from "./definitions.js";

/** Project- or compilation-scoped registry of reusable `defineComponent` definitions. */
export class ComponentRegistry {
  private readonly entries = new Map<string, ComponentDef<Record<string, unknown>>>();

  constructor(initialDefs: readonly ComponentDef<Record<string, unknown>>[] = []) {
    this.registerAll(initialDefs);
  }

  register<P>(def: ComponentDef<P>): this {
    this.entries.set(def.name, def as unknown as ComponentDef<Record<string, unknown>>);
    return this;
  }

  registerAll(defs: readonly ComponentDef<Record<string, unknown>>[]): this {
    for (const def of defs) this.register(def);
    return this;
  }

  resolve(ref: string): ComponentDef<Record<string, unknown>> | undefined {
    return this.entries.get(ref);
  }

  has(ref: string): boolean {
    return this.entries.has(ref);
  }

  list(): readonly string[] {
    return [...this.entries.keys()].sort();
  }

  clone(): ComponentRegistry {
    return new ComponentRegistry([...this.entries.values()]);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export function createComponentRegistry(
  initialDefs: readonly ComponentDef<Record<string, unknown>>[] = [],
): ComponentRegistry {
  return new ComponentRegistry(initialDefs);
}
