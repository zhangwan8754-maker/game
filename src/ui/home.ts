import { WEAPONS, WEAPON_ORDER, type WeaponId } from "../config";
import { TOUR, SKILL_NAME, marginLabel, type Records } from "../game/tour";
import { zoneX } from "../game/relay";
import { MAPS, type MapDef } from "../world/map";
import { escapeHtml } from "./hud";

/** Project the same geometry used by the match, with the player's base at the bottom. */
function preview(map: MapDef): string {
  const { halfX, halfZ } = map;
  const X = (x: number) => Math.round(-x * 98 / halfX);
  const Z = (z: number) => Math.round(-z * 145 / halfZ);
  const blocks = [...map.solids].sort((a, b) => a.h - b.h).map(s => {
    const w = X(s.x0) - X(s.x1), h = Z(s.z0) - Z(s.z1);
    const fill = s.kind === "base" ? s.z0 < 0 ? "#ff7937" : "#9d83ff" : s.noPaint ? "#272451" : s.ramp ? "#aca8d4" : "#fff9df";
    return `<g transform="translate(${X(s.x1)} ${Z(s.z1)})"><rect y="4" width="${w}" height="${h}" fill="#605983"/><rect width="${w}" height="${h}" fill="${fill}" stroke="#262143" stroke-width="1.2"/></g>`;
  }).join("");
  const marks = [0, 1, 2].map(i => {
    const x = X(zoneX(halfX, i));
    return `<g transform="translate(${x} 0)"><circle r="21" fill="#14132e" stroke="${i ? "#faf6df" : "#d6ff43"}" stroke-width="3"/><text y="7" text-anchor="middle" font-size="21" font-weight="900" fill="${i ? "white" : "#d6ff43"}">${i + 1}</text></g>`;
  }).join("");
  return `<svg class="arena-print" viewBox="-160 -180 320 360" aria-hidden="true">
    <g transform="rotate(15) skewX(-5)">
      <rect x="-100" y="-136" width="200" height="292" rx="7" fill="#191638" stroke="#16132b" stroke-width="8"/>
      <rect x="-100" y="-146" width="200" height="292" rx="7" fill="#beb9ea" stroke="#faf5dc" stroke-width="4"/>
      <path d="M-96 46 Q-48 65 0 93 T98 83 V144 H-98Z" fill="#ff9a4c"/>
      <path d="M98 -60 Q-50 -27 -98 -89 V-144 H98Z" fill="#8a71ee"/>
      ${blocks}
      <path d="M-76 0H76" stroke="#191638" stroke-width="5" stroke-dasharray="6 3"/>
      ${marks}
    </g>
  </svg>`;
}

export function home(index: number, name: string, weapon: WeaponId, records: Records): string {
  const stop = TOUR[index], map = MAPS[stop.map];
  const wins = records.reduce((n, r) => n + Object.values(r).filter(v => v > 0).length, 0);
  const stations = TOUR.map((s, i) => {
    const done = (records[i][weapon] ?? 0) > 0;
    return `<button data-stop="${i}" aria-label="${MAPS[s.map].name}" aria-pressed="${i === index}" class="${done ? "won" : ""}">0${i + 1}${done ? " ✓" : ""}</button>`;
  }).join("");
  return `<main class="deck">
    <header><strong>INK<span>RUSH</span></strong><button id="dive">墨渊远征 <i>肉鸽</i></button><span class="tour-total">巡回胜章　${wins} / ${TOUR.length * WEAPON_ORDER.length}</span>
    <button id="help">玩法</button><button id="settings">设置</button></header>
    <div class="deck-body">
      <section class="poster">
        ${preview(map)}
        <div class="poster-text">
          <div class="tour-tag">轮转战线　/　单人巡回</div>
          <h1>${map.name}</h1>
          <b>2v2　·　90 秒　·　${SKILL_NAME[stop.skill]}</b>
          <p>圈内己方墨更多，留人得分。<br>每 30 秒换区，提前 8 秒预告。</p>
          <div class="stops">${stations}</div>
          <button id="run">开始挑战 <span>↗</span></button>
        </div>
      </section>
      <aside>
        <button id="loadout"><small><span class="callsign">${escapeHtml(name)}　/　</span>更换武器</small><b>${WEAPONS[weapon].name}</b><small>本站最佳分差　${marginLabel(records[index][weapon])}</small></button>
        <button id="vbots"><b>自定义对战</b><small>单机 · 自选阵容和玩法</small></button>
        <button id="online"><b>和朋友联机</b><small>房间对战 · 最多 6 人</small></button>
      </aside>
    </div>
  </main>`;
}
