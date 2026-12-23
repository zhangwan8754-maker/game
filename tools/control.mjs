// Check the objective and the combat rules without rendering or a network.
import assert from "node:assert/strict";
import { runnerImport } from "vite";

const load = async path => (await runnerImport(`./src/${path}.ts`)).module;
const { Player, World, impactDamage } = await load("game/world");
const { ControlPoint, canContest, POINT_RADIUS } = await load("game/control");
const { Arena, MAPS } = await load("world/map");
const { BotBrain, NavGrid } = await load("game/bot");
const { WEAPON_ORDER, WEAPONS } = await load("config");
const dt = 1 / 60;
const player = (id, team) => new Player(id, "P" + id, team, "blaster", false, 0);

{
  const a = player(1, 0), b = player(2, 1), ally = player(3, 0);
  a.pos.set(POINT_RADIUS, 0, 0);
  assert.ok(canContest(a));
  a.pos.x += 0.01;
  assert.ok(!canContest(a));
  a.pos.x = 0;
  for (const key of ["dead", "submerged", "shieldT"]) {
    const initial = b[key];
    b[key] = key === "shieldT" ? 0.1 : true;
    assert.ok(!canContest(b));
    b[key] = initial;
  }
  const point = new ControlPoint();
  point.step([a, ally], 1);
  assert.equal(point.progress, 0.5);
  point.step([a, b, ally], 2);
  assert.equal(point.contested, true);
  assert.equal(point.progress, 0.5);
  point.step([], 1);
  assert.equal(point.progress, 0);
  point.step([a, ally], 2);
  assert.equal(point.owner, 0);
  assert.deepEqual(point.scores, [0, 0]);
  point.step([a, ally], 1.75);
  const saved = point.snapshot();
  point.step([a, b], 4);
  point.step([], 8);
  assert.equal(point.owner, 0);
  assert.deepEqual(point.scores, [1, 0]);
  point.step([b], 1);
  assert.equal(point.taking, 1);
  point.step([a], 0.25);
  assert.equal(point.taking, null);
  assert.deepEqual(point.scores, [2, 0]);
  point.step([b], 3.5);
  assert.equal(point.owner, 1);
  assert.deepEqual(point.scores, [2, 1]);
  assert.deepEqual(saved.scores, [1, 0]);
  assert.equal(b.pointSeconds, 10.5);
}
console.log("PASS eligibility, solo timing, contested freeze, empty, defense, retake and snapshots");

for (const host of [true, false]) {
  const w = new World(new Arena(MAPS[0]), host);
  const a = player(1, 0);
  w.add(a);
  w.reset(90, "control");
  a.pos.set(0, w.arena.height(0, 0), 0);
  w.paint.splat(10, 5, 5, 1, 12);
  assert.ok(w.paint.coverage()[1] > 0);
  w.state = "countdown";
  w.step(dt);
  assert.equal(w.point.progress, 0);
  w.state = "play";
  for (let i = 0; i < 179; i++) w.step(dt);
  assert.equal(w.result().winner, null);
  w.step(dt);
  assert.equal(w.result().winner, host ? 0 : null);
  w.state = "results";
  for (let i = 0; i < 60; i++) w.step(dt);
  assert.deepEqual(w.result().scores, [host ? 1 : 0, 0]);
  w.reset(90, "control");
  assert.equal(a.pointSeconds, 0);
  assert.deepEqual(w.result().scores, [0, 0]);
  w.reset(90);
  assert.equal(w.point, null);
  w.paint.splat(10, 5, 5, 1, 12);
  assert.equal(w.result().winner, 1);
}
console.log("PASS host-only scoring, final tick, tie, rematch and independent turf rules");

for (const weapon of ["blaster", "ricochet"]) {
  const { range, damage, farDamage } = WEAPONS[weapon];
  const hit = d => impactDamage({ weapon, damage, range, travelled: range * d });
  assert.equal(hit(1), damage);
  assert.ok(hit(1) > hit(1.25) && hit(1.25) > hit(1.5));
  assert.equal(hit(2), Math.round(damage * farDamage));
}
for (const cover of [false, true]) {
  const solids = cover ? [{ x0: -2, x1: 2, z0: -0.2, z1: 0.2, h: 3 }] : [];
  const w = new World(new Arena({ ...MAPS[0], solids }), true);
  const a = player(1, 0), b = player(2, 1);
  w.add(a);
  w.add(b);
  a.pos.set(0, 0, -0.8);
  b.pos.set(0, 0, 0.8);
  b.onGround = false; // Isolate the blast from the damage caused by standing in enemy ink.
  a.specialT = 2;
  w.step(dt);
  assert.equal(b.hp === 100, cover);
}
console.log("PASS gradual falloff and solid cover against explosions");

let routes = 0;
for (const [index, map] of MAPS.entries()) {
  const arena = new Arena(map), nav = new NavGrid(arena);
  for (const team of [0, 1]) for (const slot of [0, 1, 2]) for (const skill of ["fresh", "ultimate"]) {
    const w = new World(arena, true);
    w.localId = 0;
    w.reset(90, "control");
    w.state = "play";
    w.clock = 90;
    const weapon = WEAPON_ORDER[(index * 3 + slot + 4 * team) % WEAPON_ORDER.length];
    const p = new Player(100 + slot, weapon, team, weapon, true, slot);
    w.add(p);
    const brain = new BotBrain(p, skill, p.id * 31 + index);
    for (let i = 0; i < 60 * 35 && !w.point.scores[team]; i++) {
      brain.update(dt, w, nav);
      w.move(p, dt);
      w.weapons(p, dt, e => w.emit(e));
      w.step(dt);
      w.out.length = w.fx.length = 0;
      w.clock -= dt;
    }
    assert.ok(w.point.scores[team], [map.name, team, slot, skill, weapon].join(" "));
    routes++;
  }
}
console.log("PASS", routes, "unopposed bot routes to first point");
