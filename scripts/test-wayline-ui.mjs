import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";

// Use an existing Playwright/Chromium and axe installation. No project
// dependency or production endpoint is needed for this fixture suite.
const { WAYLINE_PLAYWRIGHT, WAYLINE_CHROMIUM, WAYLINE_AXE, WAYLINE_SCREENSHOTS } = process.env;
assert.ok(WAYLINE_PLAYWRIGHT && WAYLINE_CHROMIUM, "Set WAYLINE_PLAYWRIGHT and WAYLINE_CHROMIUM to local absolute paths.");
const { chromium } = await import(pathToFileURL(WAYLINE_PLAYWRIGHT).href);
const baselineOnly = process.argv.includes("--before");
if (!baselineOnly) assert.ok(WAYLINE_AXE, "Set WAYLINE_AXE to a local axe.min.js.");
if (!baselineOnly) {
  const source = await readFile(new URL("../src/app/vendor/wayline.css", import.meta.url), "utf8");
  const hash = createHash("sha256").update(source.replaceAll("\r\n", "\n")).digest("hex");
  assert.equal(hash, "0575852a59f83233df446bf4d9e7d4fd411fd444f381f103250406c2e86911b1", "Keep the upstream v1.0.0 stylesheet unchanged.");
}
if (WAYLINE_SCREENSHOTS) await mkdir(WAYLINE_SCREENSHOTS, { recursive: true });

const equipment = [
  ["Weapon 1", "Wands", "RARE", "Ember Quill", "Kinetic Wand", "17% increased Attack Speed"],
  ["Body Armour", "Body Armours", "UNIQUE", "The Iron Fortress", "Crusader Plate", "+80 to Strength"],
  ["Helmet", "Helmets", "RARE", "Ash Guard", "Eternal Burgonet", "+70 to maximum Life"],
  ["Boots", "Boots", "MAGIC", "Fleet Two-Toned Boots", "Two-Toned Boots", "30% increased Movement Speed"],
  ["Ring", "Rings", "RARE", "Cinder Loop", "Amethyst Ring", "+24% to Chaos Resistance"],
  ["Flask 1", "Utility Flasks", "UNIQUE", "Dying Sun", "Ruby Flask", "25% increased Area of Effect during Effect"],
];
const baseline = {
  totalDps: 6742657, effectiveHitPool: 36186, physicalMaxHit: 12012, elementalMaxHit: 19765,
  chaosMaxHit: 12500, life: 4800, energyShield: 0, armour: 34000, evasion: 0, spellSuppression: 0,
  fireResistance: 75, coldResistance: 75, lightningResistance: 75, chaosResistance: 28,
};
const xml = `<PathOfBuilding>
<Build level="98" className="Marauder" ascendClassName="Juggernaut" mainSocketGroup="1">
<PlayerStat stat="CombinedDPS" value="${baseline.totalDps}"/>
<PlayerStat stat="TotalEHP" value="${baseline.effectiveHitPool}"/>
<PlayerStat stat="PhysicalMaximumHitTaken" value="${baseline.physicalMaxHit}"/>
</Build>
<Skills activeSkillSet="1"><SkillSet id="1"><Skill slot="Body Armour" label="Kinetic Blast"><Gem level="20" nameSpec="Kinetic Blast" skillId="KineticBlast"/><Gem level="20" nameSpec="Faster Attacks Support" skillId="SupportFasterAttacks"/></Skill></SkillSet></Skills>
<Items activeItemSet="1">${equipment.map(([, type, rarity, name, base, mod], i) => `<Item id="${i+1}">\nItem Class: ${type}\nRarity: ${rarity}\n${name}\n${base}\nItem Level: 85\nImplicits: 0\n${mod}\n</Item>`).join("")}
<ItemSet id="1">${equipment.map(([slot], i) => `<Slot itemId="${i+1}" name="${slot}"/>`).join("")}</ItemSet></Items></PathOfBuilding>`;
const candidate = (name, price) => `Item Class: Wands\nRarity: Rare\n${name}\nKinetic Wand\n--------\nItem Level: 87\n--------\n20% increased Attack Speed\n+38% to Global Critical Strike Multiplier\n--------\nNote: ~price ${price} divine`;
const sampleNames = ["Searing Current", "Ashen Meridian"];
const evaluation = (name, i) => ({
  slot: "weapon", item: { id: `fixture-${i}`, name, baseType: "Kinetic Wand", rarity: "rare", slot: "weapon", price: { amount: i + 1, currency: "divine" }, modifiers: [{ label: "20% increased Attack Speed", value: 20 }, { label: "+38% to Global Critical Strike Multiplier", value: 38 }] },
  currentItem: { id: "equipped-1", name: "Ember Quill", baseType: "Kinetic Wand", rarity: "rare", modifiers: [] },
  metrics: { ...baseline, totalDps: i ? 6987654 : 7654321, effectiveHitPool: i ? 32800 : 36186, physicalMaxHit: i ? 11462 : 12012 },
  changes: {}, verification: "pob", priceInChaos: (i + 1) * 150, score: i ? 2.64 : 8.79,
  verdict: i ? "mixed" : "upgrade", qualified: !i, rejectionReasons: i ? ["Lowers physical max hit for the selected goal."] : [],
  explanation: "More damage without lowering effective hit pool or physical max hit.",
});
const evaluations = sampleNames.map(evaluation);
const result = { recommendations: [evaluations[0]], candidateEvaluations: evaluations, combinations: [], budgetInChaos: 750, baselineMetrics: baseline, verification: "pob", dpsMetric: "CombinedDPS", engineVersion: "PoB fixture", evaluatedCandidates: 2 };
const host = "127.0.0.1";
const child = spawn(process.execPath, [".output/server/index.mjs"], { env: { ...process.env, HOST: host, PORT: "0", NITRO_HOST: host, NITRO_PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] });
const origin = new Promise((resolve, reject) => {
  child.stdout.on("data", (chunk) => {
    const url = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (url) resolve(url);
  });
  child.on("error", reject);
  child.on("exit", (code) => reject(Error(`Fixture server exited: ${code}`)));
});
const snapshot = (page, suffix) => WAYLINE_SCREENSHOTS
  ? page.screenshot({ path: join(WAYLINE_SCREENSHOTS, `${baselineOnly ? "before" : "after"}-${suffix}.png`), animations: "disabled" })
  : undefined;

async function assertNoOverflow(page, state) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0, `${state} at ${page.viewportSize().width}px`);
}

async function audit(page, label) {
  if (!await page.evaluate(() => Boolean(window.axe))) await page.addScriptTag({ path: WAYLINE_AXE });
  const violations = await page.evaluate(async () => {
    const { violations } = await window.axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } });
    return violations.map(({ id, nodes }) => ({ id, selectors: nodes.map((node) => node.target) }));
  });
  assert.deepEqual(violations, [], `axe ${label} at ${page.viewportSize().width}px`);
  console.log(`axe ${label} ${page.viewportSize().width}px: 0 violations`);
}

async function assertContrast(page) {
  const ratios = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    function luminance(token) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = style.getPropertyValue(token).trim();
      context.fillRect(0, 0, 1, 1);
      const rgb = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    }
    return [["--foreground", "--background", 4.5], ["--muted-foreground", "--card", 4.5],
      ["--primary-foreground", "--primary", 4.5], ["--destructive", "--card", 4.5],
      ["--ring", "--card", 3], ["--input", "--background", 3]].map(([front, back, minimum]) => {
      const a = luminance(front);
      const b = luminance(back);
      return { front, back, minimum, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
    });
  });
  for (const { front, back, minimum, ratio } of ratios) assert.ok(ratio >= minimum, `${front} on ${back}: ${ratio.toFixed(2)} < ${minimum}`);
}

async function checkCancellation(browser, local) {
  const key = "poe-optimizer-active-job";
  const failures = [];
  const scenarios = process.argv.includes("--cancel-recovery") ? ["recover"] : ["delay", "restore", "late", "exhaust", "recover"];
  for (const scenario of scenarios) {
    const outage = "The optimization queue is temporarily unavailable. Please try again later.";
    const page = await browser.newPage({ viewport: { width: 390, height: 840 } });
    const late = Promise.withResolvers();
    let submits = 0, reads = 0, deletes = 0;
    const status = (jobId, state) => ({ jobId, state, league: "Standard", position: 3, pollAfterMs: 10000 });
    await page.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== local) return route.abort();
      if (url.pathname === "/api/leagues") return route.fulfill({ json: { leagues: [], currentLeague: "Standard" } });
      if (url.pathname === "/api/optimize") return route.fulfill({ json: status(++submits === 1 ? "A" : "B", "queued") });
      if (url.pathname === "/api/optimize/jobs/B") return route.fulfill({ json: status("B", "queued") });
      if (url.pathname === "/api/optimize/jobs/A") {
        if (request.method() === "DELETE") {
          deletes++;
          if (scenario === "recover") return route.fulfill({ status: 503, json: { error: outage } });
          return route.fulfill({ json: status("A", "cancelled") });
        }
        reads++;
        if (scenario === "recover" && reads === 2) {
          await late.promise;
          return route.fulfill({ json: { ...status("A", "completed"), result } });
        }
        if (scenario === "late") {
          await late.promise;
          return route.fulfill({ json: { ...status("A", "completed"), result } });
        }
        return route.fulfill({ status: 503, json: { error: scenario === "recover" ? outage : "Fixture outage" } });
      }
      if (url.pathname.startsWith("/api/") || request.method() !== "GET") return route.abort();
      return route.continue();
    });
    if (scenario === "restore") await page.addInitScript(k => localStorage.setItem(k, "A"), key);
    // Exercise the ownership fence even if a transport ignores cancellation.
    if (scenario === "late") await page.addInitScript(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = (url, options) => String(url).endsWith("/jobs/A") && !options?.method
        ? fetch(url, { ...options, signal: undefined }) : fetch(url, options);
    });
    const firstRead = page.waitForRequest(request => request.url().endsWith("/jobs/A"));
    await page.goto(local, { waitUntil: "networkidle" });
    const compare = page.getByRole("button", { name: "Compare 1 candidate", exact: true });
    if (scenario !== "restore") {
      await page.locator("#pob").fill(deflateSync(xml).toString("base64url"));
      await page.getByRole("button", { name: "Import my build" }).click();
      await page.locator("#candidate-text").fill(candidate(sampleNames[0], 1));
      await page.getByRole("button", { name: "Save this candidate" }).click();
      await compare.click({ timeout: 5000 });
    }
    const first = await firstRead;
    if (scenario !== "late") assert.equal((await first.response()).status(), 503);
    await page.waitForTimeout(100);
    assert.equal(reads, 1);
    if (scenario !== "exhaust") {
      await page.getByRole("button", { name: /^Cancel( comparison)?$/ }).click();
      if (scenario === "recover") {
        await page.getByText(outage, { exact: false }).waitFor();
        late.resolve();
        await page.getByRole("heading", { name: "Here's what PoB calculated" }).waitFor();
        const saved = await page.evaluate(k => localStorage.getItem(k), key);
        const stale = await page.getByText("Optimization failed", { exact: true }).count();
        console.log({ scenario, reads, deletes, submits, saved, ranked: true, stale });
        assert.deepEqual({ reads, deletes, submits, saved, stale }, { reads: 2, deletes: 1, submits: 1, saved: null, stale: 0 });
        assert.equal(await page.getByText(outage, { exact: false }).count(), 0);
        await page.close();
        continue;
      }
      await page.getByText(/The queued comparison was cancelled/).waitFor();
      if (scenario === "late") {
        await compare.click();
        await page.waitForFunction(k => localStorage.getItem(k) === "B", key);
        late.resolve();
      }
    }
    await page.waitForTimeout(2300);
    const saved = await page.evaluate(k => localStorage.getItem(k), key);
    const body = await page.locator("body").innerText();
    const ok = scenario === "exhaust"
      ? reads === 2 && submits === 1 && saved === "A" && body.includes("temporarily unavailable") && !body.includes("Fixture outage")
      : deletes === 1 && reads === 1 && (scenario === "late"
        ? saved === "B" && submits === 2 && await page.getByRole("button", { name: "Cancel comparison" }).isVisible()
        : saved === null && body.includes("The queued comparison was cancelled"));
    console.log({ scenario, reads, deletes, submits, saved, ok });
    if (!ok) failures.push(scenario);
    await page.close();
  }
  assert.deepEqual(failures, []);
}

let browser;
try {
  const local = await Promise.race([origin, new Promise((_, reject) => setTimeout(() => reject(Error("Run npm run build first; fixture server failed to start.")), 8000).unref())]);
  browser = await chromium.launch({ executablePath: WAYLINE_CHROMIUM, headless: true, args: ["--disable-background-networking"] });
  if (process.argv.includes("--queue-races")) await checkCancellation(browser, local);
  else for (const width of baselineOnly ? [1366, 390] : [1366, 768, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: width < 500 ? 840 : 960 }, hasTouch: width < 500, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let submits = 0;
    let polls = 0;
    let interrupted = false;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== local) return route.abort();
      if (url.pathname === "/api/leagues") return route.fulfill({ json: { leagues: [{ id: "Standard", name: "Standard", realm: "pc", startAt: "2013-01-23T21:00:00Z", endAt: null }], currentLeague: "Standard", source: "official" } });
      if (url.pathname === "/api/optimize") {
        const payload = route.request().postDataJSON();
        assert.match(payload.buildXml, /Ember Quill/);
        assert.equal(payload.candidates.length, 2);
        assert.deepEqual(payload.budget, { amount: 5, currency: "divine" });
        assert.equal(payload.league, "Standard");
        assert.ok(route.request().headers()["x-poe-client-id"]);
        submits++;
        if (!baselineOnly && submits === 1) return route.fulfill({ status: 409, json: { error: "Fixture baseline mismatch. Check the active PoB setup." } });
        return route.fulfill({ json: { jobId: "fixture-job", league: "Standard", state: "queued", position: 3, queued: 4, active: 1 } });
      }
      if (url.pathname === "/api/optimize/jobs/fixture-job") {
        if (!baselineOnly && polls === 2 && !interrupted) {
          interrupted = true;
          return route.fulfill({ status: 503, json: { error: "Queue temporarily unavailable" } });
        }
        polls++;
        const state = polls === 1 ? "queued" : polls === 2 ? "running" : "completed";
        return route.fulfill({ json: { jobId: "fixture-job", league: "Standard", state, position: 3, queued: 4, active: 1, pollAfterMs: 900, startedAt: new Date().toISOString(), result: state === "completed" ? result : undefined } });
      }
      if (url.pathname.startsWith("/api/") || url.pathname === "/_next/image" || route.request().method() !== "GET") return route.abort();
      return route.continue();
    });
    if (!baselineOnly && (width === 1366 || width === 390)) {
      // Hold hydration until a user has entered a code in the server-rendered field.
      const relicXml = xml.replace("Rarity: UNIQUE", "Rarity: RELIC");
      const code = deflateSync(relicXml).toString("base64url");
      const scripts = Promise.withResolvers();
      const holdScript = async (route) => {
        await scripts.promise;
        await route.fallback();
      };
      await page.route("**/*.js", holdScript);
      try {
        await page.goto(local, { waitUntil: "commit" });
        await page.locator("#pob").fill(code);
      } finally {
        scripts.resolve();
        await page.unroute("**/*.js", holdScript);
      }
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator("#pob").inputValue() === code, true, "Keep the export across hydration");
      await page.locator("#pob").press("Tab");
      await page.keyboard.press("Enter");
      await page.getByText("Build ready").waitFor({ timeout: 5000 });
      assert.equal(submits, 0);
      console.log(`${width}px: pre-hydration import passed`);
    }
    assert.equal((await page.goto(local)).status(), 200);
    await page.getByRole("combobox", { name: /League|Standard/i }).or(page.getByRole("combobox")).first().waitFor();
    const screenshotWidth = width === 1366 || width === 390;
    if (screenshotWidth) await snapshot(page, `${width}-overview`);
    if (!baselineOnly) {
      await assertNoOverflow(page, "Empty");
      assert.equal(await page.locator("html").getAttribute("data-product"), "optimizer");
      assert.equal(await page.locator("html").getAttribute("data-mode"), "dark");
      assert.match(await page.locator("html").evaluate((el) => getComputedStyle(el).getPropertyValue("--wl-fast").trim()), /^0m?s$/);
      assert.equal(await page.locator("html").evaluate((el) => getComputedStyle(el).scrollBehavior), "auto");
      if (width === 1366) await assertContrast(page);
      if (width === 1366 || width === 320) await audit(page, "empty/import");
      const shortlist = page.getByRole("button", { name: "Import my build" });
      await page.locator("#pob").fill("invalid fictional export");
      await shortlist.click();
      await page.getByText("Import failed").waitFor();
      assert.equal(await page.locator("#pob").inputValue(), "invalid fictional export");
    }
    await page.locator("#pob").fill(deflateSync(xml).toString("base64url"));
    await page.getByRole("button", { name: "Import my build" }).click();
    await page.getByText("Build ready").waitFor();
    for (const [i, name] of sampleNames.entries()) {
      await page.locator("#candidate-text").fill(candidate(name, i + 1));
      await page.getByRole("button", { name: "Save this candidate" }).click();
    }
    const compare = page.getByRole("button", { name: "Compare 2 candidates" });
    await compare.click();
    if (!baselineOnly) {
      await page.getByText("Fixture baseline mismatch.", { exact: false }).waitFor();
      await assertNoOverflow(page, "Error");
      await compare.click();
    }
    await page.getByText("You are number 3 in the queue").waitFor();
    if (!baselineOnly) await assertNoOverflow(page, "Queue");
    await page.getByText(/^Processing for \d+ second/).waitFor();
    await page.getByRole("heading", { name: "Here's what PoB calculated" }).waitFor();
    if (!baselineOnly) {
      assert.ok(interrupted);
      assert.equal(submits, 2, "The status retry must not submit another comparison");
    }
    assert.equal(await page.evaluate(() => localStorage.getItem("poe-optimizer-active-job")), null);
    const comparisonHeading = page.getByRole("heading", { name: "See exactly what PoB found" });
    await comparisonHeading.evaluate((el) => {
      const chromeHeight = document.querySelector("header").getBoundingClientRect().height;
      window.scrollBy({ top: el.getBoundingClientRect().top - chromeHeight - 20, behavior: "instant" });
    });
    if (screenshotWidth) await snapshot(page, `${width}-results`);
    if (!baselineOnly) {
      await assertNoOverflow(page, "Results");
      const metric = page.locator(".poe-metric").filter({ hasText: "Combined DPS" }).first();
      const values = metric.locator(".poe-metric-value");
      assert.deepEqual(await values.allTextContents(), ["6,742,657", "7,654,321"]);
      const [before, after] = [await values.first().boundingBox(), await values.last().boundingBox()];
      assert.ok(width > 390 ? after.x > before.x : after.y > before.y, "Full values should stack on phones and align across on larger screens.");
      if (width === 1366 || width === 320) await audit(page, "imported/results");
      const details = page.getByRole("button", { name: /View all stats for Searing Current/i });
      await details.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Searing Current" });
      await dialog.waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Close");
      if (width === 1366 || width === 320) await audit(page, "open item dialog");
      await page.keyboard.press("Shift+Tab");
      assert.equal(await page.locator('dialog[open]').evaluate((el) => el.contains(document.activeElement) || document.activeElement === document.body), true);
      await dialog.getByRole("button", { name: "Close" }).focus();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await details.evaluate((el) => document.activeElement === el), true);
      if (width < 500) {
        await details.tap();
        await dialog.getByRole("button", { name: "Close" }).tap();
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await details.evaluate((el) => document.activeElement === el), true);
      }
      const nav = page.getByRole("navigation", { name: "Portfolio" });
      const summary = nav.locator("summary");
      await summary.focus();
      await page.keyboard.press("Space");
      assert.equal(await summary.evaluate((el) => el.parentElement.open), true);
      const relay = nav.getByRole("link", { name: "Relay Engineering" });
      const gridiron = nav.getByRole("link", { name: "Gridiron" });
      assert.match(await nav.getByText("Trail of Tears Atlas").innerText(), /Unavailable/);
      assert.equal(await nav.getByRole("link", { name: /Atlas|PoE Upgrade Optimizer/ }).count(), 0);
      assert.match(await nav.locator('[aria-current="page"]').innerText(), /PoE Upgrade Optimizer/);
      await page.keyboard.press("Tab");
      assert.equal(await relay.evaluate((el) => el === document.activeElement), true);
      await page.keyboard.press("Tab");
      assert.equal(await gridiron.evaluate((el) => el === document.activeElement), true);
      await page.keyboard.press("Escape");
      assert.equal(await summary.evaluate((el) => !el.parentElement.open && document.activeElement === el), true);
      assert.deepEqual(await nav.locator("a").evaluateAll((links) => links.map((link) => [link.href, link.target, link.referrerPolicy])), [
        ["https://rileygr.dev/", "", "no-referrer"],
        ["https://relay.rileygr.dev/", "", "no-referrer"],
        ["https://gridiron.rileygr.dev/", "", "no-referrer"],
      ]);
    }
    assert.deepEqual(errors, []);
    console.log(`${width}px: ${baselineOnly ? "baseline captures and fixture" : "overflow, import, retry, queue, results and keyboard"} passed`);
    await page.close();
  }
} finally {
  await browser?.close();
  child.kill();
}
