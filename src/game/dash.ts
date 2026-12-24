import type { Player } from "./world";
import type { PaintGrid } from "../world/paint";

export const DASH = { ink: 20, speed: 18, duration: 10 / 60, cooldown: 2 };

export function dashStatus(p: Player, paint: PaintGrid): string {
  if (p.dead || p.specialT >= 0) return "等待";
  if (p.dashCD > 0) return (Math.ceil(p.dashCD * 10) / 10).toFixed(1) + "s";
  if (p.ink < DASH.ink) return "缺墨";
  if (!p.onGround || paint.ownerAt(p.pos.x, p.pos.z) !== p.team + 1) return "需己墨";
  return "";
}

/** One press, one commitment. Keep normal vertical physics, cover collision and hit tests. */
export function moveDash(p: Player, paint: PaintGrid, dt: number): boolean {
  p.dashCD = p.dashCD <= dt + 1e-8 ? 0 : p.dashCD - dt;
  if (p.c.dash && !dashStatus(p, paint)) {
    const len = Math.hypot(p.c.mx, p.c.mz);
    p.dashX = len > 0.1 ? p.c.mx / len : Math.sin(p.c.yaw);
    p.dashZ = len > 0.1 ? p.c.mz / len : Math.cos(p.c.yaw);
    p.ink -= DASH.ink;
    p.inkDelay = 0.5;
    p.dashT = DASH.duration;
    p.dashCD = DASH.cooldown;
  }
  p.c.dash = false;
  if (p.dashT <= 0) {
    if (p.dashing) p.vel.x = p.vel.z = 0;
    return false;
  }
  p.dashT = p.dashT <= dt + 1e-8 ? 0 : p.dashT - dt;
  p.vel.x = p.dashX * DASH.speed;
  p.vel.z = p.dashZ * DASH.speed;
  return true;
}
