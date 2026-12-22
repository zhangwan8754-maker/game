// Run the host's 60 Hz simulation without rendering. No browser or dev server needed.
import assert from "node:assert/strict";
import { runnerImport } from "vite";

const load = async (path) => (await runnerImport(`./src/${path}.ts`)).module;
const { BotBrain, NavGrid } = await load("game/bot");
const { World, Player } = await load("game/world");
const { Arena, MAPS } = await load("world/map");
const { WEAPON_ORDER } = await load("config");
const dt = 1 / 60;

function step(world, brains, nav) {
  for (const b of brains) b.update(dt, world, nav);
  for (const { p } of brains) {
    world.move(p, dt);
    world.weapons(p, dt, (e) => world.emit(e));
  }
  world.step(dt);
  world.clock -= dt;
  world.out.length = world.fx.length = 0;
}

// A clear firing lane with no spawn shields.
function duel(weapon, distance) {
  const arena = new Arena({ ...MAPS[0], solids: [] });
  const world = new World(arena, true);
  const nav = new NavGrid(arena);
  const p = new Player(1, "bot", 0, weapon, true, 0);
  const t = new Player(2, "target", 1, "blaster", false, 0);
  world.add(p);
  world.add(t);
  p.pos.set(0, 0, 0);
  t.pos.set(0, 0, distance);
  p.shieldT = t.shieldT = 0;
  const brain = new BotBrain(p, "ultimate", 1);
  return { p, t, world, tick: () => step(world, [brain], nav) };
}

{
  const { p, t, tick } = duel("longshot", 12);
  for (let i = 0; i < 70; i++) tick();
  assert.equal(p.kills, 1, "one fully charged beam should splat a healthy target");
  assert.equal(t.deaths, 1);
}
{
  const { p, t, world, tick } = duel("cannon", 9);
  t.c.mx = 1;
  t.vel.x = 5.6;
  for (let i = 0; i < 45; i++) {
    t.c.jump = i === 0;
    world.move(t, dt);
    tick();
  }
  assert.equal(p.kills, 1, "lead a jumping target with the first cannon shot");
}
{
  const { p, t, world, tick } = duel("blaster", 10);
  world.spawnBomb(t, p.pos.clone().set(1, 0.2, 0), t.vel, 1, false);
  world.bombs[0].landed = true;
  tick();
  assert.ok(p.c.mx < -0.9, "move away from a landed enemy bomb");
}
{
  const { world, tick } = duel("brush", 4);
  for (let i = 0; i < 6; i++) tick();
  assert.ok(world.shots.length > 0, "tap and release for a ranged brush fling");
}
{
  const { p, world, tick } = duel("blaster", 8);
  world.paint.splat(0, 0, 2, p.team, 1);
  p.ink = 0;
  tick();
  assert.ok(p.submerged && !p.c.fire, "refill even with an enemy in sight");
  for (let i = 0; i < 70; i++) tick();
  assert.ok(p.ink > 0 && p.c.fire, "return to the fight");
}

// Equal weapons, swap sides, score by final territory rather than cumulative paint or kills.
let wins = 0;
let games = 0;
let ultimate = 0;
let legend = 0;
for (const [map, def] of MAPS.entries()) {
  const arena = new Arena(def);
  const nav = new NavGrid(arena);
  for (const index of WEAPON_ORDER.keys()) {
    for (const side of [0, 1]) {
      const world = new World(arena, true);
      world.localId = 0;
      world.state = "play";
      world.clock = 90;
      const brains = [];
      for (let i = 0; i < 4; i++) {
        const slot = i % 2;
        const team = Math.floor(i / 2);
        const weapon = WEAPON_ORDER[(index + slot * 3) % WEAPON_ORDER.length];
        const p = new Player(100 + i, weapon, team, weapon, true, slot);
        world.add(p);
        p.shieldT = 0; // The countdown has already elapsed.
        brains.push(new BotBrain(p, team === side ? "ultimate" : "legend", p.id * 31 + map));
      }
      for (let i = 0; i < 90 * 60; i++) step(world, brains, nav);
      const coverage = world.paint.coverage();
      ultimate += coverage[side];
      legend += coverage[1 - side];
      if (coverage[side] > coverage[1 - side]) wins++;
      games++;
    }
  }
}
const percent = (sum) => (100 * sum / games).toFixed(1) + "%";
console.log(`Ultimate won ${wins}/${games}. Mean coverage: ultimate ${percent(ultimate)}, legend ${percent(legend)}.`);
assert.ok(wins > games / 2 && ultimate > legend, "ultimate should outperform legend on turf");
