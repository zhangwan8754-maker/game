import { WEAPON_ORDER, type BotSkill, type WeaponId } from "../config";
import { MAPS } from "../world/map";
import { hashRng } from "../world/paint";
import type { MatchSetup, RosterEntry } from "./roster";

export const DEPTH = 5;
export const LIVES = 3;
export const FAMILIES = {
  assault: { name: "强袭", pair: "击倒回 35 墨并刷新冲刺", mark: "✦" },
  jet: { name: "跃迁", pair: "冲刺起手免伤 0.45 秒", mark: "»" },
  tide: { name: "潮汐", pair: "每涂 25 点回复 15 生命", mark: "≈" },
};
export type Family = keyof typeof FAMILIES;

export const CHIPS = {
  force: ["强压弹头", "assault", "对敌伤害提高 25%"],
  resolve: ["背水一击", "assault", "生命不高于 50 时，伤害提高 65%"],
  charge: ["起爆器", "assault", "进入每一层时，大招已充满"],
  execute: ["终结脉冲", "assault", "对半血及以下的敌人多造成 45% 伤害"],
  boost: ["双涡轮", "jet", "冲刺冷却缩短至 1 秒"],
  wake: ["墨浪尾迹", "jet", "冲刺沿途铺开大片己方墨"],
  surge: ["破浪斩", "jet", "冲刺起手后 1.2 秒内，伤害提高 70%"],
  dive: ["潜水舱", "jet", "潜入己方墨时，每秒额外回复 30 生命"],
  drain: ["回流管", "tide", "每累计涂地 25 点回复 18 墨"],
  flux: ["潮汐电池", "tide", "涂地获得的大招能量提高 60%"],
  leech: ["汲取芯片", "tide", "每次击倒敌人回复 40 生命"],
  anchor: ["锚定装甲", "tide", "站在己方墨上时，受击伤害减少 35%"],
} as const;
export type Chip = keyof typeof CHIPS;
export type Goal = "hunt" | "paint" | "hold" | "boss";
export const GOALS = { hunt: "围猎", paint: "扩张", hold: "夺点", boss: "渊主" };
export interface Room {
  map: number;
  goal: Goal;
  target: number;
  seconds: number;
  skill: BotSkill;
  enemies: WeaponId[];
  bonus?: Chip;
}

const ids = Object.keys(CHIPS) as Chip[];
const pool: WeaponId[] = ["blaster", "scatter", "gatling", "brush", "ricochet", "roller"];
const maps = MAPS.map((_, i) => i);
const goals: Goal[] = ["paint", "hunt", "hold"];
const pick = <T>(items: T[], random: () => number) => items[Math.floor(random() * items.length)];
function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function describe(room: Room): string {
  switch (room.goal) {
    case "paint": return `累计涂地 ${room.target} 点`;
    case "hunt": return `击倒敌人 ${room.target} 次`;
    case "hold": return `独占中央圈，累计得 ${room.target} 分`;
    case "boss": return `击败渊主 · ${room.target} 生命`;
  }
}

export function sets(chips: Chip[]): Set<Family> {
  const seen = new Set<Family>(), pairs = new Set<Family>();
  for (const id of chips) {
    const kind = CHIPS[id][1];
    if (seen.has(kind)) pairs.add(kind);
    seen.add(kind);
  }
  return pairs;
}

export function newSeed(): number {
  return 100000 + Math.floor(Math.random() * 900000);
}

type Step = "draft" | "route" | "fight" | "end";
export type Outcome = "clear" | "timeout" | "lost";
export class DiveRun {
  floor = 1;
  lives = LIVES;
  score = 0;
  kills = 0;
  chips: Chip[] = [];
  step: Step = "draft";
  result?: Outcome;
  message = "";
  room?: Room;

  constructor(readonly seed: number, readonly weapon: WeaponId) {}

  // Independent streams: opening a menu or firing an extra shot never rerolls a choice.
  private random(stream: number): () => number {
    return hashRng(this.seed * 101 + this.floor * 10 + stream);
  }

  offers(): Chip[] {
    return shuffle(ids.filter(id => !this.chips.includes(id)), this.random(1)).slice(0, 3);
  }

  install(id: Chip): void {
    if (this.step !== "draft" || !this.offers().includes(id)) return;
    this.chips.push(id);
    this.step = "route";
    this.message = "已装配 · " + CHIPS[id][0];
  }

  routes(): Room[] {
    const r = this.random(2);
    const f = this.floor;
    if (f === DEPTH) {
      return [{ goal: "boss", seconds: 90, target: 460, map: 0, skill: "fierce", enemies: ["gatling"] }];
    }
    const arenas = shuffle(maps, r);
    const types = shuffle(goals, r);
    return types.slice(0, 2).map((goal, index) => {
      const elite = index === 1;
      const target = goal === "hunt" ? (f <= 2 ? 2 : 3) : goal === "paint" ? 75 + 25 * f : 5 + f;
      const skill: BotSkill = f === 1 ? "chill" : f <= 3 ? "fresh" : "fierce";
      const enemies = [pick(pool, r)];
      if (f >= 3 && goal !== "hold") enemies.push(pick(pool, r));
      const bonus = elite ? pick(ids.filter(id => !this.chips.includes(id)), r) : undefined;
      return { goal, target, map: arenas[index], seconds: goal === "hunt" ? 70 : 55, skill, enemies, bonus };
    });
  }

  enter(index: number): Room | undefined {
    if (this.step !== "route") return;
    const room = this.routes()[index];
    if (!room) return;
    this.room = room;
    this.step = "fight";
    return room;
  }

  finish(outcome: Outcome, lives: number, kills: number, remaining: number): void {
    const room = this.room;
    if (this.step !== "fight" || !room) return;
    this.lives = lives;
    this.kills += kills;
    this.message = "";
    if (outcome === "clear") {
      const points = 100 + Math.floor(remaining) + (room.bonus ? 80 : 0);
      this.score += points;
      this.message = `第 ${this.floor} 层通过　+${points} 分`;
      if (this.floor < DEPTH) {
        if (room.bonus) {
          this.chips.push(room.bonus);
          this.message += "　额外获得 " + CHIPS[room.bonus][0];
        } else if (this.lives < LIVES) {
          this.lives++;
          this.message += "　生命次数 +1";
        }
        this.floor++;
        this.step = "draft";
        this.room = undefined;
        return;
      }
    }
    this.step = "end";
    this.result = outcome;
  }

  checkpoint(): string {
    if (this.step !== "draft" && this.step !== "route") return "";
    const { seed, weapon, floor, lives, chips, score, kills, step } = this;
    return JSON.stringify({ seed, weapon, floor, lives, chips, score, kills, step });
  }

  static resume(raw: string): DiveRun | undefined {
    try {
      const d = JSON.parse(raw);
      const valid = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
      if (!valid(d.seed, 100000, 999999) || !WEAPON_ORDER.includes(d.weapon) ||
          !valid(d.floor, 1, DEPTH) || !valid(d.lives, 1, LIVES) || !valid(d.score, 0, 2000) ||
          !valid(d.kills, 0, 1000) || !["draft", "route"].includes(d.step)) return;
      const min = d.floor - 1 + Number(d.step === "route");
      if (!Array.isArray(d.chips) || d.chips.length < min || d.chips.length > min + d.floor - 1 ||
          !d.chips.every((id: Chip) => ids.includes(id)) || new Set(d.chips).size !== d.chips.length) return;
      const run = new DiveRun(d.seed, d.weapon);
      run.floor = d.floor;
      run.lives = d.lives;
      run.chips = d.chips;
      run.score = d.score;
      run.kills = d.kills;
      run.step = d.step;
      return run;
    } catch { return; }
  }
}

export function encounter(run: DiveRun, room: Room, name: string): { setup: MatchSetup; players: RosterEntry[] } {
  const setup: MatchSetup = { mode: room.goal === "hold" ? "control" : "turf", map: room.map, skill: room.skill,
    seconds: room.seconds, palette: 3, bots: null, teamSize: 2 };
  const players: RosterEntry[] = [{ id: 0, name, team: 0, bot: false, weapon: run.weapon, slot: 0 }];
  room.enemies.forEach((weapon, slot) => players.push({
    id: 100 + slot, name: room.goal === "boss" ? "渊主" : slot ? "雾刺" : "潮卫", team: 1, weapon, bot: true, slot,
  }));
  return { setup, players };
}
