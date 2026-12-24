import type { Team } from "../config";
import type { PaintGrid } from "../world/paint";
import { canContest, insidePoint, POINT_RADIUS, ScoringPoint } from "./control";
import type { Player } from "./world";

export const PHASE = 30;
export const PREVIEW = 8;

export interface RelayState {
  x: number;
  next: number | null;
  left: number;
  /** Share of paintable cells, in tenths of a percent. A tie is decided on exact counts. */
  ink: [number, number];
  scoring: Team | null;
}

export function lane(offset: number, team: Team): string {
  if (offset === 0) return "中";
  return (offset > 0) === (team === 0) ? "左" : "右";
}

export function zoneX(halfWidth: number, index: number): number {
  // Across the midline so neither spawn has a distance advantage.
  return [0, -1, 1][index % 3] * Math.min(14, halfWidth - POINT_RADIUS);
}

/** Cache only viable cells. A tick reads one disc, never the entire arena or a GPU texture. */
function zoneCells(paint: PaintGrid, x: number): Uint32Array {
  const a = paint.arena;
  const [i0, j0] = a.cellOf(x - POINT_RADIUS, -POINT_RADIUS);
  const [i1, j1] = a.cellOf(x + POINT_RADIUS, POINT_RADIUS);
  const cells = [];
  for (let j = j0; j < j1; j++) {
    for (let i = i0; i < i1; i++) {
      const id = j * a.w + i;
      const [cx, cz] = a.cellCentre(i, j);
      if (a.paintable[id] && insidePoint(cx, cz, x)) cells.push(id);
    }
  }
  return Uint32Array.from(cells);
}

export class RelayPoint extends ScoringPoint {
  override readonly relay: RelayState = { x: 0, next: null, left: PHASE, ink: [0, 0], scoring: null };
  private readonly zones: Uint32Array[];

  constructor(private readonly paint: PaintGrid, authority: boolean) {
    super();
    this.zones = authority ? [0, 1, 2].map(i => zoneCells(paint, zoneX(paint.arena.def.halfX, i))) : [];
  }

  /** Time is supplied by the match clock at the START of a fixed step. The last tick
   * of a phase belongs to the outgoing zone. No second clock can drift on a slow host. */
  step(players: Iterable<Player>, dt: number, elapsed: number, duration: number): void {
    const r = this.relay;
    const phase = Math.floor((elapsed + 1e-8) / PHASE);
    const end = Math.min((phase + 1) * PHASE, duration);
    const width = this.paint.arena.def.halfX;
    r.x = zoneX(width, phase);
    r.left = Math.max(0, Math.ceil(end - elapsed - dt - 1e-8));
    r.next = r.left <= PREVIEW && end < duration ? zoneX(width, phase + 1) : null;

    let a = 0, b = 0;
    const cells = this.zones[phase % 3];
    const grid = this.paint.owner;
    for (let i = 0; i < cells.length; i++) {
      const color = grid[cells[i]];
      if (color === 1) a++;
      if (color === 2) b++;
    }
    r.ink[0] = Math.round(1000 * a / cells.length);
    r.ink[1] = Math.round(1000 * b / cells.length);
    this.owner = a === b ? null : a > b ? 0 : 1;

    let present = 0;
    for (const p of players) {
      if (!canContest(p, r.x)) continue;
      present |= 1 << p.team;
      p.pointSeconds += dt;
    }
    this.occupied = present !== 0;
    this.contested = present === 3;
    // A defender in the circle cannot stall forever by hiding behind cover.
    r.scoring = this.owner !== null && (present & (1 << this.owner)) ? this.owner : null;
    if (r.scoring !== null) this.award(r.scoring, dt);
  }
}
