# Wayline: PoE Upgrade Optimizer draft

- Source of truth: [Wayline v1.0.0](https://github.com/thanksother1234-create/wayline-design-system/tree/v1.0.0), commit `ee58a18cf8495031c3564672a8fd941142025019`.
- The exact upstream stylesheet is vendored in `src/app/vendor/wayline.css`. Its LF-normalized SHA-256 is `0575852a59f83233df446bf4d9e7d4fd411fd444f381f103250406c2e86911b1`; the fixture suite checks it. App aliases and surface overrides live in `src/app/globals.css`, not in the vendored file.
- Scope: the existing dark optimizer workspace. The product keeps its game iconography, warm amber control accent, serif headings, separate rarity/affix colors, and compact comparison spacing. No new theme switch, asset host, dependency, tracking, route, storage key, or API contract. The existing portfolio disclosure and trade destinations are unchanged.
- Review the design diff against `codex/portfolio-navigation` (`d8dd561`), not against `main`. The base includes local SSR recovery and the earlier navigation draft; neither should ride along in the Wayline review. If the eventual recovery branch differs, rebase the design commit and rerun the checks.

## Reproduce locally

1. Run lint, TypeScript, the application and engine tests, and `npm run build`.
2. Set `WAYLINE_PLAYWRIGHT` to an existing Playwright ESM entry file, `WAYLINE_CHROMIUM` to a local Chromium executable, and `WAYLINE_AXE` to an existing axe-core 4.14.1 `axe.min.js`, using absolute paths. Optionally set `WAYLINE_SCREENSHOTS` to an output directory.
3. Run `node scripts/test-wayline-ui.mjs` after the build. The script uses a local HTTP server and blocks external browser requests. It intercepts and checks league/optimization calls with a fictional PoB export, two fictional candidates, a mismatch/retry, and queued/running/completed responses. It does not call PoB, Vercel, Redis, or trade services. For like-for-like baseline screenshots, build the base commit and run the script by its absolute path from that checkout with `--before`.
4. Build again with `NITRO_PRESET=vercel` and run `npm run test:ssr` to smoke-test the generated Vercel function, without deployment.

The fixture suite checks four viewport widths (320, 390, 768, 1366 CSS px), reduced-motion preferences, semantic contrast pairs, keyboard focus and Escape, touch dismissal, full before/after numerals, and unchanged navigation. axe covers empty/imported/results and the opened item dialog at 320 and 1366. Desktop and mobile screenshots cover the import overview and detailed comparisons.

## Gates and rollback

This is a local draft. Both public optimization homepages returned 500 while league API routes returned 200. Resolve [issue #44](https://github.com/thanksother1234-create/poe-upgrade-optimizer/issues/44) separately and verify live availability before any rollout. Independent review should cover 200% zoom, forced colors, real devices, screen readers and Safari/Firefox; automated Chromium checks do not establish conformance. Real optimization was not run. To roll back the design, revert its single commit and retain the separate availability/navigation changes.
