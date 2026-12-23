/** Every tuned number in one place: teams, movement, weapons, the match. */

export type Team = 0 | 1;
export type WeaponId = "blaster" | "roller" | "longshot" | "scatter" | "gatling" | "cannon" | "brush" | "ricochet";

/** Ink colour pairs; a match picks one. [team 0, team 1]. */
export const PALETTES: [number, number][] = [
  [0xff7a1a, 0x3a5bff],
  [0xb6f000, 0xd92bd9],
  [0xffd21a, 0x7b3dff],
  [0xff3d7f, 0x13d4c0],
];
export const PALETTE_NAMES = ["橙 / 蓝", "青柠 / 品红", "柠檬黄 / 紫", "玫红 / 青"];

/** Transport ceiling. The host also checks the selected team size at admission. */
export const MAX_PLAYERS = 6;

export const MOVE = {
  walk: 5.6,
  /** In the enemy's ink: slowed, and it stings. */
  enemyInkWalk: 2.4,
  enemyInkDps: 12,
  enemyInkHpFloor: 40,
  swim: 10.5,
  swimAir: 7.5,
  accel: 38,
  airAccel: 14,
  gravity: 26,
  jump: 9.2,
  swimJump: 10.5,
  stepUp: 0.55,
  radius: 0.42,
  height: 1.55,
  /** Walls are climbable while swimming in own ink on them? no: walls aren't paintable. */
};

export const INK = {
  max: 100,
  /** Per second, standing still / walking, swimming in own ink. */
  regenIdle: 12,
  regenSwim: 55,
  regenDelay: 0.35,
};

export const HP = { max: 100, regenDelay: 1.6, regen: 60, respawn: 3.2, spawnShield: 2.5 };

export interface WeaponDef {
  id: WeaponId;
  name: string;
  kind: "auto" | "roller" | "charge";
  blurb: string;
  /** auto: seconds between shots. */
  rate: number;
  ink: number;
  damage: number;
  speed: number;
  range: number;
  spread: number;
  splat: number;
  /** Special gauge points (painted area) needed. */
  special: number;
  walkWhileFiring: number;
  /** auto: blobs per trigger pull (a shotgun), each with its own spread. */
  pellets?: number;
  /** auto: seconds the trigger must be held before the first shot (a gatling spinning up). */
  windup?: number;
  /** A shot that bursts where it lands, hits, or runs out of range. */
  blast?: { radius: number; near: number; far: number; extraHitRadius: number };
  /** roller: stripe width (m), seconds between contact hits (0: every step), the tap's fan. */
  rollWidth?: number;
  rollHitCD?: number;
  flingCount?: number;
  flingDamage?: number;
  /** Size of the flying blob (drawing only). */
  shotSize?: number;
  /** Paints a thin trail of droplets in flight. */
  trail?: boolean;
  /** Fraction of damage retained after one bounce off a vertical face. */
  ricochet?: number;
  /** Damage fraction beyond 1.5 times nominal range. No falloff before nominal range. */
  farDamage?: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  blaster: {
    id: "blaster",
    name: "速射枪",
    kind: "auto",
    get blurb() { return `中距离连发，${this.range} 米内每发 ${this.damage} 伤害，超出后逐渐衰减。`; },
    rate: 0.1,
    ink: 1.0,
    damage: 31,
    farDamage: 0.72,
    speed: 30,
    range: 13,
    spread: 0.055,
    splat: 0.72,
    special: 190,
    walkWhileFiring: 0.72,
    trail: true,
  },
  roller: {
    id: "roller",
    name: "滚筒",
    kind: "roller",
    blurb: "按住铺宽路，碾过敌人可一击击倒。点按甩墨。",
    rate: 0.48,
    ink: 6,
    damage: 125,
    flingDamage: 50,
    speed: 26,
    range: 9,
    spread: 0.22,
    splat: 1.05,
    special: 170,
    walkWhileFiring: 1.16,
  },
  longshot: {
    id: "longshot",
    name: "蓄力狙",
    kind: "charge",
    get blurb() { return `蓄满 ${this.rate} 秒可一枪击倒，最远 ${this.range} 米。短蓄射程较短。`; },
    rate: 1.05,
    ink: 18,
    damage: 100,
    speed: 0,
    range: 24,
    spread: 0,
    splat: 0.55,
    special: 200,
    walkWhileFiring: 0.35,
  },
  scatter: {
    id: "scatter",
    name: "散弹枪",
    kind: "auto",
    blurb: "一枪喷出一把墨弹，近身贴脸最狠，射程短。",
    rate: 0.5,
    ink: 5,
    damage: 21,
    speed: 30,
    range: 7.5,
    spread: 0.11,
    splat: 0.98,
    special: 180,
    walkWhileFiring: 0.95,
    pellets: 6,
    shotSize: 0.75,
  },
  gatling: {
    id: "gatling",
    name: "加特林",
    kind: "auto",
    blurb: "按住先转半秒，然后疯狂连射，射程远，开火时走得慢。",
    rate: 0.05,
    ink: 0.75,
    damage: 14,
    speed: 34,
    range: 17,
    spread: 0.06,
    splat: 0.65,
    special: 210,
    walkWhileFiring: 0.45,
    windup: 0.55,
    shotSize: 0.8,
    trail: true,
  },
  cannon: {
    id: "cannon",
    name: "墨炮",
    kind: "auto",
    blurb: "直击一炮击倒。爆炸能封路，掩体能挡住爆炸伤害。",
    rate: 0.82,
    ink: 10,
    damage: 125,
    speed: 31,
    range: 13,
    spread: 0.015,
    splat: 1.1,
    special: 180,
    walkWhileFiring: 0.6,
    blast: { radius: 2.15, near: 55, far: 26, extraHitRadius: 0.16 },
    shotSize: 2,
  },
  ricochet: {
    id: "ricochet",
    name: "跳弹枪",
    kind: "auto",
    get blurb() { return `撞墙可反弹一次。${this.range} 米内直击 ${this.damage}，反弹 ${Math.round(this.damage * this.ricochet!)}，超出后衰减。`; },
    rate: 0.18,
    ink: 1.8,
    damage: 38,
    farDamage: 0.68,
    speed: 31,
    range: 16,
    spread: 0.025,
    splat: 0.90,
    special: 195,
    walkWhileFiring: 0.82,
    shotSize: 1.15,
    ricochet: 0.8,
  },
  brush: {
    id: "brush",
    name: "刷子",
    kind: "roller",
    blurb: "按住快速刷出窄路，连续点按可近身甩墨。",
    rate: 0.2,
    ink: 3,
    damage: 40,
    speed: 25,
    range: 7,
    spread: 0.2,
    splat: 0.72,
    special: 160,
    walkWhileFiring: 1.35,
    rollWidth: 1.35,
    rollHitCD: 0.24,
    flingCount: 5,
    flingDamage: 34,
    shotSize: 0.7,
  },
};
export const WEAPON_ORDER: WeaponId[] = ["blaster", "scatter", "gatling", "cannon", "roller", "brush", "longshot", "ricochet"];

/** Shared by the shot simulation and bots predicting the flight of a blob. */
export const SHOT = { muzzleHeight: 1.15, muzzleOffset: 0.5, gravity: 7, lateGravity: 30, lift: 0.035, flingLift: 0.16, flingSpeed: 0.8 };
export const BEAM = { recovery: 0.19, minCharge: 0.14, partialDamage: 40, reach: (charge: number) => 0.46 + 0.54 * charge };
export const BOMB = { ink: 65, fuse: 0.7, radius: 3.4, damageNear: 180, damageFar: 40, speed: 13, up: 7 };
export const SPECIAL = { radius: 5.2, damage: 160, rise: 0.55 };

export const MATCH = { seconds: 180, countdown: 3.0, results: 9 };

/**
 * Bot skill: aim error (rad), reaction (s), how often it thinks about bombs; how often it
 * rethinks (s), how long it strafes one way (s), how long it sits on a full special (s), how
 * near it notices a hidden (submerged) enemy (m), the chance per second it hops to dodge, the
 * ink level that sends it to refill, and whether it picks off the weakest enemy in sight.
 */
export const BOT_SKILL = {
  chill: { aim: 0.16, react: 0.55, bombs: 0.15, think: 0.35, strafe: 0.6, holdSpecial: 9, sense: 5, hop: 0, refill: 18, focus: false },
  fresh: { aim: 0.08, react: 0.32, bombs: 0.35, think: 0.35, strafe: 0.6, holdSpecial: 9, sense: 5, hop: 0, refill: 18, focus: false },
  fierce: { aim: 0.035, react: 0.18, bombs: 0.6, think: 0.35, strafe: 0.6, holdSpecial: 9, sense: 5, hop: 0, refill: 18, focus: false },
  /** 地狱: near-perfect aim, quick to react and rethink, dodges, focuses the weakest, specials at once. */
  legend: { aim: 0.010, react: 0.075, bombs: 0.9, think: 0.145, strafe: 0.28, holdSpecial: 2.5, sense: 8, hop: 0.9, refill: 26, focus: true },
  /** 终极: predict shots and use each weapon's best engagement distance. */
  ultimate: { aim: 0.002, react: 0.015, bombs: 1.5, think: 0.05, strafe: 0.23, holdSpecial: 3, sense: 8, hop: 0, refill: 23, focus: true },
} as const;
export type BotSkill = keyof typeof BOT_SKILL;

export const NET = { snapHz: 20, inputHz: 30 };
