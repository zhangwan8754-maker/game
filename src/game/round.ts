import { NET } from "../config";
import type { BotBrain, NavGrid } from "./bot";
import type { World } from "./world";

/** Authority only. Return true exactly once, after damage, respawns and the last score.
 * The caller transmits that tick before leaving play. No DOM or wall-clock timers here. */
export function advanceRound(w: World, dt: number, brains: ReadonlyMap<number, BotBrain>, nav: NavGrid): boolean {
  if (!w.authority || (w.state !== "countdown" && w.state !== "play")) return false;
  if (w.state === "countdown") {
    w.clock -= dt;
    if (w.clock <= 1e-8) {
      w.state = "play";
      w.clock = w.seconds;
    }
    return false;
  }
  for (const brain of brains.values()) brain.update(dt, w, nav);
  for (const p of w.players.values()) {
    if (p.remote) {
      p.lerpT += dt * NET.inputHz;
      continue;
    }
    w.move(p, dt);
    w.weapons(p, dt, e => w.emit(e));
  }
  w.step(dt);
  w.dive?.step(w, dt);
  w.clock -= dt;
  if (!w.dive?.outcome && w.clock > 1e-8) return false;
  if (w.clock <= 1e-8) w.clock = 0;
  w.state = "results";
  return true;
}
