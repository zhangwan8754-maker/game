// Browser coverage of expedition flow. Only the room objective and countdown are accelerated.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launchBrowser, phone, tapOn } from "./phone-lib.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:5420/";
const browser = await launchBrowser();
mkdirSync("shots", { recursive: true });
try {
  const d = await phone(browser, url);
  const p = d.page;
  const snap = name => p.screenshot({ path: "shots/dive-" + name + ".png" });
  const tap = sel => tapOn(d, sel);
  const play = async () => {
    await p.waitForFunction(() => window.__ink.world?.state === "countdown");
    await p.evaluate(() => { window.__ink.world.clock = 0.1; });
    await p.waitForFunction(() => window.__ink.world?.state === "play");
  };
  await snap("home");
  await tap("#dive");
  await snap("entry");
  await p.fill("#dive-seed", "123456");
  await p.selectOption("#dive-weapon", "ricochet");
  await tap("#begin-dive");
  const options = () => p.locator("[data-chip]").evaluateAll(nodes => nodes.map(n => n.dataset.chip));
  const first = await options();
  assert.equal(new Set(first).size, 3);
  await snap("chips");
  for (let floor = 1; floor <= 5; floor++) {
    await p.waitForSelector("[data-chip]");
    await tap("[data-chip]");
    if (floor === 1) {
      await p.waitForSelector("[data-door]");
      const save = await p.evaluate(() => localStorage.getItem("inkrush.dive.v1"));
      await p.reload();
      await tap("#dive");
      await tap("#continue-dive");
      await p.waitForSelector("[data-door]");
      assert.equal(await p.evaluate(() => localStorage.getItem("inkrush.dive.v1")), save);
      await snap("route");
    }
    if (floor === 5) await snap("boss-route");
    await tap(floor === 5 ? "[data-door='0']" : "[data-door='1']");
    await play();
    assert.equal(await p.evaluate(() => window.__ink.world.players.get(0).weapon), "ricochet");
    assert.equal(await p.evaluate(() => localStorage.getItem("inkrush.dive.v1")), "");
    if (floor === 1) {
      await tap("#pause");
      assert.equal(await p.locator("#retry").count(), 0);
      assert.match(await p.innerText(".rack.effects"), /伤害减少 35%/);
      await snap("pause");
      await tap("#resume");
      await p.waitForSelector(".dive-hud.alert");
      await snap("strike");
    }
    if (floor === 5) {
      await p.evaluate(() => { window.__ink.world.hurt(window.__ink.world.players.get(100), 231, 0); });
      await p.waitForFunction(() => window.__ink.world?.dive.phaseTwo);
      await p.waitForSelector(".dive-hud.alert");
      await snap("boss");
    }
    await p.evaluate(() => {
      const w = window.__ink.world;
      const goal = w.dive.room.goal, target = w.dive.room.target;
      if (goal === "boss") w.hurt(w.players.get(100), 999, 0);
      else if (goal === "paint") w.players.get(0).turf = target;
      else if (goal === "hold") w.point.scores[0] = target;
      else w.players.get(0).kills = target;
    });
  }
  await p.waitForSelector("#replay-dive");
  assert.match(await p.innerText(".dive-title"), /远征成功/);
  assert.equal(await p.locator(".rack span").count(), 9);
  await snap("final");
  await tap("#replay-dive");
  await p.waitForSelector("[data-chip]");
  assert.deepEqual(await options(), first);
  assert.equal(await p.locator(".rack span").count(), 0);
  await tap("[data-chip]");
  await tap("[data-door='0']");
  await play();
  await p.evaluate(() => { window.__ink.world.clock = 0.05; });
  await p.waitForSelector("#replay-dive");
  assert.match(await p.innerText(".dive-title"), /时间耗尽/);
  await tap("#dive-back");
  await tap("#run");
  await play();
  assert.deepEqual(await p.evaluate(() => {
    const w = window.__ink.world;
    return [!!w.dive, w.players.size, w.players.get(0).weapon, !!w.point.relay];
  }), [false, 4, "blaster", true]);
  const direct = new URL(url);
  direct.searchParams.set("dive", "123456");
  await p.goto(direct.href);
  assert.equal(await p.inputValue("#dive-seed"), "123456");
  await tap("#begin-dive");
  await tap("[data-chip=anchor]");
  await tap("#dive-back");
  await tap("#dive");
  await tap("#begin-dive");
  assert.equal(await p.innerText("#begin-dive"), "确认覆盖");
  await tap("#continue-dive");
  await tap("[data-door='1']");
  await play();
  await tap("#pause");
  await tap("#abandon");
  assert.match(await p.innerText("#abandon"), /确认放弃/);
  await tap("#abandon");
  await tap("#dive");
  assert.equal(await p.locator("#continue-dive").count(), 0);
  assert.deepEqual(d.errors, []);
  console.log("PASS five floors, seeded draft, resume, power chips, hazard HUD, boss, replay, loss and tour isolation");
} finally {
  await browser.close();
}
