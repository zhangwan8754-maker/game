import type { Team } from "../config";
import type { RelayState } from "./relay";
import type { Player } from "./world";

export type MatchMode = "turf" | "control" | "relay";
export const POINT_RADIUS = 6;
export const CAPTURE_SECONDS = 2;

/** Only this data is sent to guests. The host alone advances the fractional scoring clock. */
export interface PointState {
  relay?: RelayState;
  owner: Team | null;
  taking: Team | null;
  progress: number;
  contested: boolean;
  occupied: boolean;
  scores: [number, number];
}

export function insidePoint(x: number, z: number, center = 0): boolean {
  return (x - center) ** 2 + z * z <= POINT_RADIUS * POINT_RADIUS;
}

export function canContest(p: Player, center = 0): boolean {
  return !p.dead && p.shieldT <= 0 && !p.submerged && insidePoint(p.pos.x, p.pos.z, center);
}

export abstract class ScoringPoint implements PointState {
  readonly relay?: RelayState;
  owner: Team | null = null;
  taking: Team | null = null;
  progress = 0;
  contested = false;
  occupied = false;
  scores: [number, number] = [0, 0];
  private readonly remainder = [0, 0];

  abstract step(players: Iterable<Player>, dt: number, elapsed: number, duration: number): void;

  protected award(team: Team, dt: number): void {
    // One clock per team, independent of team size. A brief contest never discards earned time.
    this.remainder[team] += dt;
    const points = Math.floor(this.remainder[team] + 1e-9);
    this.scores[team] += points;
    this.remainder[team] -= points;
  }

  snapshot(): PointState {
    const { owner, taking, contested, occupied, scores } = this;
    const relay = this.relay ? { ...this.relay, ink: [...this.relay.ink] as [number, number] } : undefined;
    return { owner, taking, contested, occupied, relay, scores: [...scores], progress: Math.floor(this.progress * 100 + 1e-9) / 100 };
  }
}

export class ControlPoint extends ScoringPoint {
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

    this.award(team, dt);
  }
}
