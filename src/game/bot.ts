/**
 * Bots (run by the host). A coarse 1 m walk grid with A* for getting around; a small brain that
 * switches between painting (go where the turf isn't ours, inking the way), fighting (an enemy
 * in sight and range: aim with a skill-dependent error, strafe, fire, the odd bomb and the
 * special), and refilling (swim in own ink when the tank runs low).
 */
import { BEAM, BOMB, BOT_SKILL, type BotSkill, MOVE, SHOT, SPECIAL } from "../config";
import type { Arena } from "../world/map";
import { hashRng } from "../world/paint";
import { canContest, insidePoint, POINT_RADIUS } from "./control";
import { AimTrack, ENGAGE, footwork, holdTrigger } from "./combat";
import type { Player, World } from "./world";

export class NavGrid {
  readonly w: number;
  readonly d: number;
  readonly h: Float32Array;

  constructor(readonly arena: Arena) {
    const def = arena.def;
    this.w = def.halfX * 2;
    this.d = def.halfZ * 2;
    this.h = new Float32Array(this.w * this.d);
    for (let j = 0; j < this.d; j++)
      for (let i = 0; i < this.w; i++) {
        const [x, z] = this.centre(i, j);
        // A cell is as high as its highest point (a wall that clips a cell makes it a wall).
        this.h[j * this.w + i] = Math.max(arena.height(x, z), arena.height(x - 0.35, z - 0.35), arena.height(x + 0.35, z + 0.35), arena.height(x - 0.35, z + 0.35), arena.height(x + 0.35, z - 0.35));
      }
  }

  centre(i: number, j: number): [number, number] {
    return [i + 0.5 - this.arena.def.halfX, j + 0.5 - this.arena.def.halfZ];
  }

  cell(x: number, z: number): [number, number] {
    return [Math.max(0, Math.min(this.w - 1, Math.floor(x + this.arena.def.halfX))), Math.max(0, Math.min(this.d - 1, Math.floor(z + this.arena.def.halfZ)))];
  }

  /** Can walk (or drop) from a to b: up by no more than a step, down any amount. */
  private pass(a: number, b: number, rise: number): boolean {
    return this.h[b] - this.h[a] <= rise;
  }

  path(fx: number, fz: number, tx: number, tz: number, maxNodes = 4000, rise = MOVE.stepUp + 0.05): [number, number][] | null {
    const [si, sj] = this.cell(fx, fz);
    const [ti, tj] = this.cell(tx, tz);
    const W = this.w;
    const start = sj * W + si;
    const goal = tj * W + ti;
    const g = new Map<number, number>([[start, 0]]);
    const came = new Map<number, number>();
    const open: [number, number][] = [[0, start]];
    const hdist = (n: number) => Math.hypot((n % W) - ti, Math.floor(n / W) - tj);
    let seen = 0;
    while (open.length && seen++ < maxNodes) {
      // Binary heap pop.
      const top = open[0];
      const last = open.pop()!;
      if (open.length) {
        open[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1;
          const r = l + 1;
          let m = k;
          if (l < open.length && open[l][0] < open[m][0]) m = l;
          if (r < open.length && open[r][0] < open[m][0]) m = r;
          if (m === k) break;
          [open[k], open[m]] = [open[m], open[k]];
          k = m;
        }
      }
      const cur = top[1];
      if (cur === goal) {
        const out: [number, number][] = [];
        let n: number | undefined = cur;
        while (n !== undefined && n !== start) {
          out.push(this.centre(n % W, Math.floor(n / W)));
          n = came.get(n);
        }
        return out.reverse();
      }
      const ci = cur % W;
      const cj = Math.floor(cur / W);
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di;
          const nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= W || nj >= this.d) continue;
          const n = nj * W + ni;
          if (!this.pass(cur, n, rise)) continue;
          // No corner cutting past walls.
          if (di && dj && (!this.pass(cur, cj * W + ni, rise) || !this.pass(cur, nj * W + ci, rise))) continue;
          const cost = (g.get(cur) ?? 0) + (di && dj ? 1.414 : 1);
          if (cost < (g.get(n) ?? Infinity)) {
            g.set(n, cost);
            came.set(n, cur);
            const f = cost + hdist(n);
            open.push([f, n]);
            let k = open.length - 1;
            while (k > 0) {
              const pk = (k - 1) >> 1;
              if (open[pk][0] <= open[k][0]) break;
              [open[k], open[pk]] = [open[pk], open[k]];
              k = pk;
            }
          }
        }
    }
    return null;
  }
}

type Mode = "paint" | "fight" | "refill";
const PATCH_OFFSETS = [[-2, 0], [2, 0], [0, -2], [0, 2]];

export class BotBrain {
  private readonly track = new AimTrack();
  private path: [number, number][] = [];
  private goalX = 0;
  private mode: Mode = "paint";
  private thinkT = 0;
  private target: Player | null = null;
  private seenT = 0;
  private strafe = 1;
  private strafeT = 0;
  private stuckT = 0;
  private lastX = 0;
  private lastZ = 0;
  private aimErrYaw = 0;
  private aimErrPitch = 0;
  private fullFor = 0;
  private swimT = 0;
  private readonly R: () => number;

  constructor(
    readonly p: Player,
    public skill: BotSkill,
    seed: number,
  ) {
    this.R = hashRng(seed * 7919 + p.id);
  }

  update(dt: number, world: World, nav: NavGrid): void {
    const p = this.p;
    const c = p.c;
    const S = BOT_SKILL[this.skill];
    const ultimate = this.skill === "ultimate";
    c.dash = c.fire = c.bomb = c.special = c.jump = false;
    if (p.dead) {
      this.path = [];
      if (ultimate) {
        this.thinkT = this.swimT = 0;
        this.target = null;
        this.track.reset();
      }
      c.mx = c.mz = 0;
      return;
    }
    const relay = world.point?.relay;
    // Send one winger ahead while the last teammate at the live zone stays to score.
    const rotate = relay?.next != null && relay.left <= (ultimate ? 6 : 4) && p.slot === 1
      && (!canContest(p, relay.x) || this.hasTeammateOnPoint(world));
    const goal = rotate ? relay.next! : relay?.x ?? 0;
    if (this.goalX !== goal) {
      this.goalX = goal;
      this.path = [];
      this.thinkT = 0;
    }
    this.swimT -= dt;
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = S.think + this.R() * S.think * 0.55;
      this.think(world, nav);
    }
    const w = p.w;
    // Where to go.
    let gx = p.pos.x;
    let gz = p.pos.z;
    while (this.path.length && Math.hypot(this.path[0][0] - p.pos.x, this.path[0][1] - p.pos.z) < 0.7) this.path.shift();
    if (this.path.length) [gx, gz] = this.path[0];
    let mx = gx - p.pos.x;
    let mz = gz - p.pos.z;
    const ml = Math.hypot(mx, mz);
    if (ml > 1e-3) {
      mx /= ml;
      mz /= ml;
    } else mx = mz = 0;
    let yaw = ml > 0.1 ? Math.atan2(mx, mz) : p.yaw;
    let pitch = -0.28;

    const pathX = mx, pathZ = mz;
    const t = this.target;
    if (this.mode === "fight" && t && !t.dead) {
      const dx = t.pos.x - p.pos.x;
      const dz = t.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafeT = S.strafe + this.R() * S.strafe * 1.8;
        this.strafe = ultimate ? -this.strafe : this.R() < 0.5 ? -1 : 1;
        this.aimErrYaw = (this.R() - 0.5) * 2 * S.aim;
        this.aimErrPitch = (this.R() - 0.5) * S.aim;
      }
      if (ultimate) {
        [yaw, pitch] = this.track.aim(p, t, world.arena, dt);
      } else {
        const lead = w.kind === "charge" ? 0 : d / Math.max(w.speed, 1);
        yaw = Math.atan2(dx + t.vel.x * lead, dz + t.vel.z * lead);
        // Blast weapons aim at the feet (the burst catches a near miss); the rest at the body.
        const aimY = w.blast ? 0.25 : 0.7;
        pitch = Math.atan2(t.pos.y + aimY - (p.pos.y + SHOT.muzzleHeight), d);
        if (w.kind === "auto") pitch += Math.min(0.12, d * 0.006 * (30 / Math.max(w.speed, 1)));
      }
      yaw += this.aimErrYaw;
      pitch += this.aimErrPitch;
      this.seenT += dt;
      if (ultimate) {
        [mx, mz, c.jump] = footwork(p, t, world, this.strafe);
        // Keep a beam charged or the gatling spinning while acquiring a new target.
        c.fire = this.seenT > S.react ? holdTrigger(p, t, d, dt) : p.charge > 0 || (!!w.windup && p.heldFor > 0);
        // Throw beyond short weapon range. Firing first would spend the cooldown.
        const throwRange = d > Math.max(8, w.range + 0.5) && d < 12;
        if (this.seenT > S.react && throwRange && p.ink > BOMB.ink + S.refill && p.fireCD <= dt && this.R() < S.bombs * dt) {
          c.fire = false;
          c.bomb = true;
          pitch = 0.15;
        }
      } else {
        const want = w.kind === "roller" ? 0.8 : w.kind === "charge" ? w.range * 0.6 : w.range * 0.7;
        const fx = dx / (d || 1);
        const fz = dz / (d || 1);
        const push = d > want + 1 ? 1 : d < want - 2 ? -0.7 : 0;
        const side = this.strafe * (w.kind === "charge" ? 0.3 : 0.8);
        mx = fx * push - fz * side;
        mz = fz * push + fx * side;
        if (S.hop > 0 && p.onGround && this.R() < S.hop * dt) c.jump = true;
        if (this.seenT > S.react) {
          if (w.kind === "charge") {
            c.fire = this.skill === "legend"
              ? p.charge < 1 && !(t.hp <= BEAM.partialDamage && p.charge > 0.35 && d < 14)
              : !(p.charge >= 0.98 || (p.charge > 0.5 && d < 8));
          } else if (w.kind === "roller") c.fire = this.skill === "legend" ? holdTrigger(p, t, d, dt) : d < 6;
          else c.fire = d < w.range + 2;
          if (d > 7 && d < 14 && p.ink > 75 && this.R() < S.bombs * dt * 0.8) c.bomb = true;
        }
      }
      if (p.special >= w.special && d < (ultimate ? SPECIAL.radius : 7)) c.special = true;
    } else if (this.mode === "refill") {
      const own = world.paint.ownerAt(p.pos.x, p.pos.z) === p.team + 1;
      c.swim = own;
      if (ultimate && own && t && !t.dead) {
        const d = Math.hypot(p.pos.x - t.pos.x, p.pos.z - t.pos.z) || 1;
        const x = (p.pos.x - t.pos.x) / d, z = (p.pos.z - t.pos.z) / d;
        if (world.paint.ownerAt(p.pos.x + x, p.pos.z + z) === p.team + 1) {
          mx = x;
          mz = z;
        }
      }
      // With no route to paint, idle regen is guaranteed. Holding a charged weapon here
      // would prevent refilling forever while also never releasing the shot.
    } else {
      // Paint: ink the ground ahead as we go.
      if (ultimate && w.kind !== "roller") {
        if (w.kind === "charge") {
          // Lay down a lane, then swim it. Continuous charging slows a sniper to a crawl.
          pitch = -0.06;
          c.fire = this.swimT <= 0 && p.charge < 0.18;
          if (!c.fire && p.charge > 0) this.swimT = 0.65;
        } else {
          // Sweep across the route so consecutive shots cover fresh ground.
          if (ml > 0.1) yaw += Math.sin(world.clock * 3 + p.id) * 0.85;
          pitch = -0.16;
          c.fire = true;
        }
      } else if (w.kind === "auto") c.fire = p.ink > 15;
      else if (w.kind === "roller") c.fire = p.ink > 5;
      else {
        pitch = -0.18;
        c.fire = p.ink > 30 && p.charge < 0.55;
      }
    }
    // Swim to travel over our own ink when not shooting.
    const onOwn = world.paint.ownerAt(p.pos.x, p.pos.z) === p.team + 1;
    if (!c.fire && onOwn && ml > 2 && !(ultimate && p.charge > 0)) c.swim = true;
    else if (this.mode !== "refill") c.swim = false;
    if (world.point && this.mode !== "refill") {
      // Keep steering along the approach even while aiming. Once inside, let a teammate
      // cover the edges but avoid strafing the last defender out of the circle.
      const radius = Math.hypot(p.pos.x - this.goalX, p.pos.z);
      // Save the slow first shot for contact instead of painting the approach in enemy range.
      if (this.mode === "paint" && (w.blast || w.pellets) && radius < POINT_RADIUS + w.range) c.fire = false;
      const supported = !rotate && this.mode === "fight" && this.hasTeammateOnPoint(world);
      if (!supported && ml > 0.1 && p.onGround && world.arena.height(gx, gz) > p.pos.y + MOVE.stepUp) c.jump = true;
      if ((radius > POINT_RADIUS - 0.8 || world.point.contested && this.mode === "paint") && !supported && ml > 0.1) {
        mx = pathX;
        mz = pathZ;
      } else if (radius > POINT_RADIUS - 1 && (radius <= POINT_RADIUS || ml <= 0.1) && !supported) {
        mx = (this.goalX - p.pos.x) / radius;
        mz = -p.pos.z / radius;
      }
      if (radius <= POINT_RADIUS) {
        c.swim = false;
        if (relay && this.mode === "paint" && (rotate || world.point.owner !== p.team || relay.ink[p.team] < 560)) {
          // Paint a fan across the zone. Rollers need to move even after reaching their seat.
          yaw = Math.atan2(this.goalX - p.pos.x, -p.pos.z) + Math.sin(world.clock * 2.3 + p.slot * 3) * 1.1;
          pitch = -0.37;
          c.fire = w.kind !== "charge" || p.charge < 0.32;
          if (w.kind === "roller" && ml <= 0.1) {
            mx = Math.sin(yaw);
            mz = Math.cos(yaw);
          }
        } else if (this.mode === "paint" && ml <= 0.1) {
          // Sweep the opposing entrance. Save ink instead of endlessly firing at the floor.
          yaw = (p.team === 0 ? 0 : Math.PI) + Math.sin(world.clock * 1.5 + p.slot) * 0.7;
          pitch = -0.14;
          if (p.ink < 50 || w.kind === "roller" || world.clock % 3 > 1) c.fire = false;
        }
      }
    }
    if (c.fire) c.swim = false;
    // Hold the special a while at most.
    if (p.special >= w.special) {
      this.fullFor += dt;
      if (this.fullFor > S.holdSpecial) c.special = true;
    } else this.fullFor = 0;
    if (ultimate) {
      if (this.mode === "paint" && this.swimT > 0 && p.charge === 0 && ml > 0.1) c.swim = true;
      // Use the recovery between scatter/cannon shots to reposition or close the gap.
      if (this.mode === "fight" && !c.fire && p.fireCD > dt && p.heldFor === 0 && w.rate > 0.15) c.swim = true;
      if (t && this.mode === "fight" && w.kind === "roller" && p.pos.distanceTo(t.pos) > w.range * 0.85 && (onOwn || w.id === "roller")) {
        c.fire = false;
        c.swim = true;
      }
      if (c.special || c.bomb || (world.point && this.mode !== "refill" && insidePoint(p.pos.x, p.pos.z, this.goalX))) c.swim = false;
      for (const b of world.bombs) {
        if (b.team === p.team || !b.landed) continue;
        const dx = p.pos.x - b.pos.x;
        const dz = p.pos.z - b.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > BOMB.radius + MOVE.radius) continue;
        mx = d > 0 ? dx / d : 1;
        mz = d > 0 ? dz / d : 0;
        c.jump = p.onGround && b.fuse < 0.45;
        break;
      }
    }
    // A prepared exit or entry costs the same ink and weapon downtime as a human dash.
    if ((ultimate || this.skill === "legend") && onOwn && p.ink >= 48 && !p.dashCD && !p.charge && !c.special && !c.jump) {
      const entry = relay && Math.hypot(p.pos.x - this.goalX, p.pos.z) > POINT_RADIUS + 3 && this.mode === "paint";
      const dodge = this.mode === "fight" && p.hp < 55 && (!world.point || this.hasTeammateOnPoint(world));
      c.dash = !!(entry || dodge) && Math.hypot(mx, mz) > 0.5;
    }
    // Stuck: hop.
    const moved = Math.hypot(p.pos.x - this.lastX, p.pos.z - this.lastZ);
    this.lastX = p.pos.x;
    this.lastZ = p.pos.z;
    if (Math.hypot(mx, mz) > 0.3 && moved < dt * 0.6) {
      this.stuckT += dt;
      if (this.stuckT > 0.5) {
        c.jump = true;
        if (this.stuckT > 1.6) {
          this.path = [];
          this.thinkT = 0;
          this.stuckT = 0;
        }
      }
    } else this.stuckT = 0;
    c.mx = mx;
    c.mz = mz;
    c.yaw = yaw;
    c.pitch = pitch;
  }

  private think(world: World, nav: NavGrid): void {
    const p = this.p;
    const a = world.arena;
    const S = BOT_SKILL[this.skill];
    const ultimate = this.skill === "ultimate";
    // Fight whoever is closest and in sight (a sharp bot: the weakest one in reach).
    let best: Player | null = null;
    let bd = Infinity;
    for (const q of world.players.values()) {
      if (q.team === p.team || q.dead || q.shieldT > 0) continue;
      const d = p.pos.distanceTo(q.pos);
      const range = ultimate ? ENGAGE[p.weapon] : p.w.range + 5;
      if (d > range || (q.submerged && d > S.sense)) continue;
      const f = a.raycast(p.pos.x, p.pos.y + 1.2, p.pos.z, q.pos.x, q.pos.y + 0.9, q.pos.z);
      if (f < 0.98) continue;
      let score = S.focus ? d * 0.5 + q.hp * 0.12 : d;
      if (ultimate && d > p.w.range) score += 8;
      if (world.point && canContest(q, world.point.relay?.x)) score -= 12;
      if (score < bd) {
        bd = score;
        best = q;
      }
    }
    // Don't keep pulling an empty trigger in a duel. Rejoin quickly once we can fire again.
    const reserve = p.w.kind === "charge" && best && p.pos.distanceTo(best.pos) < 15 ? 8 : Math.max(5, p.w.ink);
    const needsInk = ultimate && (p.ink < reserve || (this.mode === "refill" && p.ink < 45));
    if (best && !needsInk) {
      if (this.target !== best) this.seenT = 0;
      this.target = best;
      if (world.point) this.approachPoint(nav);
      else this.path = [];
      this.mode = "fight";
      return;
    }
    this.target = needsInk ? best : null;
    this.track.reset();
    if (needsInk || p.ink < S.refill || (this.mode === "refill" && p.ink < 85)) {
      if (ultimate && this.mode !== "refill") this.path = [];
      this.mode = "refill";
      if (world.paint.ownerAt(p.pos.x, p.pos.z) === p.team + 1) this.path = [];
      else if (!ultimate || !this.path.length) this.goTo(this.find(world, 14, (o) => o === p.team + 1), nav);
      return;
    }
    if (ultimate && this.mode === "refill") this.path = [];
    if (world.point) {
      this.approachPoint(nav, world.point.contested && !world.point.relay);
      this.mode = "paint";
      return;
    }
    this.mode = "paint";
    // Pursuit in hunt rooms avoids spending the timer painting opposite ends of the map.
    if (world.dive && p.id !== world.localId && (world.dive.boss || world.dive.room.goal === "hunt")) {
      const player = world.players.get(world.localId)!;
      if (!player.dead && !player.submerged) {
        this.path = nav.path(p.pos.x, p.pos.z, player.pos.x, player.pos.z, 4000, 1.12) ?? [];
        return;
      }
    }
    if (this.path.length > 2) return;
    this.goTo(this.find(world, 26, (o) => o !== p.team + 1), nav);
  }

  private hasTeammateOnPoint(world: World): boolean {
    for (const q of world.players.values()) {
      if (q !== this.p && q.team === this.p.team && canContest(q, world.point?.relay?.x)) return true;
    }
    return false;
  }

  private approachPoint(nav: NavGrid, search = false): void {
    const p = this.p;
    if (this.mode === "refill") this.path = [];
    // A contested but unseen opponent is usually behind the central hill. Sweep the
    // opposite half of the ring instead of both teams guarding opposite blind corners.
    if (search && insidePoint(p.pos.x, p.pos.z)) {
      if (this.path.length) return;
      const sign = p.pos.z < 0 ? 1 : -1;
      const x = p.slot === 0 ? 0 : p.slot === 1 ? 1.5 : -1.5;
      this.path = nav.path(p.pos.x, p.pos.z, x, sign * 2, 4000, 1.15) ?? [];
      return;
    }
    if (Math.hypot(p.pos.x - this.goalX, p.pos.z) < POINT_RADIUS - 1.2) {
      this.path = [];
      return;
    }
    if (this.path.length) return;
    // Spread entries by seat. A nearer fallback covers tall platforms with side ramps.
    const side = p.team === 0 ? 1 : -1;
    const lane = this.goalX + [0, 3.5, -3.5][p.slot] * side;
    // The canal banks are higher than a walking step. Allow jumps only on this route.
    const high = nav.arena.height(lane, -2 * side) > 2;
    const x = high ? this.goalX + (lane - this.goalX) * 1.35 : lane;
    const z = high && lane === this.goalX ? -4.5 * side : -2 * side;
    this.path = nav.path(p.pos.x, p.pos.z, x, z, 4000, 1.15)
      ?? nav.path(p.pos.x, p.pos.z, this.goalX, -2 * side, 4000, 1.15)
      ?? nav.path(p.pos.x, p.pos.z, this.goalX, 2 * side, 4000, 1.15)
      ?? [];
  }

  /** A good cell to head for: matching `want`, nearer is better, the far side a little better. */
  private find(world: World, radius: number, want: (owner: number) => boolean): [number, number] | null {
    const p = this.p;
    const a = world.arena;
    let best: [number, number] | null = null;
    let bs = -Infinity;
    const forward = p.team === 0 ? 1 : -1;
    for (let k = 0; k < 28; k++) {
      const ang = this.R() * Math.PI * 2;
      const r = 3 + this.R() * radius;
      const x = p.pos.x + Math.cos(ang) * r;
      const z = p.pos.z + Math.sin(ang) * r;
      if (!a.inside(x, z)) continue;
      // Ink-proof floor (grates) is no target: it can never be turned.
      const [ci, cj] = a.cellOf(x, z);
      if (!a.paintable[cj * a.w + ci]) continue;
      const o = world.paint.ownerAt(x, z);
      if (!want(o)) continue;
      let s = -r * 0.3 + (o !== 0 ? 3 : 0) + z * forward * 0.08 + this.R() * 2;
      if (this.skill === "ultimate" && this.mode === "paint") {
        // Push out of our half quickly on the opening and on respawn.
        if (p.pos.z * forward < -a.def.halfZ * 0.5) s += Math.min(10, (z - p.pos.z) * forward * 0.55);
        // Prefer a patch worth repainting over an isolated gap in our own ink.
        for (const [dx, dz] of PATCH_OFFSETS) {
          if (!a.inside(x + dx, z + dz)) continue;
          const owner = world.paint.ownerAt(x + dx, z + dz);
          if (owner !== p.team + 1) s += owner ? 2 : 1;
        }
        for (const q of world.players.values()) {
          if (q !== p && q.team === p.team && !q.dead && Math.hypot(q.pos.x - x, q.pos.z - z) < 6) s -= 4;
        }
      }
      if (s > bs) {
        bs = s;
        best = [x, z];
      }
    }
    return best;
  }

  private goTo(t: [number, number] | null, nav: NavGrid): void {
    if (!t) {
      this.path = [];
      return;
    }
    this.path = nav.path(this.p.pos.x, this.p.pos.z, t[0], t[1]) ?? [];
  }
}
