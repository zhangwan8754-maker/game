// End-to-end mode selection, objective HUD, opposite turf lead, results and rematch.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launchBrowser, phone, tapOn, PHONE } from "./phone-lib.mjs";

mkdirSync("shots", { recursive: true });
const browser = await launchBrowser();
try {
  const device = await phone(browser, process.argv[2] ?? "http://127.0.0.1:5420/");
  const { page } = device;
  const tap = (s) => tapOn(device, s);
  const shot = (s) => page.screenshot({ path: `shots/control-${s}.png` });
  const playing = () => page.waitForFunction(() => window.__ink.world?.state === "play", null, { timeout: 60000 });
  await device.touch.tap(PHONE.width / 2, PHONE.height / 2);
  await tap("#vbots");
  const mode = "[data-group=mode]";
  assert.equal(await page.locator(mode + " .sel").getAttribute("data-v"), "turf");
  await tap(mode + " [data-v=control]");
  await tap("#clear");
  await shot("setup");
  await tap("#start");
  await playing();
  await page.waitForSelector("#hud .point:not([hidden])");
  await shot("approach");
  const memory = () => page.evaluate(() => window.__ink.renderMemory);
  const before = await memory();
  await page.evaluate(() => {
    const w = window.__ink.world;
    const p = w.players.get(w.localId);
    // Put the test player on the hill during solo practice. B leads on turf.
    p.pos.set(0, w.arena.height(0, 0), -1);
    w.paint.splat(10, 5, 5, 1, 12);
  });
  await page.waitForFunction(() => window.__ink.world.point.taking === 0);
  await shot("taking");
  await page.waitForFunction(() => window.__ink.world.point.scores[0] >= 2);
  await shot("scoring");
  assert.match(await page.innerText("#hud .point .a"), /A [2-9]/);
  assert.match(await page.innerText("#hud .point b"), /得分/);
  await page.evaluate(() => { window.__ink.world.clock = 0.25; });
  await page.waitForSelector(".verdict");
  assert.match(await page.innerText(".verdict"), /胜利/);
  assert.match(await page.innerText("#ra"), /分/);
  assert.equal(await page.innerText("#rb"), "0 分");
  assert.match(await page.innerText(".stats"), /在点秒数/);
  await page.waitForTimeout(1700);
  await shot("final");
  await tap("#again");
  await playing();
  assert.deepEqual(await page.evaluate(() => window.__ink.world.point.scores), [0, 0]);
  const after = await memory();
  assert.ok(after.geometries <= before.geometries && after.textures <= before.textures, JSON.stringify({ before, after }));
  console.log("PASS control selection, capture, score over turf, rematch reset and GPU cleanup", { before, after });
  await page.evaluate(() => { window.__ink.world.clock = 0.2; });
  await page.waitForSelector(".verdict");
  assert.match(await page.innerText(".verdict"), /平局/);
  await tap("#menu");
  await tap("#vbots");
  await tap(mode + " [data-v=turf]");
  await tap("#fill");
  await tap("#start");
  await playing();
  assert.equal(await page.evaluate(() => window.__ink.world.point), null);
  assert.ok(await page.locator("#hud .point").isHidden());
  assert.deepEqual(device.errors, []);
  console.log("PASS tied match and switching back to turf");
} finally {
  await browser.close();
}
