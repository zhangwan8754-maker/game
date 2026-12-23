import type { Team } from "../config";
import type { Player } from "./world";

export type MatchMode = "turf" | "control";
export const POINT_RADIUS = 6;
export const CAPTURE_SECONDS = 2;

/** Only this data is sent to guests. The host alone advances the fractional scoring clock. */
export interface PointState {
  owner: Team | null;
  taking: Team | null;
  progress: number;
  contested: boolean;
  occupied: boolean;
  scores: [number, number];
}

export function insidePoint(x: number, z: number): boolean {
  return x * x + z * z <= POINT_RADIUS * POINT_RADIUS;
}

export function canContest(p: Player): boolean {
  return !p.dead && p.shieldT <= 0 && !p.submerged && insidePoint(p.pos.x, p.pos.z);
}

export class ControlPoint implements PointState {
  owner: Team | null = null;
  taking: Team | null = null;
  progress = 0;
  contested = false;
  occupied = false;
  scores: [number, number] = [0, 0];
  private readonly remainder = [0, 0];

  step(players: Iterable<Player>, dt: number): void {
    let a = false, b = false;
    for (const p of players) {
      if (!canContest(p)) continue;
      if (p.team === 0) a = true;
      else b = true;
      p.pointSeconds += dt;
    }
    this.occupied = a || b;
    this.contested = a && b;
    if (this.contested) return;

    // Empty: retain the flag, but lose unfinished capture progress and earn nothing.
    const team = a ? 0 : b ? 1 : null;
    if (team === null || team === this.owner) {
      this.taking = null;
      this.progress = 0;
      if (team === null) return;
    } else {
      if (this.taking !== team) this.progress = 0;
      this.taking = team;
      const remaining = (1 - this.progress) * CAPTURE_SECONDS;
      if (dt + 1e-9 < remaining) {
        this.progress += dt / CAPTURE_SECONDS;
        return;
      }
      this.owner = team;
      this.taking = null;
      this.progress = 0;
      dt = Math.max(0, dt - remaining);
    }

    // One clock per team, independent of team size. A brief contest never discards earned time.
    this.remainder[team] += dt;
    const points = Math.floor(this.remainder[team] + 1e-9);
    this.scores[team] += points;
    this.remainder[team] -= points;
  }

  snapshot(): PointState {
    const { owner, taking, contested, occupied, scores } = this;
    return { owner, taking, contested, occupied, scores: [...scores], progress: Math.floor(this.progress * 100 + 1e-9) / 100 };
  }
}
