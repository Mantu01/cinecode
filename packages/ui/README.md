# @cinecode/ui

Shared shadcn/ui components (Base UI primitives, `base-nova` style) for every app in this workspace.

## Usage in an app

```tsx
import { Button } from "@cinecode/ui/components/button";
import { cn } from "@cinecode/ui/lib/utils";
```

In the app's `layout.tsx`, import the shared theme once:

```tsx
import "@cinecode/ui/globals.css";
```

The app needs a `components.json` whose `tailwind.css` points at
`../../packages/ui/src/styles/globals.css` and whose `ui`/`utils` aliases point
at `@cinecode/ui/components` and `@cinecode/ui/lib/utils`, plus a matching
`tsconfig.json` path for `@cinecode/ui/*` and `transpilePackages: ["@cinecode/ui"]`
in `next.config.ts`.

## Adding components

Run the CLI from an app, not from this package. Components always land here:

```bash
cd apps/<app>
pnpm dlx shadcn@latest add button
```

## Styles

`src/styles/globals.css` holds the theme tokens, the `@custom-variant dark`
rule and the `@source` globs that let Tailwind scan both this package and every
`apps/*` workspace.
