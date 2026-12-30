import { WEAPONS, WEAPON_ORDER, type WeaponId } from "../config";
import { CHIPS, DEPTH, FAMILIES, GOALS, describe, sets, type Chip, type DiveRun, type Room } from "../game/dive";
import { MAPS } from "../world/map";
import { SKILL_NAME } from "../game/tour";
import "./dive.css";

const art = `<svg viewBox="0 0 330 265" class="abyss" aria-hidden="true">
  <defs>
    <linearGradient id="fin" x2="0.5" y2="1"><stop stop-color="#acfff6"/><stop offset="1" stop-color="#2aabb8"/></linearGradient>
    <pattern id="sonar" width="23" height="23" patternUnits="userSpaceOnUse"><path d="M0 23V0H23" fill="none" stroke="#52ffea" stroke-opacity=".17"/></pattern>
  </defs>
  <rect width="330" height="265" fill="url(#sonar)"/>
  <g fill="none" stroke="#4bd0cb" opacity=".65">
    <circle cx="168" cy="134" r="104" stroke-dasharray="2 6" stroke-width="4"/>
    <circle cx="168" cy="134" r="94"/><circle cx="168" cy="134" r="124" opacity=".4"/>
    <path d="M0 134h330M168 0v265"/>
  </g>
  <g transform="rotate(-9 168 134)" stroke="#071b2d" stroke-width="6" stroke-linejoin="round">
    <path fill="url(#fin)" d="M89 133Q81 57 165 57T248 133Q245 154 283 168Q245 192 217 160Q210 188 230 206Q188 203 182 169Q169 181 172 216Q132 206 142 167Q110 197 72 178Q97 155 89 133Z"/>
    <path fill="#13355b" d="M102 123Q98 95 124 96L168 104L210 96Q239 94 231 125Q227 149 195 139L168 130L139 139Q105 149 102 123Z"/>
    <path d="M118 109L152 117Q130 140 118 109M215 109L182 117Q204 140 215 109" fill="#ffde70" stroke="none"/>
    <path d="M129 75L119 33L150 49L168 19L185 49L218 33L205 75Z" fill="#ff9866"/>
    <path d="M159 58L168 45L177 58L168 68Z" fill="#ffe9a8" stroke-width="3"/>
  </g>
  <g fill="#87ebe0"><circle cx="56" cy="69" r="8"/><circle cx="36" cy="52" r="4"/><circle cx="264" cy="220" r="6"/><circle cx="283" cy="207" r="3"/></g>
</svg>`;

export function diveEntry(weapon: WeaponId, seed: number, saved: DiveRun | undefined, best: number): string {
  return `<div class="dive dive-entry">
    <div class="dive-intro">
      <div class="dive-kicker">INK RUSH　 /　单人肉鸽</div>
      <h1>墨渊远征</h1>
      <p>五层深潜，三次生命。选芯片、闯险路，击败渊主。<br>超时或生命耗尽，本次强化清零。</p>
      <div class="dive-options">
        <label>初始武器<select id="dive-weapon">${WEAPON_ORDER.map(id => `<option value="${id}" ${id === weapon ? "selected" : ""}>${WEAPONS[id].name}</option>`).join("")}</select></label>
        <label>六位种子<input id="dive-seed" inputmode="numeric" maxlength="6" value="${seed}"></label>
        <button id="shuffle" aria-label="随机种子">换一组</button>
      </div>
      <div id="dive-note">${saved ? `已有第 ${saved.floor} 层存档 · ${WEAPONS[saved.weapon].name}。新开将覆盖存档。` : "层间自动暂存，战斗中退出会结束远征。"}</div>
      <div class="dive-actions">
        ${saved ? '<button class="dive-go" id="continue-dive">继续远征</button>' : ""}
        <button id="begin-dive" class="${saved ? "" : "dive-go"}">${saved ? "新开一局" : "开始远征　↘"}</button>
        <button id="dive-back">返回</button>
      </div>
    </div>
    <div class="dive-art">${art}<b>最高分　${best}</b></div>
  </div>`;
}

export function collection(run: DiveRun, details = false): string {
  const active = sets(run.chips);
  const items = run.chips.map(id => {
    const [name, kind, effect] = CHIPS[id];
    return `<span class="${kind}">${name}${details ? `<small>${effect}</small>` : ""}</span>`;
  });
  return `<div class="rack${details ? " effects" : ""}">${items.join("") || "同系两枚芯片可激活套装效果。"}</div>
  ${[...active].map(f => `<div class="pair">✓ ${FAMILIES[f].name}套装 · ${FAMILIES[f].pair}</div>`).join("")}`;
}

function chipCard(id: Chip, run: DiveRun): string {
  const [name, key, text] = CHIPS[id];
  const type = FAMILIES[key];
  const n = run.chips.filter(it => CHIPS[it][1] === key).length;
  return `<button class="choice ${key}" data-chip="${id}">
    <span class="chip-symbol">${type.mark}</span>
    <small>${type.name}　${n === 1 ? "立即成套" : n ? "套装已激活" : "1 / 2"}</small>
    <b>${name}</b><span>${text}</span>
    <em>${n === 1 ? "激活" : "两件"} · ${type.pair}</em>
  </button>`;
}

function door(room: Room, i: number): string {
  const boss = room.goal === "boss";
  const prize = boss ? "半血后落雷加快，首领不会回血" : room.bonus
    ? `落雷 · ${FAMILIES[CHIPS[room.bonus][1]].name}「${CHIPS[room.bonus][0]}」+80 分`
    : "通过后恢复 1 次生命，上限 3 次";
  return `<button class="choice door ${boss ? "boss" : room.bonus ? "assault" : "jet"}" data-door="${i}">
    <small>${boss ? "最后一层" : room.bonus ? "险路" : "补给线"}　/　${room.seconds} 秒　·　${SKILL_NAME[room.skill]}</small>
    <b>${GOALS[room.goal]} · ${MAPS[room.map].name}</b>
    <span>${describe(room)}</span>
    <span>敌方　${room.enemies.map(weapon => WEAPONS[weapon].name).join(" + ")}</span>
    <em>${prize}${room.bonus ? `<br>${CHIPS[room.bonus][2]}` : ""}</em>
    ${boss ? art : ""}
  </button>`;
}

export function divePanel(run: DiveRun, stored: boolean, best: number): string {
  const draft = run.step === "draft";
  const end = run.step === "end";
  const won = run.result === "clear";
  const title = end ? won ? "远征成功" : run.result === "lost" ? "生命耗尽" : "时间耗尽"
    : draft ? "装配一枚芯片" : run.floor === DEPTH ? "渊主现身" : "选择下潜路线";
  const status = end ? `${won ? DEPTH : run.floor - 1} 层通过　·　击倒 ${run.kills} 次　·　最高分 ${best}` : run.message;
  const body = end ? `<div class="dive-finish"><strong>${run.score}<small> 分</small></strong>${art}</div>`
    : draft ? run.offers().map(id => chipCard(id, run)).join("") : run.routes().map(door).join("");
  return `<div class="dive">
    <div class="dive-head"><span>墨渊远征　/　第 ${run.floor} 层</span>
      <div class="dive-track">${Array.from({ length: DEPTH }, (_, i) => `<i class="${i < run.floor ? "lit" : ""}"></i>`).join("")}</div>
      <span>${WEAPONS[run.weapon].name}　·　${run.score} 分　<b>♥ ${run.lives}</b></span>
    </div>
    <div class="dive-title"><h2>${title}</h2><span>${status}</span></div>
    <div class="dive-grid">${body}</div>
    ${collection(run)}
    <div class="dive-actions">
      <small>种子 ${run.seed}　${stored ? end ? "本局强化已清空" : "层间已暂存" : "仅当前页面有效"}</small>
      ${end ? '<button id="replay-dive">原种子再战</button><button class="dive-go" id="new-dive">新远征</button>' : ""}
      <button id="dive-back">${end ? "主菜单" : "暂存返回"}</button>
    </div>
  </div>`;
}
