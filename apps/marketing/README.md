# Marketing

React + TypeScript + Tailwind, built with Vite. Deployed from `apps/marketing` by `vercel.ts`.

Design tokens and component recipes: [DESIGN.md](./DESIGN.md).

## Commands

```sh
vp run dev:marketing     # from the repo root
vp run build:marketing
vp run --filter @kilby/marketing typecheck
```

## Structure

```
src/
  app/            router, 404, app entry
  components/     shared UI that no single feature owns
  features/
    home/
    download/
    legal/
  lib/            cross-feature helpers (no UI)
  styles/         Tailwind entry
  main.tsx
```

One folder per feature. A feature owns its pages, components, data, and tests; the router in
`src/app/router.tsx` only wires URLs to those pages. Routes are code-based, so there is no generated
route tree.

## Deployment notes

- `/install.sh` and `/install.ps1` are copied from the repo's `scripts/` at dev and build time
  (`scripts/stage-install-scripts.mjs`) and are gitignored.
- `vercel.ts` keeps the install-script headers, the `/app` and `/mobile` redirects, and the SPA
  fallback rewrite. Unknown paths fall through to `index.html`; real files win first.
