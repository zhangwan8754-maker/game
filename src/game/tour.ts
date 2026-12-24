import { WEAPON_ORDER, type BotSkill, type WeaponId } from "../config";
import { matchRoster, type MatchSetup, type RosterEntry } from "./roster";

export const SKILL_NAME: Record<BotSkill, string> = { chill: "休闲", fresh: "普通", fierce: "凶猛", legend: "地狱", ultimate: "终极" };

interface Stop {
  map: number;
  skill: BotSkill;
  tip: string;
  ally: WeaponId;
  enemies: [WeaponId, WeaponId];
}

/** A fixed matchup per arena. Practice rounds, guest setup and retry count cannot change it. */
export const TOUR: Stop[] = [
  { map: 0, skill: "fresh", tip: "先涂满中区，再沿右侧坡道铺路。", ally: "blaster", enemies: ["scatter", "blaster"] },
  { map: 3, skill: "fierce", tip: "沿河床涂出撤退路线，跳上河岸打侧翼。", ally: "cannon", enemies: ["cannon", "ricochet"] },
  { map: 1, skill: "fierce", tip: "绕开铁格栅，借高台向圈内补墨。", ally: "longshot", enemies: ["gatling", "roller"] },
  { map: 4, skill: "legend", tip: "借摊位躲开跳弹，预告出现就准备转场。", ally: "cannon", enemies: ["ricochet", "brush"] },
  { map: 2, skill: "ultimate", tip: "利用塔身断开狙击线，提前涂好两翼。", ally: "ricochet", enemies: ["longshot", "blaster"] },
];

export function tourSetup(stop: Stop): MatchSetup {
  return { mode: "relay", map: stop.map, palette: 0, teamSize: 2, bots: null, skill: stop.skill, seconds: 90 };
}

export function tourRoster(humans: RosterEntry[], stop: Stop): RosterEntry[] {
  const entries = matchRoster(humans, tourSetup(stop), 0);
  for (const r of entries) {
    if (r.bot) r.weapon = r.team === 0 ? stop.ally : stop.enemies[r.slot];
  }
  return entries;
}

export function participated(p: { pointTenths: number; kills: number; turf: number }): boolean {
  return p.pointTenths >= 10 || p.kills > 0 || p.turf >= 20;
}

type Scores = Partial<Record<WeaponId, number>>;
export type Records = Scores[];

export function readRecords(raw: string): Records {
  let data;
  try { data = JSON.parse(raw); } catch { data = []; }
  return TOUR.map((_, index) => {
    const scores: Scores = {};
    for (const id of WEAPON_ORDER) {
      const value = data?.[index]?.[id];
      if (Number.isInteger(value) && Math.abs(value) <= 90) scores[id] = value;
    }
    return scores;
  });
}

export function record(scores: Scores, weapon: WeaponId, margin: number): boolean {
  const previous = scores[weapon];
  if (previous !== undefined && previous >= margin) return false;
  scores[weapon] = margin;
  return true;
}

export function marginLabel(n: number | undefined): string {
  return n === undefined ? "未挑战" : n > 0 ? "+" + n : String(n);
}
