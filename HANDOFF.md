# Project Handoff

Last updated: 2026-12-25

## Current state

- The "What you're wearing" section spans the full page width above section 3.
- The inventory no longer has a fixed minimum width or an internal horizontal scrollbar; it scales to fit its container.
- Blocked PoE Wiki images were replaced with direct Path of Exile CDN artwork.
- The local item-art index covers 955 base items and 871 unique items.
- Item artwork can be refreshed with `npm.cmd run sync:item-art`.
- The PoE Wiki image failure was caused by its server returning an anti-bot HTML page instead of the requested PNG.
- Equipped-item detail popovers hide internal `Unique ID` and `ArmourBasePercentile` fields, remove `{crafted}` markup, and group imported stats into cleaner bordered sections.
- Production PoB comparisons now support a durable Redis-backed asynchronous FIFO queue. Vercel validates the comparison, stores it, and returns a job ID immediately; the Hugging Face engine atomically claims jobs and stores exact PoB metrics; Vercel converts those metrics into the existing ranked result when the browser polls. The default waiting capacity is 100 jobs with one active comparison on CPU Basic.
- Compatible pasted candidates are always sent to PoB even when their entered listing price exceeds the selected budget. Their comparison card still shows the exact upgrade/downgrade and metric deltas; budget is applied afterward as recommendation eligibility with an explicit over-budget reason. This fixes the misleading `0 checked` result produced by a 10,000-divine candidate under a 5-divine budget.
- Section 3 now explains that its choices become the default PoE Trade filters. The manual candidate form no longer asks for a duplicate listing price. A copied `Note: ~price ...` or `Note: ~b/o ...` line is optional; when present, both the browser and API derive its chaos, divine, or mirror price. Unpriced items are still evaluated by PoB and display `Price not included`, but are not declared budget-qualified because no price is available. Mirror listings are treated as outside the chaos/divine budget range without inventing a live exchange rate.
- Durable jobs and results expire after 24 hours. A separate expiring lease and heartbeat recover an interrupted running job after a worker restart without allowing two workers to finish the same claim. One unfinished job is allowed per anonymous browser identity.
- The UI displays live position, total waiting count, running state, and cancellation. It saves the active job ID in browser local storage, resumes polling after a close or reload, and can render completed results without re-importing the build. When Redis is intentionally unconfigured, local development retains the original direct streaming queue.
- Running comparisons now display an elapsed-seconds counter in the action button, active status panel, and restored-job banner. The timer is anchored to the worker-persisted `startedAt`, so refreshes do not reset it; direct local streaming falls back to the browser-observed start time.
- The durable Hugging Face worker emits one-line JSON operational logs for worker lifecycle, job start/resume, completion, failure, cancellation, heartbeat failure, and expired-lease requeue. Job logs include job ID, scenario count, queue wait, current-attempt duration, total processing duration, and persistence outcome, but never the PoB XML or copied item text.
- The engine Dockerfile explicitly copies `durable-queue.mjs` beside `server.mjs`. The first deployment attempt omitted that imported module from `/app`, causing an `ERR_MODULE_NOT_FOUND` runtime failure even though the Space repository contained the source file.
- The equipment view is left-aligned in a two-column layout with a new `Skills & supports` panel. The PoB parser imports active socket groups, linked gems, support status, levels, quality, slot labels, and the main skill directly from the active skill set.
- Equipment slots use a symmetric 9-by-9 square grid with smaller artwork bounds. Ring 1 sits immediately left of the body armour; Ring 2 and the amulet use matching one-cell jewelry proportions immediately to its right. Weapon/offhand and gloves/boots remain balanced on opposite sides.
- The equipment panel now uses a taller 10-by-9 layout and imports all five active flask slots beneath the worn gear. Flasks use the same CDN artwork lookup, rarity styling, full raw-stat tooltip, keyboard focus, and hover interaction as armour while remaining display-only (they are not offered as armour/weapon replacement targets).
- Flask art synchronization includes PoE life, mana, hybrid, and utility flask classes. The five flask cells are centered 1-by-2 portrait rectangles. Because PoB omits a separate base-type line for affixed magic flasks, their artwork lookup extracts the embedded base name (such as Amethyst or Quicksilver Flask); unique flasks continue using their unique artwork. PoE's horizontal flask sprite sheets are cropped to the leftmost inventory frame so their empty/filled effect frames do not spill beside the flask.
- Active and support gems use direct PoE CDN artwork when available, with the generic gem glyph as an image-failure fallback. The local index currently covers 601 gems, and `npm.cmd run sync:item-art` refreshes both equipment and skill-gem art indexes.
- The hosted PoB worker loads XML and directly binds the active tree/item/skill/config objects without calling PoB's UI setters. In particular, never call `SetActiveItemSet` on an already-active set: it writes current UI/default slots back into the loaded set and can erase equipment/flask ids before calculation. Configuration modifiers are rebuilt, then calculations run until stable for three frames (up to 30).
- Headless PoB now calculates timeless jewels correctly. The Docker build expands every bundled timeless-jewel table to `.bin`, and the worker supplies the missing file-search/script-path functions used by PoB's lazy jewel loader. The attached Lethal Pride regression export now reproduces 5,979,981.114 Combined DPS instead of 56,778.121; the supplied weapon evaluates at 6,742,657.541 and the amulet at 6,765,414.997.
- A recalculated baseline that differs materially from the imported `<PlayerStat>` snapshot remains fatal: the server returns 409 and does not rank or display candidates against the wrong baseline.
- The skill panel no longer controls the equipment grid's height: a resize observer locks the scrollable gem panel to the equipment panel's natural 7-by-6 aspect ratio. CDN gem sprites are cropped to their right-side inventory gem artwork (the same style shown by PoE Wiki), with the generic glyph retained as a failure fallback.
- Support artwork lookup handles PoB's shortened names by retrying with the inventory-name `Support` suffix (for example, `Faster Attacks` resolves as `Faster Attacks Support`). Inventory gem sprite crops are horizontally centered in their frames.
- The weighted-search stat picker is a searchable autocomplete instead of a long select menu. It filters compatible stat labels and explanations while typing and supports mouse, Arrow Up/Down, Enter, and Escape interaction.
- Manual weighted-search stats combine the curated PoB-measurable definitions with a generated item-type-aware affix index. `npm.cmd run sync:trade-affixes` joins RePoE spawn tags to official PoE trade-stat IDs; the current index contains 537 affixes, including elemental and individual resistance penetration mods. PoE Wiki's API is not used because it returns an anti-bot page.
- Candidate comparison values no longer truncate after recalculation. The DPS metric receives additional width, before/after values remain visible inside the card, and two-column comparison cards begin at the wider `xl` breakpoint.
- `upgrade.rileygr.dev` is attached to the existing Vercel project without replacing `poe-upgrade-optimizer.vercel.app`. Root metadata now declares the custom hostname as its canonical and Open Graph URL. Anonymous queue identities and active-job pointers remain hostname-scoped browser local storage; old jobs do not automatically move between the two hostnames.
- Issue #44: the live `/` still returns HTTP 500 on both hostnames while `/api/leagues` returns 200, so this is not a custom-domain or certificate issue. The same 500 was reproduced in a local production bundle: loading the optimizer dashboard failed because its `tslib` CommonJS/UMD default was undefined. `vite.config.ts` now selects `tslib`'s ESM build at bundle time. The Vite 8.1.7 pin addresses a separate development-server advisory; there is no evidence that it caused this outage.
- Vercel has the existing PoB engine URL/token variables but no `UPSTASH_REDIS_REST_URL` or `UPSTASH_REDIS_REST_TOKEN`. Until matching Redis credentials are configured on Vercel and the Hugging Face worker, hosted comparisons fall back to the direct request path and are not protected by the durable queue. No engine URL, secret, provider, or deployment was changed during this review.
- `codex/portfolio-navigation` is a separate follow-up based on the issue #44 fix. The optimizer header keeps its existing branding and league indicators and adds a Riley Griffin portfolio link and an `Explore projects` disclosure. The portfolio, Gridiron, and Atlas public entry points returned HTTP 200. Relay did not resolve and is shown as unavailable without a link. The PoE row is labeled current without linking to the still-failing custom hostname. Links are static, same-tab, and omit the referrer; the header does not share session data or check project health at runtime.

## Verification

- Exact PoB 2.65 headless regression: attached Lethal Pride baseline and both supplied replacements reproduced successfully.
- Engine tests: 21 passed, including structured success/failure timing logs, durable FIFO claiming, expired-lease recovery, and Docker runtime-module coverage.
- Application tests: 66 passed, including optional copied listing-note parsing, unpriced-item evaluation, over-budget direct and durable-queue comparisons, durable payload compaction, result finalization, and one-active-job enforcement.
- ESLint passed.
- TypeScript passed.
- Production build passed (existing Vinext chunk/dynamic-import warnings only).
- `npm run test:ssr` checks the actual artifact after building with `NITRO_PRESET=vercel`: `GET /` returns 200 and renders the optimizer, `GET /api/optimize` returns 405 and `GET /api/trade/item` returns 400. The normal Nitro production build also returned 200 for `/` after the fix. No hosted comparison was submitted.
- Portfolio navigation passed headless Chromium checks against the built app at 1366px and 320px: Enter/Space, Tab, Escape restores focus, focus-out and touch outside close, correct link targets and same-tab/no-referrer requests, and no 320px horizontal overflow. Fixture build import, candidate save, and anonymous saved-queue resume still work. PoE has no signed-in layout. The Vercel artifact smoke test also checks the portfolio markup and static link list without JavaScript.
- Local browser smoke test passed with no console warnings or errors. It verified that the price field is absent, a `~b/o 10000 divine` note saves as `10000 div`, the new trade-filter helper is visible, and the 390px layout has no horizontal overflow.
- Docker image build was not run because Docker is unavailable in this desktop environment; the image preparation step was exercised directly against PoB 2.65's complete timeless-jewel dataset.

## Deployment

- The previously deployed Hugging Face timeless-jewel fix remains live and was confirmed by the user.
- Do not treat `upgrade.rileygr.dev` as ready while both public hostnames return HTTP 500 for the root page. The domain itself is valid in Vercel and its certificate is provisioned.
- The SSR fix, Vite security update, and canonical-host metadata await review and a Vercel deployment. No deployment, merge, secret rotation, or production optimization was performed.

## Next steps

1. Publish the issue #44 branch for review only after explicit permission to push. Review the SSR fix before authorizing a fresh deployment; the portfolio navigation is a separate follow-up.
2. Review access logs for suspected probing. Successful exploitation was not established; any precautionary engine-token rotation requires separate approval.
3. If the durable production queue is wanted, add the same existing free Upstash REST credentials and queue prefix to Vercel and the Hugging Face Space. This is the precise missing prerequisite; do not purchase or upgrade a service.
4. After an approved deployment, check `/`, `/api/leagues`, and an invalid job-status request on both hostnames before submitting any real optimization. Confirm the canonical URL is `https://upgrade.rileygr.dev/` and the `.vercel.app` hostname still works. Recheck the project entry points before adding any currently unavailable link.
5. After every code change, update this file with the date, summary, affected files or behavior, verification results, and remaining work.

## Maintenance convention

This file is the durable context bridge between Codex tasks and machines. Keep it concise and describe only the repository's current state. Replace stale status instead of accumulating a long session transcript.
