// Paired matchups. Both teams get the same partner(s), swap ends and repeat.
// Compare versions with the same arguments. Bot results are diagnostics, not human win rates.
import { runnerImport } from "vite";
const load = async p => (await runnerImport(`./src/${p}.ts`)).module;
const { BotBrain, NavGrid } = await load("game/bot");
const { Arena, MAPS } = await load("world/map");
const { Player, World } = await load("game/world");
const { BOT_SKILL, WEAPON_ORDER: weapons } = await load("config");
const [mode = "turf", skill = "ultimate", size = "2", seed = "0"] = process.argv.slice(2);
if (!["turf", "control", "relay"].includes(mode) || !["2", "3"].includes(size) || !Object.hasOwn(BOT_SKILL, skill) || !/^\d+$/.test(seed)) throw new Error("Use turf|control|relay <skill> 2|3 [seed]");
const dt = 1 / 60;
const stats = Object.fromEntries(weapons.map(w => [w, { wins: 0, games: 0, kills: 0, deaths: 0, turf: 0, margin: 0 }]));
const maps = MAPS.map(def => {
  const arena = new Arena(def);
  return { arena, nav: new NavGrid(arena) };
});
let ties = 0, games = 0;
for (let i = 0; i < weapons.length; i++) for (let j = i + 1; j < weapons.length; j++) {
  const key = i + j + Number(seed);
  const { arena, nav } = maps[key % maps.length];
  for (const swap of [0, 1]) {
    const world = new World(arena, true);
    world.localId = 0;
    world.reset(90, mode);
    world.state = "play";
    world.clock = 90;
    const brains = [];
    for (const team of [0, 1]) for (let slot = 0; slot < +size; slot++) {
      const weapon = weapons[slot ? (key + 3 * slot) % weapons.length : team === swap ? i : j];
      const id = 100 + team * +size + slot;
      const p = new Player(id, weapon, team, weapon, true, slot);
      world.add(p);
      brains.push(new BotBrain(p, skill, id * 31 + key));
    }
    for (let frame = 0; frame < 90 * 60; frame++) {
      for (const b of brains) b.update(dt, world, nav);
      for (const { p } of brains) {
        world.move(p, dt);
        world.weapons(p, dt, e => world.emit(e));
      }
      world.step(dt);
      world.clock -= dt;
      world.out.length = world.fx.length = 0;
    }
    // The pre-control baseline has no World.result(). Let this same runner measure it.
    const scores = mode !== "turf" ? world.point.scores : world.paint.coverage();
    const winner = world.result ? world.result().winner : scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1;
    const score = mode !== "turf" ? scores : scores.map(x => 100 * x);
    if (process.env.DETAIL) console.log(arena.def.name, ...score, ...brains.map(b => b.p.weapon + "/" + Math.floor(b.p.pointSeconds)));
    games++;
    if (winner === null) ties++;
    for (const team of [0, 1]) {
      const p = brains[team * +size].p;
      const s = stats[p.weapon];
      s.games++;
      if (winner === team) s.wins++;
      s.kills += p.kills;
      s.deaths += p.deaths;
      s.turf += p.turf;
      s.margin += score[team] - score[1 - team];
    }
  }
}
for (const s of Object.values(stats)) {
  s.turf = Math.round(s.turf / s.games);
  s.margin = +(s.margin / s.games).toFixed(2);
}
console.log({ mode, skill, size, seed, games, ties });
console.table(stats);
