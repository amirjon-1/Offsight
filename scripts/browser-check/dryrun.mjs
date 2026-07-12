// Automated 4-case dry-run of the OffSight frontend. For each demo case it
// selects the chip, jumps to the action frame, runs Analyze, then screenshots
// the full UI and records console errors + key verdict facts.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(__dirname, "shots");
mkdirSync(SHOTS, { recursive: true });

const APP = process.env.APP_URL || "http://localhost:5173";
const CASES = ["SNGS-120", "SNGS-117", "SNGS-134", "SNGS-119"];

const run = async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));

  await page.goto(APP, { waitUntil: "networkidle" });
  await page.waitForSelector(".case-chip", { timeout: 10000 });

  for (const id of CASES) {
    const before = errors.length;
    console.log(`\n=== ${id} ===`);
    try {
      await page.getByRole("button", { name: new RegExp(id) }).click();
      await page.waitForSelector(".pitch", { timeout: 10000 });
      await page.getByRole("button", { name: /jump to call/i }).click();
      await page.getByRole("button", { name: /^Analyze$/i }).click();

      // Wait for EITHER a populated verdict OR an error message.
      await page.waitForFunction(
        () => {
          const v = document.querySelector(".verdict-value");
          const e = document.querySelector(".verdict-panel .bad");
          return (v && v.textContent.trim()) || (e && e.textContent.trim());
        },
        null,
        { timeout: 120000 }
      );

      const errText = await page
        .locator(".verdict-panel .bad")
        .first()
        .textContent()
        .catch(() => null);
      const hasVerdict = (await page.locator(".verdict-value").count()) > 0;

      // Expand every reasoning-chain step for a fuller screenshot.
      for (const h of await page.locator(".trace-head").all())
        await h.click().catch(() => {});

      if (hasVerdict) {
        const verdict = await page.locator(".verdict-value").first().textContent();
        const conf = await page.locator(".verdict-conf").first().textContent();
        const badge = await page.locator(".guard-badge").count();
        const warnings = await page.locator(".warn").allTextContents();
        const overlay = await page.locator("text=offside line").count();
        console.log(`verdict: ${verdict?.trim()} | ${conf?.trim()}`);
        console.log(`override badge: ${badge ? "YES" : "no"}`);
        console.log(`offside overlay drawn: ${overlay ? "YES" : "no"}`);
        if (warnings.length) console.log(`warnings: ${warnings.join(" | ")}`);
      } else {
        console.log(`ERROR STATE shown in UI: ${errText}`);
      }
    } catch (e) {
      console.log(`FAILED: ${e.message.split("\n")[0]}`);
    }
    await page.screenshot({ path: path.join(SHOTS, id + ".png"), fullPage: true });
    const newErrs = errors.slice(before);
    console.log(`console errors during case: ${newErrs.length}`);
    newErrs.forEach((e) => console.log("   ! " + e));
    // Ease the free-tier tokens-per-minute budget between cases.
    if (id !== CASES[CASES.length - 1]) await page.waitForTimeout(55000);
  }

  console.log(`\nTOTAL console errors: ${errors.length}`);
  await browser.close();
};

run().catch((e) => {
  console.error("dry-run failed:", e);
  process.exit(1);
});
