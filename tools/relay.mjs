import assert from "node:assert/strict";
import { runnerImport } from "vite";

const load = async path => (await runnerImport(`./src/${path}.ts`)).module;
const { Player, World } = await load("game/world");
const { Arena, MAPS } = await load("world/map");
const { snapshot, applySnapshot, motion, applyMotion } = await load("net/snapshot");
const { TOUR, readRecords, record, participated, tourRoster } = await load("game/tour");
const { zoneX, lane } = await load("game/relay");
const dt = 1 / 60;
function make(authority = true, solids = []) {
  const w = new World(new Arena({ ...MAPS[0], solids }), authority);
  w.localId = authority ? 0 : 1;
  for (const id of [0, 1, 2]) w.add(new Player(id, "P" + id, id % 2, "blaster", false, id >> 1));
  w.reset(90, "relay");
  w.state = "play";
  return w;
}
const advance = (w, count) => {
  for (let i = 0; i < count; i++) {
    w.step(dt);
    w.clock -= dt;
  }
};

{
  const w = make(), c = make(false);
  const [a, b, ally] = w.players.values();
  const paint = (x, t, r) => w.emit({ k: "splat", x, z: 0, r, s: 9, by: t, t });
  for (const p of [a, b, ally]) p.pos.set(0, 0, 0);
  advance(w, 60);
  assert.equal(w.point.relay.scoring, null);
  paint(0, 0, 2);
  advance(w, 59);
  assert.deepEqual(w.point.scores, [0, 0]);
  a.submerged = true;
  ally.shieldT = 2;
  advance(w, 60);
  assert.equal(w.point.relay.scoring, null);
  a.submerged = false;
  advance(w, 1);
  assert.deepEqual(w.point.scores, [1, 0]);
  advance(w, 120);
  assert.deepEqual(w.point.scores, [3, 0]); // Two defenders earn no bonus.
  paint(0, 1, 5);
  advance(w, 60);
  assert.equal(w.point.contested, true);
  assert.deepEqual(w.point.scores, [3, 1]);
  b.dead = true;
  b.respawnT = 3;
  advance(w, 60);
  assert.deepEqual(w.point.scores, [3, 1]);
  const m = JSON.parse(JSON.stringify(snapshot(w)));
  assert.equal(m.splits, undefined);
  applySnapshot(c, m);
  assert.deepEqual(c.point.snapshot(), w.point.snapshot());
  advance(c, 100);
  assert.deepEqual(c.point.scores, [3, 1]);
  assert.deepEqual(c.paint.owner, w.paint.owner);
}
{
  const w = make();
  const a = w.players.get(0);
  a.pos.set(0, 0, 0);
  const x = zoneX(w.arena.def.halfX, 1);
  assert.equal(lane(x, 0), "右");
  assert.equal(lane(x, 1), "左");
  for (const offset of [0, x, -x]) w.paint.splat(offset, 0, 2, 0, 1);
  advance(w, 22 * 60 - 1);
  assert.equal(w.point.relay.next, null);
  advance(w, 1);
  assert.equal(w.point.relay.next, x);
  advance(w, 8 * 60);
  assert.deepEqual(w.splits, [[30, 0]]);
  advance(w, 60);
  assert.equal(w.point.relay.x, x);
  assert.equal(w.point.relay.scoring, null);
  a.pos.x = x;
  advance(w, 29 * 60);
  a.pos.x = -x;
  advance(w, 30 * 60);
  assert.equal(w.point.relay.next, null);
  assert.deepEqual(w.splits, [[30, 0], [59, 0], [89, 0]]);
  w.state = "results";
  const c = make(false);
  applySnapshot(c, JSON.parse(JSON.stringify(snapshot(w))));
  assert.deepEqual(w.splits, c.splits);
  assert.deepEqual(w.result(), c.result());
  w.reset(90, "turf");
  assert.deepEqual(w.splits, []);
  assert.equal(w.point, null);
}
console.log("PASS presence, ink lead, scoring on contested turf, rotation boundary, final snapshots");
for (const wall of [true, false]) {
  const w = make(true, wall ? [{ x0: -2, x1: 2, z0: 1.4, z1: 1.7, h: 3 }] : []);
  const p = w.players.get(0), remote = w.players.get(1);
  p.pos.set(0, 0, 0);
  p.c.dash = true;
  w.move(p, dt);
  assert.equal(p.dashing, false);
  w.paint.splat(0, 0, 5, 0, 4);
  p.c.dash = p.c.fire = true;
  for (let i = 0; i < 10; i++) {
    w.move(p, dt);
    w.weapons(p, dt, () => assert.fail("fired during dash"));
  }
  assert.equal(p.ink, 80);
  assert.ok(wall ? p.pos.z < 1.4 : Math.abs(p.pos.z - 3) < 1e-6);
  applyMotion(remote, motion(p));
  assert.equal(remote.dashing, true);
  assert.ok(remote.dashCD > 1);
  p.c.dash = true;
  w.move(p, dt);
  assert.equal(p.dashing, false);
  assert.equal(p.ink, 80);
  w.place(p);
  assert.equal(p.dashCD, 0);
}
console.log("PASS dash ground, collision, cost, cooldown, firing lockout, networking and reset");
const empty = readRecords("{broken");
assert.equal(empty.length, TOUR.length);
assert.equal(readRecords('[{"brush":91}]')[0].brush, undefined);
assert.ok(record(empty[0], "brush", -3));
assert.ok(!record(empty[0], "brush", -9));
assert.ok(record(empty[0], "brush", 4));
assert.deepEqual(readRecords(JSON.stringify(empty)), empty);
const p = make().players.get(0);
assert.ok(!participated(p));
p.turf = 20;
assert.ok(participated(p));
for (const station of TOUR) {
  const humans = [{ id: 0, name: "P", team: 0, weapon: "brush", bot: false, slot: 0 }];
  assert.deepEqual(tourRoster(humans, station).map(p => p.weapon), ["brush", station.ally, ...station.enemies]);
}
console.log("PASS tour records, participation and fixed rosters");

// Real authoritative ticks. The countdown cannot spend play time or grant points.
const { advanceRound } = await load("game/round");
const { NavGrid } = await load("game/bot");
{
  const w = make();
  const nav = new NavGrid(w.arena);
  const step = () => advanceRound(w, dt, new Map(), nav);
  w.state = "countdown";
  w.clock = 3;
  w.players.get(0).pos.set(0, 0, 0);
  w.paint.splat(0, 0, 3, 0, 42);
  for (let i = 0; i < 180; i++) assert.ok(!step());
  assert.equal(w.clock, 90);
  for (let i = 1; i < 5400; i++) assert.ok(!step());
  assert.equal(w.state, "play");
  assert.ok(step());
  assert.equal(w.state, "results");
  assert.ok(!step());
  assert.deepEqual(w.splits, [[30, 0], [30, 0], [30, 0]]);
}
console.log("PASS countdown, 5400 ticks, single final snapshot boundary");
