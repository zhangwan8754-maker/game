import assert from "node:assert/strict";
import { runnerImport } from "vite";

const load = async path => (await runnerImport(`./src/${path}.ts`)).module;
const { Player, World } = await load("game/world");
const { Arena, MAPS } = await load("world/map");
const { BotBrain, NavGrid } = await load("game/bot");
const { WEAPON_ORDER } = await load("config");

const dt = 1 / 60;
let passed = 0, failed = 0;
for (const [index, map] of MAPS.entries()) {
  const arena = new Arena(map), nav = new NavGrid(arena);
  for (const team of [0, 1]) for (const slot of [0, 1, 2]) for (const skill of ["fresh", "ultimate"]) {
    const w = new World(arena, true);
    w.reset(90, "relay");
    w.state = "play";
    const weapon = WEAPON_ORDER[(index * 3 + slot + 4 * team) % WEAPON_ORDER.length];
    const p = new Player(100 + slot, weapon, team, weapon, true, slot);
    w.add(p);
    const brain = new BotBrain(p, skill, p.id * 31 + index);
    for (let phase = 0; phase < 3; phase++) {
      const before = w.point.scores[team];
      for (let i = 0; i < 60 * 30; i++) {
        w.clock = 90 - 30 * phase - i * dt;
        brain.update(dt, w, nav);
        w.move(p, dt);
        w.weapons(p, dt, e => w.emit(e));
        w.step(dt);
        w.out.length = w.fx.length = 0;
      }
      if (w.point.scores[team] > before) passed++;
      else {
        console.log("FAIL", map.name, team, slot, skill, weapon, phase, p.pos.toArray().map(Math.round));
        failed++;
      }
    }
  }
}
console.log(passed, "scoring phases on unopposed three-zone routes,", failed, "missed");
assert.equal(failed, 0);
