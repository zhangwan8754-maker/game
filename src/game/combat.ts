/** Close combat for the top difficulty. Only produces normal player controls. */
import { BEAM, MOVE, SHOT, SPECIAL, WEAPONS, type WeaponId } from "../config";
import type { Arena } from "../world/map";
import { moveSpeed, type Player, type World } from "./world";

// Beyond the listed range blobs drop faster, but can still hit. Cannon rounds burst instead.
export const ENGAGE: Record<WeaponId, number> = {
  blaster: 22, ricochet: 23, gatling: 25, scatter: 16, cannon: 14, roller: 19, brush: 19, longshot: WEAPONS.longshot.range,
};

/** Remember reversals instead of extrapolating a strafing player straight through every turn. */
export class AimTrack {
  private target: Player | null = null;
  private direction = 0;
  private elapsed = 0;
  private interval = 0;
  private lateral = 0;

  reset(): void {
    this.target = null;
  }

  aim(p: Player, t: Player, arena: Arena, dt: number): [number, number] {
    const w = p.w;
    const dx = t.pos.x - p.pos.x;
    const dz = t.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const lateral = (t.vel.x * dz - t.vel.z * dx) / d;
    if (this.target !== t) {
      this.target = t;
      this.lateral = lateral;
      this.direction = this.interval = this.elapsed = 0;
    }
    this.elapsed += dt;
    if (Math.abs(lateral) > 1 && Math.sign(lateral) !== this.direction) {
      if (this.direction && this.elapsed > 0.18 && this.elapsed < 1.1) {
        this.interval = this.interval ? this.interval * 0.4 + this.elapsed * 0.6 : this.elapsed;
      } else this.interval = 0;
      this.direction = Math.sign(lateral);
      this.elapsed = 0;
    }
    const braking = (lateral - this.lateral) / dt;
    this.lateral = lateral;
    // Aim from the next muzzle position. The host moves the shooter before firing.
    const speed = w.speed * (w.kind === "roller" ? SHOT.flingSpeed : 1);
    let time = 0;
    let x = dx, z = dz;
    for (let i = 0; i < 3; i++) {
      const lead = time + dt;
      let side = lead;
      if (Math.abs(lateral) > 1 && lead > 0.14 && this.elapsed > 0.03 && this.elapsed < 0.8) {
        // Hedge long leads until a sustained run is clear. Brake sooner on a measured slowdown.
        side = 0.14 + (lead - 0.14) * 0.35;
        if (braking * lateral < -10) side = Math.max(-lead * 0.45, lead + 0.5 * braking * lead * lead / lateral);
      }
      if (this.interval && this.elapsed < this.interval) {
        const turn = this.interval - this.elapsed;
        if (lead > turn) side = Math.max(-0.2, 2 * turn - lead);
      }
      const correction = (side - lead) * lateral / d;
      x = dx + t.vel.x * lead + dz * correction - p.vel.x * dt;
      z = dz + t.vel.z * lead - dx * correction - p.vel.z * dt;
      if (!speed) break;
      time = Math.max(0, Math.hypot(x, z) - SHOT.muzzleOffset) / speed;
    }
    let height = t.pos.y;
    if (!t.onGround) {
      const ground = arena.height(t.pos.x, t.pos.z);
      height = Math.max(ground, height + t.vel.y * time - 0.5 * MOVE.gravity * time * time);
    }
    const centre = t.submerged && w.kind !== "charge" ? 0.2 : 0.8;
    const range = w.kind === "roller" ? w.range * 0.8 : w.range;
    const extra = speed ? Math.max(0, time - range / speed) : 0;
    const drop = 0.5 * (SHOT.gravity * time * time + (SHOT.lateGravity - SHOT.gravity) * extra * extra);
    const dy = height + centre - (p.pos.y + p.vel.y * dt + SHOT.muzzleHeight) + drop;
    const lift = w.kind === "roller" ? SHOT.flingLift : w.kind === "auto" ? SHOT.lift : 0;
    return [Math.atan2(x, z), Math.atan2(dy, Math.max(0.3, Math.hypot(x, z) - SHOT.muzzleOffset)) - lift];
  }
}

/** Choose the soonest lethal sequence. Multiple short beams can beat a full charge up close. */
export function holdTrigger(p: Player, t: Player, d: number, dt: number): boolean {
  const w = p.w;
  if (w.kind === "charge") {
    if (p.charge >= 1) return false;
    const distance = p.pos.distanceTo(t.pos);
    const taps = Math.ceil(t.hp / BEAM.partialDamage);
    const cost = w.ink * (0.35 + 0.65 * p.charge);
    const quick = (taps - 1) * (p.charge * w.rate + BEAM.recovery + dt) < (1 - p.charge) * w.rate;
    return !(p.charge > BEAM.minCharge && distance <= w.range * BEAM.reach(p.charge) && quick && p.ink >= cost * taps);
  }
  if (w.kind === "roller") {
    const roll = d > w.range * 0.85 || (w.id === "roller" && d < 3.6 && t.onGround);
    return roll || (p.heldFor === 0 && p.fireCD <= dt);
  }
  // Release between slow shots to regain full movement speed. Keep the gatling spinning.
  return !!w.windup || p.fireCD <= dt;
}

// Directions relative to the intended movement, starting with the preferred line.
const DIRECTIONS = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);

/** Compare prospective dodges against the closest approach of incoming shots. */
export function footwork(p: Player, t: Player, world: World, strafe: number): [number, number, boolean] {
  const dx = t.pos.x - p.pos.x;
  const dz = t.pos.z - p.pos.z;
  const d = Math.hypot(dx, dz);
  const fx = d ? dx / d : 0, fz = d ? dz / d : 1;
  const w = p.w;
  const rush = w.kind === "roller" || p.specialT >= 0 || (!!w.pellets && d > 4);
  const close = t.w.kind === "roller" || !!t.w.pellets;
  const ideal = rush ? 0 : w.pellets ? 2.6 : close ? w.range * 0.85 : w.range * 0.58;
  const retreat = t.specialT >= 0 && d < SPECIAL.radius + 2;
  const push = retreat ? -1 : rush ? 1 : Math.max(-1, Math.min(1, (d - ideal) / 2.5));
  const side = strafe * (retreat ? 0.15 : rush ? (d > 4 ? 0.65 : 0.1) : 2);
  const len = Math.hypot(push, side);
  const mx = (fx * push - fz * side) / len;
  const mz = (fz * push + fx * side) / len;
  const under = world.paint.ownerAt(p.pos.x, p.pos.z);
  const speed = moveSpeed(p, under !== 0 && under !== p.team + 1);
  const inertia = speed / (p.onGround ? MOVE.accel : MOVE.airAccel);
  const canJump = p.onGround && p.specialT < 0;
  const ground = p.onGround ? 0 : world.arena.height(p.pos.x, p.pos.z) - p.pos.y;
  let best = -Infinity;
  let moveX = mx, moveZ = mz, hop = false;
  for (const [cos, sin] of DIRECTIONS) {
    const x = mx * cos - mz * sin;
    const z = mz * cos + mx * sin;
    const px = p.pos.x + x * 1.15;
    const pz = p.pos.z + z * 1.15;
    const rise = world.arena.height(px, pz) - p.pos.y;
    const ink = world.paint.ownerAt(px, pz);
    let score = cos + (x * p.vel.x + z * p.vel.z) * 0.18;
    // Make the opponent turn to follow us: running along the line of fire is easy to track.
    if (!rush && !retreat) score += Math.abs(x * fz - z * fx);
    if (ink) score += ink === p.team + 1 ? 0.25 : -0.55;
    let grounded = rise > MOVE.stepUp ? 5 : 0;
    let jumping = (rise > 1.55 ? 5 : 0) + (rush ? 1 : 0.8);
    for (const s of world.shots) {
      if (s.team === p.team || s.dead) continue;
      const rx = s.pos.x - p.pos.x, rz = s.pos.z - p.pos.z;
      const vx = s.vel.x - x * speed, vz = s.vel.z - z * speed;
      const time = -(rx * vx + rz * vz) / (vx * vx + vz * vz + 0.01);
      if (time <= 0 || time > 0.52) continue;
      // Account for the time needed to change direction, especially in mid-air.
      const lag = inertia * (1 - Math.exp(-time / inertia));
      const ex = rx + vx * time + (x * speed - p.vel.x) * lag;
      const ez = rz + vz * time + (z * speed - p.vel.z) * lag;
      const horizontal = ex * ex + ez * ez;
      if (horizontal > 1.5) continue;
      const y = s.pos.y + s.vel.y * time - 0.5 * SHOT.gravity * time * time - p.pos.y - 0.8;
      const fall = 0.5 * MOVE.gravity * time * time;
      const dy = y - Math.max(ground, p.vel.y * time - fall);
      const jy = y - (MOVE.jump * time - fall);
      const weight = Math.min(10, s.damage * 0.16) * (1 - time);
      grounded += weight * Math.max(0, 0.9 - horizontal - dy * dy);
      // Delay a hop until a shot is close. Staying grounded lets us change direction faster.
      jumping += weight * Math.max(0, 0.9 - horizontal - (time > 0.16 ? dy * dy : jy * jy));
    }
    const jump = canJump && jumping < grounded;
    score -= jump ? jumping : grounded;
    if (score > best) {
      best = score;
      moveX = x;
      moveZ = z;
      hop = jump;
    }
  }
  return [moveX, moveZ, hop];
}
