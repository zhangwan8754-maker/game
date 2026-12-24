import { WEAPONS, type Team } from "../config";
import type { MatchMode } from "../game/control";
import type { World } from "../game/world";
import { lane, PHASE, zoneX } from "../game/relay";
import { escapeHtml } from "./hud";

export const MODE_NAME: Record<MatchMode, string> = { turf: "涂地对战", control: "据点争夺", relay: "轮转战线" };

function breakdown(w: World, team: Team): string {
  const rival = team === 0 ? 1 : 0;
  const segments = w.splits.map((scores, i) => {
    const last = w.splits[i - 1] ?? [0, 0];
    const delta = (t: Team) => w.point ? scores[t] - last[t] : scores[t];
    const value = (t: Team) => w.point ? delta(t) : (scores[t] * 100).toFixed(1) + "%";
    const label = w.point?.relay ? lane(zoneX(w.arena.def.halfX, i), team) + "区" : (i + 1) * PHASE + "s";
    const edge = delta(team) - delta(rival);
    return `<div class="${edge > 0 ? "ahead" : edge < 0 ? "behind" : ""}"><small>${label}</small>${value(team)} ∶ ${value(rival)}</div>`;
  }).join("");
  return `<div class="splits"><strong>${w.point ? "每段得分" : "当时面积"}<small>我方 ∶ 对方</small></strong>${segments}</div>`;
}

export function report(w: World, myId: number, offline: boolean, personal: string, next: boolean): string {
  const mode = w.point?.relay ? "relay" : w.point ? "control" : "turf";
  const { scores: [a, b], winner } = w.result();
  const team = w.players.get(myId)!.team;
  const format = (v: number) => w.point ? v + " 分" : (v * 100).toFixed(1) + "%";
  const verdict = winner === null ? "平局！" : winner === team ? "胜利！" : "失败…";
  const rows = [...w.players.values()]
    .sort((x, y) => x.team - y.team || (w.point ? y.pointTenths - x.pointTenths : Math.round(y.turf) - Math.round(x.turf)))
    .map(p => `<tr class="t${p.team} ${p.id === myId ? "me" : ""}"><td>${escapeHtml(p.name)}${p.bot ? " · AI" : ""}</td><td>${WEAPONS[p.weapon].name}</td><td>${Math.round(p.turf)}</td>${w.point ? `<td>${(p.pointTenths / 10).toFixed(1)}</td>` : ""}<td>${p.kills}</td><td>${p.deaths}</td></tr>`)
    .join("");
  return `<div class="card wide recap">
    <div class="verdict">${verdict}</div>
    <div class="result-mode">${MODE_NAME[mode]} · ${w.arena.def.name} · 我方 ${team === 0 ? "A" : "B"} 队　${personal}</div>
    <div class="result-bar"><div class="a" id="ra">${format(a)}</div><div class="b" id="rb">${format(b)}</div></div>
    ${breakdown(w, team)}
    <table class="stats"><tr><th>玩家</th><th>武器</th><th>累计涂地</th>${w.point ? "<th>在点秒数</th>" : ""}<th>击倒</th><th>被击倒</th></tr>${rows}</table>
    <div class="row actions">
      <button class="go" id="again">${offline ? "再来一局" : "回到房间"}</button>
      ${next ? '<button id="next">下一站</button>' : ""}
      ${offline ? `<button id="change">${personal ? "换武器" : "调整配置"}</button>` : ""}
      <button class="alt" id="menu">主菜单</button>
    </div></div>`;
}
