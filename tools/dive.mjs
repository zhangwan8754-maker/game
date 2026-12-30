import assert from "node:assert/strict";
import { runnerImport } from "vite";
const load = async path => (await runnerImport(`./src/${path}.ts`)).module;
const { DiveRun, encounter } = await load("game/dive");
const { DiveBattle } = await load("game/diveBattle");
const { Player, World } = await load("game/world");
const { Arena, MAPS } = await load("world/map");
const { advanceRound } = await load("game/round");
const { NavGrid } = await load("game/bot");
const { WEAPONS } = await load("config");
const dt = 1 / 60;
const arena = new Arena({ ...MAPS[0], solids: [] }), nav = new NavGrid(arena);
const step = w => advanceRound(w, dt, new Map(), nav);

for (let i = 0; i < 250; i++) {
  const r = new DiveRun(410521 + i, "blaster");
  for (let floor = 1; floor <= 5; floor++) {
    assert.equal(r.floor, floor);
    const offers = r.offers();
    assert.deepEqual(DiveRun.resume(r.checkpoint()).offers(), offers);
    assert.equal(new Set(offers).size, 3);
    assert.ok(offers.every(id => !r.chips.includes(id)));
    r.install(offers[i % 3]);
    const count = r.chips.length;
    r.install(offers[1]);
    assert.equal(r.chips.length, count);
    const rooms = r.routes();
    assert.deepEqual(DiveRun.resume(r.checkpoint()).routes(), rooms);
    if (floor < 5) {
      assert.notEqual(rooms[0].goal, rooms[1].goal);
      assert.notEqual(rooms[0].map, rooms[1].map);
      assert.ok(!r.chips.includes(rooms[1].bonus));
      assert.equal(rooms[0].bonus, undefined);
    } else {
      assert.equal(rooms.length, 1);
      assert.equal(rooms[0].goal, "boss");
    }
    const room = r.enter(floor === 5 ? 0 : i % 2);
    assert.equal(r.enter(0), undefined);
    assert.equal(r.checkpoint(), "");
    assert.equal(encounter(r, room, "x").players.length, room.enemies.length + 1);
    const score = r.score;
    r.finish("clear", 2, 1, 10.6);
    r.finish("clear", 2, 1, 10.6);
    assert.equal(r.score, score + (room.bonus ? 190 : 110));
    assert.equal(r.lives, floor === 5 || room.bonus ? 2 : 3);
    assert.equal(r.chips.length, count + Number(!!room.bonus));
  }
  assert.equal(r.result, "clear");
  assert.equal(r.kills, 5);
  assert.equal(r.checkpoint(), "");
}
for (const raw of ["{bad", "null", "[]", '{"step":"route","weapon":"blaster"}']) assert.equal(DiveRun.resume(raw), undefined);
console.log("PASS 250 seeds, 1250 drafts, branch rewards, save validation and no double collection");

function fight(goal, chips = [], bonus = undefined) {
  const w = new World(arena, true);
  w.localId = 0;
  const run = new DiveRun(123456, "blaster");
  const room = { goal, target: goal === "boss" ? 460 : 2, seconds: 90, bonus };
  run.chips = chips;
  const p = new Player(0, "player", 0, "blaster", false, 0);
  const b = new Player(100, "boss", 1, "gatling", true, 0);
  w.add(p);
  w.add(b);
  w.reset(90, goal === "hold" ? "control" : "turf");
  w.state = "play";
  const d = w.dive = new DiveBattle(run, room, w);
  return { w, p, b, d };
}
for (const goal of ["hunt", "paint", "hold", "boss"]) {
  const { w, p, b, d } = fight(goal);
  w.clock = dt;
  if (goal === "hunt") p.kills = 2;
  if (goal === "paint") p.turf = 2;
  if (goal === "hold") w.point.scores[0] = 2;
  if (goal === "boss") w.hurt(b, 460, 0);
  assert.ok(step(w));
  assert.equal(d.outcome, "clear");
  assert.ok(!step(w));
}
{
  const { w, p, d } = fight("hunt");
  w.hurt(p, 100, 100);
  step(w);
  assert.equal(d.lives, 2);
  for (let i = 0; i < 210; i++) step(w);
  assert.ok(!p.dead && p.shieldT > 0);
  assert.equal(d.lives, 2);
  d.lives = 1;
  p.shieldT = 0;
  w.hurt(p, 110, 100);
  p.kills = 2;
  assert.ok(step(w));
  assert.equal(d.outcome, "lost");
}
{
  const { w, d } = fight("hold");
  w.clock = dt;
  assert.ok(step(w));
  assert.equal(d.outcome, "timeout");
}
console.log("PASS four goals, respawn once, last-life trade, clear on buzzer and timeout");

{
  const { w, p, b, d } = fight("boss", ["resolve", "force", "execute", "charge", "leech"]);
  assert.equal(p.special, p.w.special);
  assert.equal(d.damage(w, b, 100, 0), 125);
  p.hp = 45; b.hp = 220;
  assert.equal(d.damage(w, b, 100, 0), 235);
  p.ink = 30; p.dashCD = 2; p.kills++;
  d.step(w, dt);
  assert.equal(p.ink, 65); assert.equal(p.dashCD, 0); assert.equal(p.hp, 85);
  assert.ok(d.phaseTwo);
  for (let i = 0; i < 35; i++) step(w);
  assert.ok(d.strike);
  assert.equal(b.hp, 220);
  p.pos.x += 6;
  for (let i = 0; i < 75; i++) step(w);
  assert.equal(d.strike, undefined);
  assert.equal(p.deaths, 0);
  assert.equal(p.hp, 100);
}
{
  const { w, p, d } = fight("paint", ["flux", "anchor", "drain"]);
  p.hp = 50;
  p.ink = 5;
  w.emit({ k: "splat", x: p.pos.x, z: p.pos.z, r: 3.4, s: 1, t: 0, by: 0 });
  assert.equal(Math.floor(p.turf / 25), 1);
  assert.equal(d.damage(w, p, 100, 100), 65);
  d.step(w, dt);
  assert.equal(p.hp, 65);
  assert.equal(p.ink, 23);
  assert.ok(Math.abs(p.special - 1.6 * p.turf) < 1e-7);
}
{
  const { w, p, b, d } = fight("hunt", ["wake", "boost", "surge", "dive"]);
  w.paint.splat(p.pos.x, p.pos.z, 0.5, 0, 1);
  p.c.dash = true;
  step(w);
  assert.ok(p.dashing && p.dashCD === 1 && p.turf > 1);
  w.hurt(p, 100, 100);
  assert.equal(p.hp, 100);
  assert.equal(d.damage(w, b, 100, 0), 170);
  for (let i = 0; i < 80; i++) step(w);
  assert.equal(d.damage(w, b, 100, 0), 100);
  w.hurt(p, 50, 100);
  p.submerged = true;
  d.step(w, dt);
  assert.equal(p.hp, 50.5);
  w.reset(90);
  assert.equal(w.dive, undefined);
  w.hurt(b, WEAPONS.blaster.damage, 0);
  assert.equal(b.hp, 69);
}
{
  const { w, p, d } = fight("hunt", [], "charge");
  for (let i = 0; i < 400 && p.hp === 100; i++) step(w);
  assert.equal(p.hp, 55); // First tick of impact, before standing in hostile ink.
  assert.equal(d.strike, undefined);
  step(w);
  assert.ok(p.hp < 55 && p.hp > 54);
}
console.log("PASS all chips and pairs, strike hit and escape, boss no regen, reset isolation");
