// Four or six emulated phones share one room and should agree on turf and results.
// Needs a PeerJS broker the browsers can reach, e.g. a local one:
//   npx peer --port 9000 --host 127.0.0.1
//   node tools/phone-online.mjs "http://127.0.0.1:5420/?broker=ws://127.0.0.1:9000/" [seconds] [team size: 2 or 3]
import { mkdirSync } from "node:fs";
import { launchBrowser, phone, PHONE, tapOn } from "./phone-lib.mjs";

const URL = process.argv[2] ?? "http://127.0.0.1:5420/?broker=ws://127.0.0.1:9000/";
const SECS = +(process.argv[3] ?? 15);
const SIZE = process.argv[4] === "3" ? 3 : 2;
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
await H.touch.tap(PHONE.width / 2, PHONE.height / 2);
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
// Stop firing and let the last shots land and reach everyone before comparing.
await Promise.all(all.map((x) => x.page.evaluate(() => {
  clearInterval(window.__inputTimer);
  window.__ink.touch.fire = false;
  window.__ink.touch.mx = window.__ink.touch.my = 0;
})));
await H.page.waitForTimeout(3000);
const s = await Promise.all(all.map(snap));
console.log(s.map((v, k) => `  phone ${k}: ${JSON.stringify(v)}`).join("\n"));
const seen = await H.page.evaluate(() => [...window.__seen].sort().join(","));
check("the host saw every weapon in action (and cannon bursts)", ["boom", ...WEAPONS].every((w) => seen.includes(w)), seen);
const painted = s[0].cells[0] + s[0].cells[1];
check("players painted the stage", painted > 200, `${painted} cells`);
check("all phones see the same turf", s.every((v) => v.cells.join() === s[0].cells.join()));

await H.page.evaluate(() => (window.__ink.world.clock = 1.5));
await Promise.all(all.map((x) => x.page.waitForSelector(".verdict", { timeout: 20000 })));
await H.page.waitForTimeout(1500);
const res = await Promise.all(all.map((x) => x.page.evaluate(() => [document.querySelector(".verdict").textContent, document.querySelector("#ra").textContent, document.querySelector("#rb").textContent])));
console.log(res.map((r, k) => `  phone ${k}: ${r.join(" ")}`).join("\n"));
check("same result on every phone", res.every((r) => r[1] === res[0][1] && r[2] === res[0][2]));
const errs = all.flatMap((x) => x.errors);
check("no page errors", errs.length === 0, errs.join(" | "));
await browser.close();
process.exit(ok.every(Boolean) ? 0 : 1);
