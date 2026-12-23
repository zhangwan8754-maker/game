// Touch-only lineup changes followed by a six-player game on the new map.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launchBrowser, phone, tapOn, PHONE } from "./phone-lib.mjs";

const browser = await launchBrowser();
mkdirSync("shots", { recursive: true });
try {
  const device = await phone(browser, process.argv[2] ?? "http://127.0.0.1:5420/");
  const { page } = device;
  const tap = (selector) => tapOn(device, selector);
  const count = async (selector, expected) => assert.equal(await page.locator(selector).count(), expected, selector);
  await device.touch.tap(PHONE.width / 2, PHONE.height / 2);
  await tap("#vbots");
  await count(".slot.bot", 3);
  await tap('[data-group=teamSize] [data-v="3"]');
  await count(".slot.bot", 5);
  await page.screenshot({ path: "shots/squads.png" });
  await tap("#clear");
  await count(".slot.vacant", 5);
  await tap(".t1 .vacant");
  await count(".t1 .slot.bot", 1);
  assert.match(await page.textContent("#start"), /1v1/);
  await tap(".t0 .vacant");
  await tap(".t1 .bot");
  await count(".t0 .slot.bot", 1);
  await count(".t1 .slot.bot", 0);
  await tap("#fill");
  await count(".slot.bot", 5);
  console.log("PASS modes, empty seats and per-team bots");
  await tap('[data-group=map] [data-v="4"]');
  await tap('[data-group=skill] [data-v="ultimate"]');
  await tap('[data-w="ricochet"]');
  assert.match(await page.textContent("#start"), /3v3/);
  await tap("#start");
  await page.waitForFunction(() => window.__ink.world?.state === "play", null, { timeout: 60000 });
  const info = await page.evaluate(() => {
    const w = window.__ink.world;
    const ps = [...w.players.values()];
    return [w.arena.def.name, w.players.get(w.localId).weapon, ps.filter(p => p.team === 0).length,
      ps.filter(p => p.team === 1).map(p => p.weapon).sort(), new Set(ps.map(p => p.pos.toArray().join())).size];
  });
  assert.deepEqual(info, ["霓虹夜市", "ricochet", 3, ["blaster", "gatling", "longshot"], 6]);
  await count("#hud .head", 6);
  await page.screenshot({ path: "shots/market.png" });
  await page.evaluate(() => {
    const w = window.__ink.world;
    w.hurt(w.players.get(w.localId), 100, 102);
  });
  await page.waitForSelector("#hud .shield:not([hidden])", { timeout: 30000 });
  await page.screenshot({ path: "shots/respawn.png" });
  await page.waitForSelector("#hud .shield[hidden]", { state: "attached", timeout: 30000 });
  assert.ok(await page.evaluate(() => [...window.__ink.world.players.values()].filter(p => p.bot).every(p => p.turf > 0)));
  await page.evaluate(() => { window.__ink.world.clock = 0.15; });
  await page.waitForSelector(".verdict");
  await count(".stats tr.me", 1);
  await count(".stats tr", 7);
  await tap("#again");
  await page.waitForFunction(() => window.__ink.world?.state === "countdown");
  assert.equal(await page.evaluate(() => window.__ink.world.players.size), 6);
  assert.deepEqual(device.errors, []);
  console.log("PASS 3v3, market, ricochet, shield, scoreboard and replay");
} finally {
  await browser.close();
}
