import assert from "node:assert/strict";
import { existsSync } from "node:fs";

const artifact = new URL("../.vercel/output/functions/__server.func/index.mjs", import.meta.url);
assert.ok(existsSync(artifact), "Build first with NITRO_PRESET=vercel npm run build.");
const { default: handler } = await import(artifact.href);

// Exercise the actual Vercel bundle without a deployment or optimizer job.
for (const [path, expected] of [["/", 200], ["/api/optimize", 405], ["/api/trade/item", 400]]) {
  const response = await handler.fetch(new Request(`https://upgrade.rileygr.dev${path}`), {
    waitUntil: () => {},
  });
  const body = await response.text();
  assert.equal(response.status, expected, `GET ${path}`);
  if (path === "/") {
    assert.match(body, /Find upgrades your build can/);
    const portfolio = body.match(/<nav aria-label="Portfolio"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
    assert.ok(portfolio, "The portfolio links render without JavaScript.");
    assert.deepEqual([...portfolio.matchAll(/href="([^"]+)"/g)].map((match) => match[1]), [
      "https://rileygr.dev/",
      "https://relay.rileygr.dev/",
      "https://gridiron.rileygr.dev/",
    ]);
    assert.match(portfolio, /Trail of Tears Atlas.*?Unavailable/);
    assert.equal([...portfolio.matchAll(/referrerPolicy="no-referrer"/gi)].length, 3);
    assert.match(portfolio, /aria-current="page"[^>]*>PoE Upgrade Optimizer/);
    assert.doesNotMatch(portfolio, /target="_blank"/);
  }
  console.log(`GET ${path} ${response.status}`);
}
