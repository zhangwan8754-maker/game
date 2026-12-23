// One source of truth for the lobby preview, offline practice and host match creation.
import { type BotSkill, type Team, type WeaponId, WEAPON_ORDER } from "../config";
import type { MatchMode } from "./control";

export interface RosterEntry {
  id: number;
  name: string;
  team: Team;
  weapon: WeaponId;
  bot: boolean;
  slot: number;
  peer?: string;
}

export interface MatchSetup {
  mode: MatchMode;
  map: number;
  palette: number;
  seconds: number;
  skill: BotSkill;
  teamSize: 2 | 3;
  /** null fills all vacancies. Manual counts are independent for A and B. */
  bots: [number, number] | null;
}

const TEAMS = [0, 1] as const;

export function humanCount(roster: RosterEntry[], team: Team): number {
  return roster.filter((r) => !r.bot && r.team === team).length;
}

export function canFit(roster: RosterEntry[], size: number): boolean {
  return TEAMS.every((t) => humanCount(roster, t) <= size);
}

export function botCounts(roster: RosterEntry[], setup: MatchSetup): [number, number] {
  const count = (t: Team) => {
    const vacancies = setup.teamSize - humanCount(roster, t);
    return Math.max(0, Math.min(vacancies, setup.bots?.[t] ?? vacancies));
  };
  return [count(0), count(1)];
}

const NAMES = ["Pip", "Squish", "Dot", "Nib", "Glop", "Wisp", "Fizz", "Ripple", "Mop", "Blip", "Goo", "Swash"];
const ULTIMATE: WeaponId[] = ["longshot", "blaster", "gatling"];

export function matchRoster(roster: RosterEntry[], setup: MatchSetup, round: number): RosterEntry[] {
  const out = roster.filter((r) => !r.bot).map((h) => ({ ...h }));
  const counts = botCounts(out, setup);
  let n = 0;
  for (const team of TEAMS) {
    const have = out.filter((e) => e.team === team);
    have.forEach((e, i) => (e.slot = i));
    for (let i = 0; i < counts[team]; i++) {
      const slot = have.length + i;
      const weapon = setup.skill === "ultimate" && !have.length
        ? ULTIMATE[slot]
        : WEAPON_ORDER[(slot * 2 + team * 5 + n + round) % WEAPON_ORDER.length];
      const name = NAMES[(n * 5 + setup.map * 3 + team) % NAMES.length];
      out.push({ id: 100 + n++, name, team, weapon, bot: true, slot });
    }
  }
  return out;
}
