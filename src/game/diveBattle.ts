import { HP, INK } from "../config";
import { sets, type Chip, type Family, type DiveRun, type Room, type Outcome } from "./dive";
import type { Player, World } from "./world";

export interface Strike {
  x: number;
  z: number;
  radius: number;
  left: number;
  duration: number;
}

/** Exists only on a solo expedition World. Never mutates shared weapon definitions or peer state. */
export class DiveBattle {
  readonly pairs: Set<Family>;
  readonly chips: Set<Chip>;
  lives: number;
  strike?: Strike;
  outcome?: Outcome;
  phaseTwo = false;
  private untilStrike = 5;
  private dashAge = Infinity;
  private wasDashing = false;
  private deaths = 0;
  private kills = 0;
  private turf = 0;

  constructor(readonly run: DiveRun, readonly room: Room, w: World) {
    this.lives = run.lives;
    this.chips = new Set(run.chips);
    this.pairs = sets(run.chips);
    const p = w.players.get(0)!;
    if (this.chips.has("charge")) p.special = p.w.special;
    if (room.goal === "boss") w.players.get(100)!.hp = room.target;
  }

  get boss(): boolean { return this.room.goal === "boss"; }

  progress(w: World): number {
    const p = w.players.get(0)!;
    switch (this.room.goal) {
      case "paint": return Math.floor(p.turf);
      case "hunt": return p.kills;
      case "hold": return w.point!.scores[0];
      case "boss": return this.room.target - Math.ceil(w.players.get(100)!.hp);
    }
  }

  damage(w: World, q: Player, raw: number, by: number): number {
    if (q.id === 0) {
      if (this.pairs.has("jet") && (q.dashing || this.dashAge < 0.45)) return 0;
      const anchored = this.chips.has("anchor") && q.onGround && w.paint.ownerAt(q.pos.x, q.pos.z) === 1;
      return raw * (anchored ? 0.65 : 1);
    }
    if (by !== 0) return raw;
    const p = w.players.get(0)!;
    let scale = this.chips.has("force") ? 1.25 : 1;
    if (this.chips.has("resolve") && p.hp <= 50) scale += 0.65;
    if (this.chips.has("execute") && q.hp <= (this.boss ? this.room.target : HP.max) / 2) scale += 0.45;
    if (this.chips.has("surge") && (p.dashing || this.dashAge < 1.2)) scale += 0.7;
    return raw * scale;
  }

  /** A strike locks its target at the start of the warning. The ground tells the truth. */
  private storm(w: World, p: Player, dt: number): void {
    if (!this.boss && !this.room.bonus) return;
    if (!this.strike) {
      this.untilStrike -= dt;
      if (this.untilStrike > 0 || p.dead || p.shieldT > 0) return;
      const duration = this.phaseTwo ? 1.1 : 1.6;
      this.strike = { x: p.pos.x, z: p.pos.z, radius: this.phaseTwo ? 3.6 : 3, left: duration, duration };
      return;
    }
    const s = this.strike;
    s.left -= dt;
    if (s.left > 0) return;
    this.strike = undefined;
    this.untilStrike = this.phaseTwo ? 2.4 : this.boss ? 4.1 : 6;
    w.emit({ k: "boom", x: s.x, y: w.arena.height(s.x, s.z), z: s.z, r: s.radius, t: 1 });
    // Environmental paint grants no free special charge to the boss.
    w.emit({ k: "splat", x: s.x, z: s.z, r: s.radius, t: 1, s: w.nextSeed(), by: -1 });
    if (Math.hypot(p.pos.x - s.x, p.pos.z - s.z) <= s.radius) w.hurt(p, this.phaseTwo ? 65 : 45, 100);
  }

  step(w: World, dt: number): void {
    if (this.outcome) return;
    const p = w.players.get(0)!;
    const enemy = w.players.get(100)!;
    if (this.boss && !enemy.dead && !this.phaseTwo && enemy.hp <= this.room.target / 2) {
      this.phaseTwo = true;
      this.untilStrike = Math.min(0.5, this.untilStrike);
    }
    if (p.dashing && !this.wasDashing) {
      this.dashAge = 0;
      if (this.chips.has("boost")) p.dashCD = 1;
    } else this.dashAge += dt;
    this.wasDashing = p.dashing;
    if (!p.dead && p.dashing && this.chips.has("wake")) {
      w.emit({ k: "splat", x: p.pos.x, z: p.pos.z, r: 1.4, t: 0, s: w.nextSeed(), by: p.id });
    }
    const gained = p.turf - this.turf;
    const batches = Math.floor(p.turf / 25) - Math.floor(this.turf / 25);
    const kills = p.kills - this.kills;
    if (!p.dead) {
      const heal = (this.chips.has("leech") ? kills * 40 : 0) + (this.pairs.has("tide") ? batches * 15 : 0)
        + (this.chips.has("dive") && p.submerged ? dt * 30 : 0);
      p.hp = Math.min(HP.max, p.hp + heal);
      if (this.chips.has("flux") && p.specialT < 0) p.special = Math.min(p.w.special, p.special + gained * 0.6);
      if (this.chips.has("drain")) p.ink = Math.min(INK.max, p.ink + batches * 18);
      if (this.pairs.has("assault") && kills) {
        p.dashCD = 0;
        p.ink = Math.min(INK.max, p.ink + kills * 35);
      }
    }
    this.kills = p.kills;
    this.turf = p.turf;
    const clear = this.progress(w) >= this.room.target;
    if (!clear) this.storm(w, p, dt);
    if (p.deaths > this.deaths) {
      this.lives = Math.max(0, this.lives - (p.deaths - this.deaths));
      this.deaths = p.deaths;
    }
    // Defeat wins a simultaneous last-life trade. A live clear wins the final tick.
    if (this.lives === 0) this.outcome = "lost";
    else if (clear) this.outcome = "clear";
    else if (w.clock <= dt + 1e-8) this.outcome = "timeout";
  }
}
