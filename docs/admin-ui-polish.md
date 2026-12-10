# Admin interface polish

Updated 2026-12-10.

## Changes

- Compact 15rem desktop sidebar with three navigation groups; all 13 destinations and notification counts remain available.
- A single-row mobile header keeps menu, theme, refresh and logout controls reachable. Main content receives focus after navigation, with the existing modal focus trap and Escape behavior retained.
- Activation orders and bank/key transactions use six grouped columns on desktop and structured cards on mobile. Customer names and recipients avoid arbitrary word splitting; complete values remain available in details. Filters have clear labels, and trial/pending summaries are compact.
- One contextual status badge provides Vietnamese labels for activation, payment, queue and key states. Badges stay on one line in both themes; unknown values use a safe neutral fallback.
- Shared admin content uses lighter shadows and consistent spacing. Styling stays scoped away from customer pages.

## Validation

The verification uses frontend unit tests, a production build and Playwright with synthetic API responses. Real admin changes, payment confirmations and Telegram messages are blocked during browser checks.

Results: 499 frontend tests passed; TypeScript and the production build passed. Browser checks passed 96 major-section cases, 180 existing admin regression cases and 16 final order-refinement cases (292 total). Light/dark desktop and mobile screenshots were inspected. Independent review found no important issues.

- `npm.cmd test -- --maxWorkers=2`
- `npm.cmd run build`
- `node scripts/admin_polish_check.cjs` — major admin sections, status geometry, light/dark, mobile/tablet/desktop, order dialogs and drawer navigation on Chromium/WebKit.
- `node scripts/admin_responsive_check.cjs` — all existing admin sections and configuration dialogs on Chromium.
- `node scripts/admin_polish_check.cjs --orders-only` — focused rerun after the final order-summary and filter-label refinement.

Set `PLAYWRIGHT_MODULE` to the installed Playwright package and `ADMIN_PREVIEW_URL` to the local production preview. No backend migration or new environment variable is required.
