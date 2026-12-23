# Third-Party Notices — Smart Gym Manager

This project uses open-source software verified from `package-lock.json` on 2026-12-22.  
**No GPL, AGPL, SSPL, or BUSL packages are present.**

## Direct Runtime Dependencies
- `next` (`16.5.3`) — MIT
- `react` (`19.3.1`), `react-dom` (`19.3.1`) — MIT
- `pg` (`8.23.1`) — MIT
- `zod` (v4) — MIT
- `lucide-react` (`0.511.0`) — ISC

## Direct Development & Build Dependencies
- `tailwindcss` (`4.3.5`), `@tailwindcss/postcss` (`4.3.5`), `postcss` (`8.5.35`) — MIT
- `typescript` (`5.9.3`) — Apache-2.0
- `tsx` (`4.23.16`) — MIT
- `vitest` (`5.1.2`) — MIT
- `@playwright/test` — Apache-2.0
- `@types/node`, `@types/pg`, `@types/react`, `@types/react-dom` — MIT

## Infrastructure
- **PostgreSQL 15+** (with bundled `btree_gist`) — PostgreSQL License (permissive)

## Optional Transitive Note (`LGPL-3.0-or-later`)
- `next` lists optional platform binaries `@img/sharp-*` / `@img/sharp-libvips-*` (14 lockfile entries) carrying `LGPL-3.0-or-later` (and dual `Apache-2.0 AND LGPL-3.0-or-later` / `MIT`). Smart Gym Manager serves gym logos directly from PostgreSQL (`GET /api/v1/gym/logo`) and does not invoke Next.js `sharp` image optimization. If distributing self-contained containers/binaries commercially, ensure compliance with LGPL-3.0 dynamic-linking/notice obligations (or exclude optional `sharp` at install time with `--omit=optional` if appropriate and tested).

## Full Transitive License Summary (from Phase 1 scan, 221 entries)
`MIT` (167), `Apache-2.0` (17), `MPL-2.0` (12), `ISC` (6), `0BSD` (2), `CC-BY-4.0` (1), `BlueOak-1.0.0` (1), `BSD-3-Clause` (1), `@img/sharp-*` optional entries (14).
