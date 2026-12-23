// Deterministic roster, spawn, cover, respawn and projectile checks without a browser.
import assert from "node:assert/strict";
import { runnerImport } from "vite";

const load = async (path) => (await runnerImport(`./src/${path}.ts`)).module;
const { botCounts, canFit, matchRoster } = await load("game/roster");
const { HP, WEAPONS, WEAPON_ORDER } = await load("config");
const { Arena, MAPS } = await load("world/map");
const { World, Player } = await load("game/world");
const { BotBrain, NavGrid } = await load("game/bot");
const dt = 1 / 60;
const humans = Array.from({ length: 6 }, (_, id) => ({
  id, name: "player" + id, team: id % 2, weapon: "blaster", slot: 0, bot: false,
}));
const setup = { map: 0, teamSize: 3, skill: "ultimate", bots: null };

for (const size of [2, 3]) {
  for (let i = 1; i <= size * 2; i++) {
    const joined = humans.slice(0, i);
    const full = matchRoster(joined, { ...setup, teamSize: size }, 1);
    assert.equal(full.length, size * 2);
    assert.equal(new Set(full.map((p) => p.id)).size, full.length);
    assert.equal(full.filter((p) => !p.bot).length, i);
    for (const team of [0, 1]) {
      assert.deepEqual(full.filter((p) => p.team === team).map((p) => p.slot), size === 2 ? [0, 1] : [0, 1, 2]);
    }
    const manual = matchRoster(joined, { ...setup, teamSize: size, bots: [0, 0] }, 1);
    assert.equal(manual.length, i);
    assert.ok(!manual.some((p) => p.bot));
  }
}
assert.equal(canFit(humans, 2), false);
assert.equal(canFit(humans.slice(0, 4), 2), true);
assert.equal(canFit(humans.filter((p) => p.team === 1), 2), false);
assert.deepEqual(botCounts(humans.slice(0, 5), { ...setup, bots: [1, 2] }), [0, 1]);
assert.deepEqual(matchRoster(humans.slice(0, 1), { ...setup, bots: [0, 2] }, 1).map(p => p.weapon), ["blaster", "longshot", "blaster"]);
console.log("PASS automatic, manual, mixed and human-only teams");

for (const def of MAPS) {
  const a = new Arena(def);
  const positions = new Set();
  for (const team of [0, 1]) {
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = a.spawn(team, i);
      positions.add([x, z].join());
      assert.equal(a.heightUnder(x, z, 0.42), y);
    }
  }
  assert.equal(positions.size, 6, def.name + " must have six separate spawns");
}
{
  const market = new Arena(MAPS.find(m => m.name === "霓虹夜市"));
  const nav = new NavGrid(market);
  for (const team of [0, 1]) {
    for (let i = 0; i < 3; i++) {
      const [x, , z] = market.spawn(team, i);
      for (const lane of [-10, 0, 10]) assert.ok(nav.path(x, z, lane, 0), "reachable side and centre lanes");
    }
  }
  assert.ok(market.raycast(0, 1.2, -14, 0, 1.2, 14) < 1, "centre stalls break longshot sightlines");
  assert.equal(market.raycast(0, 1.2, -2, 0, 1.2, 2), 1, "close duels remain possible");
}
console.log("PASS six spawns on all maps and three navigable market lanes");

{
  const world = new World(new Arena(MAPS[0]), true);
  const p = new Player(0, "test", 0, "roller", false, 0);
  world.add(p);
  world.hurt(p, 100, 1);
  assert.ok(p.dead);
  for (let i = 0; i < 200 && p.dead; i++) world.step(dt);
  assert.ok(!p.dead && p.shieldT === 2.5);
  world.paint.splat(p.pos.x, p.pos.z, 2, 1, 11);
  const guest = new World(world.arena, false);
  const copy = new Player(0, "test", 0, "roller", false, 0);
  guest.add(copy);
  guest.apply(world.out.find(e => e.k === "respawn"));
  assert.equal(copy.shieldT, HP.spawnShield);
  for (let i = 1; i < Math.round(HP.spawnShield / dt); i++) {
    world.step(dt);
    world.hurt(p, 180, 1);
    assert.equal(p.hp, 100, "immune to enemy ink and direct damage");
  }
  world.step(dt);
  assert.equal(p.shieldT, 0);
  assert.ok(p.hp < 100, "enemy ink resumes");
  world.hurt(p, 100, 1);
  assert.ok(p.dead);
}
console.log("PASS respawn protection begins on respawn, covers enemy ink and expires");

{
  const arena = new Arena({ ...MAPS[0], solids: [
    { x0: 2, x1: 3, z0: -10, z1: 10, h: 3 },
    { x0: -3, x1: -2, z0: -10, z1: 10, h: 3 },
  ] });
  const world = new World(arena, true);
  const p = new Player(0, "shooter", 0, "ricochet", false, 0);
  const t = new Player(1, "target", 1, "blaster", false, 0);
  world.add(p);
  world.add(t);
  t.pos.set(0, 0, 2);
  const fire = (ghost) => world.spawnShot(p, p.weapon, p.pos.clone().set(0, 1, 0), p.vel.clone().set(30, 0, 15), 42, ghost);
  fire(false);
  fire(true);
  for (let i = 0; i < 4; i++) world.step(dt);
  assert.equal(world.shots.length, 2);
  for (const shot of world.shots) {
    assert.ok(shot.bounced && shot.vel.x < 0 && shot.vel.z > 0);
    assert.equal(shot.damage, 30);
  }
  for (let i = 0; i < 12; i++) world.step(dt);
  assert.equal(t.hp, 70, "only the host shot does damage");
  assert.equal(world.shots.length, 0, "the second wall stops the bounced ghost");
  assert.equal(WEAPONS.ricochet.damage, 38);
  world.spawnShot(p, p.weapon, p.pos.clone().set(0, 0.2, 0), p.vel.clone().set(0, -20, 0), 7, false);
  world.step(dt);
  assert.equal(world.shots.length, 0, "no bounce off the floor");
  assert.ok(p.turf > 0);
}
console.log("PASS ricochet face, damage falloff, cosmetic copies, second wall and floor");

// Compare the same full weapon rotation. A human stands exposed without a bot teammate.
// Include travel from spawn, the respawn wait and the full shield duration on every death.
function splats(skill) {
  const arena = new Arena(MAPS[0]);
  const nav = new NavGrid(arena);
  let total = 0;
  const settings = { ...setup, teamSize: 2, bots: [0, 2], skill };
  for (let round = 1; round <= WEAPON_ORDER.length; round++) {
    const world = new World(arena, true);
    world.localId = 0;
    world.state = "play";
    const brains = [];
    for (const e of matchRoster(humans.slice(0, 1), settings, round)) {
      const p = new Player(e.id, e.name, e.team, e.weapon, e.bot, e.slot);
      world.add(p);
      if (p.bot) brains.push(new BotBrain(p, skill, p.id * 31));
    }
    const target = world.players.get(0);
    for (let i = 0; i < 60 * 60; i++) {
      if (i % 18 === 0 && !target.dead && target.pos.z < -10) {
        target.pos.set(0, arena.height(0, -6), -6);
        target.vel.set(0, 0, 0);
      }
      for (const b of brains) b.update(dt, world, nav);
      for (const p of world.players.values()) {
        world.move(p, dt);
        world.weapons(p, dt, (e) => world.emit(e));
      }
      world.step(dt);
      world.clock -= dt;
      world.out.length = world.fx.length = 0;
    }
    total += target.deaths;
  }
  return total;
}
const chill = splats("chill"), legend = splats("legend");
console.log(`Across the weapon rotation: chill ${chill} splats, legend ${legend}.`);
assert.ok(legend > chill, "legend bots should be deadlier across all loadouts");
