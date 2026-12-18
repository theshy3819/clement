<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## DB 마이그레이션

`drizzle/` 의 기존 `.sql` 파일과 `meta/` 는 고치거나 지우지 않는다 (운영 중인 상점 DB 에 이미 적용된 기록이다). 스키마를 바꾸려면 `src/lib/db/schema.ts` 를 고친 뒤 `npm run db:generate -- --name <짧은_이름>` 으로 다음 번호를 만든다. `npm run db:lock -- --check` 와 `npm run db:drift` 가 통과해야 한다. 자세한 절차는 `docs/INSTALL.md` 9장.
