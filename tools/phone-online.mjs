// Four or six emulated phones share one room and should agree on turf and results.
// Needs a PeerJS broker the browsers can reach, e.g. a local one:
//   npx peer --port 9000 --host 127.0.0.1
//   node tools/phone-online.mjs "http://127.0.0.1:5420/?broker=ws://127.0.0.1:9000/" [seconds] [team size: 2 or 3] [turf|control|relay]
import { mkdirSync } from "node:fs";
import { launchBrowser, phone, tapOn } from "./phone-lib.mjs";

const URL = process.argv[2] ?? "http://127.0.0.1:5420/?broker=ws://127.0.0.1:9000/";
const SECS = +(process.argv[3] ?? 15);
const SIZE = process.argv[4] === "3" ? 3 : 2;
const relay = process.argv[5] === "relay";
const control = process.argv[5] === "control";
mkdirSync("shots", { recursive: true });
const ok = [];
const check = (name, v, info = "") => {
  ok.push(v);
  console.log(v ? "PASS" : "FAIL", name, info);
};

const browser = await launchBrowser();
// Everyone brings one of the newer weapons: pellets, spin-up, bursts and brushing all go over the wire.
const WEAPONS = ["cannon", "scatter", "gatling", "brush"];
if (SIZE === 3) WEAPONS.push("blaster", "ricochet");
const H = await phone(browser, URL, { weapon: WEAPONS[0] });

await tapOn(H, "#online");
await tapOn(H, "#create");
await H.page.waitForFunction(() => document.querySelector(".status")?.textContent.includes("房间已开好"), null, { timeout: 30000 });
const link = await H.page.textContent("#link");
check("host opened a room", /room=[A-Z0-9]{5}/.test(link) && link.includes("broker="), link);

if (SIZE === 3) await tapOn(H, '[data-group=teamSize] [data-v="3"]');
const G = [];
for (let k = 0; k < SIZE * 2 - 1; k++) G.push(await phone(browser, link, { weapon: WEAPONS[k + 1] }));
await H.page.waitForFunction(n => document.querySelectorAll(".slot.human").length === n, SIZE * 2, { timeout: 60000 });
check(`all ${SIZE * 2} humans in the lobby`, true);
if (SIZE === 3) check("protect occupied seats", await H.page.locator('[data-group=teamSize] [data-v="2"]').isDisabled());
if (control || relay) {
  const selector = `[data-group=mode] [data-v="${process.argv[5]}"]`;
  await tapOn(H, selector);
  await Promise.all(G.map(g => g.page.waitForSelector(selector + ".sel:disabled")));
  check("only the host sets the rule and all guests see it", true);
}
await H.page.screenshot({ path: "shots/online-lobby.png" });

// An extra phone is turned away in either mode.
const late = await phone(browser, link);
await late.page.waitForFunction(() => document.querySelector(".card h1")?.textContent.includes("出了点问题"), null, { timeout: 90000 }).catch(() => undefined);
const lateMsg = await late.page.textContent(".card p").catch(() => "");
check("an extra player is turned away", lateMsg.includes("已满"), lateMsg);
await late.page.close();

await tapOn(H, "#start");
const all = [H, ...G];
await Promise.all(all.map((x) => x.page.waitForFunction(() => window.__ink.world?.state === "play", null, { timeout: 90000 })));
const teams = await H.page.evaluate(() => [...window.__ink.world.players.values()].map((p) => `${p.team}${p.bot ? "b" : "h"}`).sort().join(","));
check(`match: ${SIZE} humans a side, no bots`, teams === [...Array(SIZE).fill("0h"), ...Array(SIZE).fill("1h")].join(","), teams);
const held = await H.page.evaluate(() => [...window.__ink.world.players.values()].map((p) => p.weapon).sort().join(","));
check("each phone holds its weapon", held === [...WEAPONS].sort().join(","), held);
await H.page.evaluate(() => {
  const w = window.__ink.world;
  window.__seen = new Set();
  const emit = w.emit.bind(w);
  w.emit = (e) => {
    if (e.k === "shot" || e.k === "stripe") window.__seen.add(w.players.get(e.id ?? e.by)?.weapon);
    if (e.k === "boom") window.__seen.add("boom");
    emit(e);
  };
});

if (control) {
  // Move two otherwise idle players. Positions travel through the normal network path.
  const at = (phone, z) => phone.page.evaluate(z => {
    const w = window.__ink.world;
    w.players.get(w.localId).pos.set(0, w.arena.height(0, z), z);
  }, z);
  const waitAll = f => Promise.all(all.map(x => x.page.waitForFunction(f, null, { timeout: 60000 })));
  const teams = await Promise.all(G.map(g => g.page.evaluate(() => {
    const w = window.__ink.world;
    return w.players.get(w.localId).team;
  })));
  const rival = G[teams.indexOf(1)];
  await at(H, -1);
  await waitAll(() => window.__ink.world.point.scores[0] > 0);
  await at(rival, 1);
  await waitAll(() => window.__ink.world.point.contested);
  check("capture and contest reach all phones", true);
  await at(H, -17);
  await waitAll(() => window.__ink.world.point.scores[1] > window.__ink.world.point.scores[0]);
  check("guest can retake the point", true);
  await at(rival, 17);
}

if (relay) {
  const waitAll = f => Promise.all(all.map(x => x.page.waitForFunction(f, null, { timeout: 60000 })));
  const paint = async t => H.page.evaluate(t => {
    const w = window.__ink.world;
    w.emit({ k: "splat", x: 0, z: 0, r: 4 + t * 3, s: 42, by: t, t });
  }, t);
  // Keep both teams in the zone. Only a change of ink should flip scoring.
  await Promise.all([H, G[0]].map((x, i) => x.page.evaluate(i => {
    const w = window.__ink.world;
    w.players.get(w.localId).pos.set(0, w.arena.height(0, i), i);
  }, i)));
  await waitAll(() => window.__ink.world.point.contested);
  await paint(0);
  await waitAll(() => window.__ink.world.point.scores[0] > 0);
  await paint(1);
  await waitAll(() => window.__ink.world.point.scores[1] > 0);
  await H.page.evaluate(() => { window.__ink.world.clock = 151.5; });
  await waitAll(() => window.__ink.world.point.relay.next < 0);
  await waitAll(() => window.__ink.world.point.relay.x < 0);
  check("ink retake, preview and zone rotation reach every phone", true);
}

// Everyone walks and fires (through the on-screen controls' state).
await Promise.all(
  all.map((x, k) =>
    x.page.evaluate((seed) => {
      let i = seed;
      const t = window.__ink.touch;
      window.__inputTimer = setInterval(() => {
        t.mx = Math.sin(i * 0.7) * 0.6;
        t.my = 0.8;
        t.fire = i % 7 !== 6;
        t.lookDx += Math.sin(i * 0.31) * 18;
        i++;
      }, 300);
    }, k * 11),
  ),
);
const snap = (x) =>
  x.page.evaluate(() => {
    const w = window.__ink.world;
    return { cells: [w.paint.count[0], w.paint.count[1]], turf: [...w.players.values()].map((p) => Math.round(p.turf)).join("/") };
  });
await H.page.waitForTimeout(SECS * 1000);
await Promise.all(all.map((x, k) => x.page.screenshot({ path: `shots/online-${k}.png` })));
// Stop firing and compare a common tick. A wall-clock sleep can sample different
// host snapshots under heavy rendering load, even after inputs have stopped.
await Promise.all(all.map((x) => x.page.evaluate(() => {
  clearInterval(window.__inputTimer);
  window.__ink.touch.fire = false;
  window.__ink.touch.mx = window.__ink.touch.my = 0;
})));
await H.page.evaluate(() => (window.__ink.world.clock = 1.5));
await Promise.all(all.map((x) => x.page.waitForSelector(".verdict", { timeout: 60000 })));
await H.page.waitForTimeout(1500);
const s = await Promise.all(all.map(snap));
console.log(s.map((v, k) => `  phone ${k}: ${JSON.stringify(v)}`).join("\n"));
const seen = await H.page.evaluate(() => [...window.__seen].sort().join(","));
check("the host saw every weapon in action (and cannon bursts)", ["boom", ...WEAPONS].every((w) => seen.includes(w)), seen);
const painted = s[0].cells[0] + s[0].cells[1];
check("players painted the stage", painted > 200, `${painted} cells`);
check("all phones see the same turf", s.every((v) => v.cells.join() === s[0].cells.join()));
const grids = await Promise.all(all.map(x => x.page.evaluate(() => window.__ink.world.paint.owner.join(""))));
check("every paint cell has the same owner", grids.every(grid => grid === grids[0]), grids[0].length + " cells");

const res = await Promise.all(all.map((x) => x.page.evaluate(() => [document.querySelector(".verdict").textContent, document.querySelector("#ra").textContent, document.querySelector("#rb").textContent])));
console.log(res.map((r, k) => `  phone ${k}: ${r.join(" ")}`).join("\n"));
check("same result on every phone", res.every((r) => r[1] === res[0][1] && r[2] === res[0][2]));
if (control || relay) {
  const splits = await Promise.all(all.map(x => x.page.evaluate(() => JSON.stringify(window.__ink.world.splits))));
  check("identical round breakdown", splits.every(v => v === splits[0]));
  check("both teams scored objective points", res[0].slice(1).every(v => /^[1-9]\d* 分$/.test(v)));
  const winners = await Promise.all(all.map(x => x.page.evaluate(() => {
    const w = window.__ink.world;
    const { winner } = w.result();
    return winner === null ? "平局！" : w.players.get(w.localId).team === winner ? "胜利！" : "失败…";
  })));
  check("each phone sees its team's verdict", res.every((r, i) => r[0] === winners[i]));
  const times = await Promise.all(all.map(x => x.page.locator(".stats tr td:nth-child(4)").allTextContents()));
  check("individual time matches the host", times.every(t => t.length === SIZE * 2 && t.join() === times[0].join()));
}
await Promise.all(all.map(x => tapOn(x, "#again")));
await Promise.all(all.map(x => x.page.waitForSelector(".lineup")));
await tapOn(H, "#start");
await Promise.all(all.map(x => x.page.waitForFunction(() => window.__ink.world?.state === "play", null, { timeout: 60000 })));
const cleared = await Promise.all(all.map(x => x.page.evaluate(() => {
  const w = window.__ink.world;
  return w.splits.length === 0 && !w.point?.scores.some(Boolean);
})));
check("rematch keeps room and clears all scores and splits", cleared.every(Boolean));
const errs = all.flatMap((x) => x.errors);
check("no page errors", errs.length === 0, errs.join(" | "));
await browser.close();
process.exit(ok.every(Boolean) ? 0 : 1);
