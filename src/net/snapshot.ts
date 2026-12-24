import type { Player, World, GameEvent, MatchState } from "../game/world";
import type { PointState } from "../game/control";

const r2 = (v: number) => Math.round(v * 100) / 100;
const SWIM = 1, SUBMERGED = 2, DEAD = 4, FIRING = 8, GROUNDED = 16, ROLLING = 32, DASH = 64;

function flags(p: Player): number {
  return (p.swim ? SWIM : 0) | (p.submerged ? SUBMERGED : 0) | (p.dead ? DEAD : 0) |
    (p.firing ? FIRING : 0) | (p.onGround ? GROUNDED : 0) | (p.rolling ? ROLLING : 0) | (p.dashing ? DASH : 0);
}

function stance(p: Player, bits: number): void {
  p.swim = !!(bits & SWIM);
  p.submerged = !!(bits & SUBMERGED);
  p.firing = !!(bits & FIRING);
  p.rolling = !!(bits & ROLLING);
  p.onGround = !!(bits & GROUNDED);
  p.dashing = !!(bits & DASH);
}

function interpolateFromHere(p: Player): void {
  const t = Math.min(1, p.lerpT);
  p.from.lerp(p.to, t);
  const d = p.toYaw - p.fromYaw;
  p.fromYaw += Math.atan2(Math.sin(d), Math.cos(d)) * t;
  p.lerpT = 0;
}

export function motion(p: Player): number[] {
  return [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.vel.x), r2(p.vel.y), r2(p.vel.z),
    r2(p.yaw), r2(p.pitch), flags(p), r2(p.charge), Math.round(p.ink), r2(p.dashCD)];
}

export function applyMotion(p: Player, a: number[]): void {
  if (!Array.isArray(a) || a.length !== 12 || !a.every(Number.isFinite)) return;
  interpolateFromHere(p);
  p.pos.set(a[0], a[1], a[2]);
  p.vel.set(a[3], a[4], a[5]);
  p.toYaw = p.yaw = a[6];
  p.pitch = a[7];
  stance(p, a[8]);
  p.charge = a[9];
  p.ink = a[10];
  p.dashCD = a[11];
  p.to.copy(p.pos);
}

export interface Snapshot {
  t: "snap";
  st: MatchState;
  c: number;
  P: number[][];
  E: GameEvent[];
  point?: PointState;
  splits?: World["splits"];
}

export function snapshot(w: World): Snapshot {
  const point = w.point?.snapshot();
  const P = [...w.players.values()].map(p => [
    p.id, r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.yaw), r2(p.pitch), flags(p),
    Math.round(p.hp), r2(p.special), Math.round(p.turf), p.kills, p.deaths, r2(p.respawnT),
    r2(p.vel.x), r2(p.vel.z), Math.round(p.ink), r2(p.shieldT), ...(point ? [p.pointTenths] : []),
  ]);
  const splits = w.state === "results" ? w.splits : undefined;
  return { t: "snap", point, st: w.state, c: r2(w.clock), P, E: w.out.splice(0), splits };
}

export function applySnapshot(w: World, m: Snapshot): void {
  w.clock = m.c;
  if (w.point && m.point) Object.assign(w.point, m.point);
  if (m.splits) w.splits = m.splits;
  for (const event of m.E) w.apply(event);
  for (const a of m.P) {
    const p = w.players.get(a[0]);
    if (!p) continue;
    p.hp = a[7];
    p.special = a[8];
    p.turf = a[9];
    p.kills = a[10];
    p.deaths = a[11];
    p.respawnT = a[12];
    p.shieldT = a[16];
    if (w.point) p.pointSeconds = a[17] / 10;
    p.dead = !!(a[6] & DEAD);
    if (p.id === w.localId) continue; // Local movement, ink and dash cooldown are predicted.
    interpolateFromHere(p);
    p.pos.set(a[1], a[2], a[3]);
    p.to.copy(p.pos);
    p.toYaw = p.yaw = a[4];
    p.pitch = a[5];
    stance(p, a[6]);
    p.vel.set(a[13], 0, a[14]);
    p.ink = a[15];
  }
  w.state = m.st;
}
