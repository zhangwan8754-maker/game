import { BOT_SKILL, type BotSkill, type Team, WEAPONS } from "../config";
import { CAPTURE_SECONDS } from "../game/control";
import { botCounts, canFit, humanCount, type MatchSetup, type RosterEntry } from "../game/roster";
import { SKILL_NAME } from "../game/tour";
import { MAPS } from "../world/map";
import { escapeHtml } from "./hud";
import { MODE_NAME } from "./report";

export function lineup(setup: MatchSetup, roster: RosterEntry[], myId: number, editable: boolean): string {
  const counts = botCounts(roster, setup);
  const team = (t: Team) => {
    const players = roster.filter((e) => e.team === t);
    const label = t === 0 ? "A 队" : "B 队";
    const slots = Array.from({ length: setup.teamSize }, (_, i) => {
      const r = players[i];
      if (r) return `<div class="slot human ${r.id === myId ? "me" : ""}"><span>${escapeHtml(r.name)}</span><span>${WEAPONS[r.weapon].name}</span></div>`;
      const filled = i < players.length + counts[t];
      const content = filled ? "机器人" : "空位";
      if (!editable) return `<div class="slot ${filled ? "bot" : "vacant"}">${content}</div>`;
      const action = filled ? "移除" : "添加";
      return `<button class="slot ${filled ? "bot" : "vacant"}" data-team="${t}" data-delta="${filled ? -1 : 1}" aria-label="${label}${action}机器人"><span>${content}</span><span>${filled ? "− 移除" : "＋ 添加人机"}</span></button>`;
    });
    return `<div class="team t${t}"><h3>${label} <small>${players.length + counts[t]} / ${setup.teamSize}</small></h3>${slots.join("")}</div>`;
  };
  const canShrink = canFit(roster, 2);
  const mode = (size: 2 | 3) =>
    `<button data-v="${size}" class="${setup.teamSize === size ? "sel" : "alt"}" ${!editable || (size === 2 && !canShrink) ? "disabled" : ""}>${size}v${size}</button>`;
  const descriptions = {
    turf: "终场时涂地面积更大的队伍获胜。",
    control: `独占中央圈 ${CAPTURE_SECONDS} 秒后，每秒得 1 分。双方在圈内或无人守点时暂停得分。潜伏和无敌不计入。`,
    relay: "每 30 秒换区。圈内己方墨更多且有人留守，每秒得 1 分。双方在圈内也能得分，潜伏和无敌不计入。",
  };
  return `<div class="lineup">
    <div class="row rules" data-group="mode">
      ${(["turf", "control", "relay"] as const).map(k => `<button class="${setup.mode === k ? "sel" : "alt"}" data-v="${k}" ${editable ? "" : "disabled"}>${MODE_NAME[k]}</button>`).join("")}
    </div>
    <p class="small">${descriptions[setup.mode]}</p>
    <div class="row">
      <div class="row" data-group="teamSize">${mode(2)}${mode(3)}</div>
      ${editable ? `<div class="row fill-controls"><button id="fill" class="${setup.bots ? "alt" : "sel"}">自动补满</button><button id="clear" class="${setup.bots && !counts[0] && !counts[1] ? "sel" : "alt"}">清空人机</button></div>`
        : `<span class="small">房主设置 · ${setup.bots ? "手动安排" : "自动补满"}</span>`}
    </div>
    <div class="teams">${team(0)}${team(1)}</div>
    <div class="small">${!canShrink ? "已有满员队伍，无法切回 2v2。" : editable ? "点席位增减人机，真人优先入队。空位可以留空。" : "房主可以调整模式和人机数量。"}</div>
  </div>`;
}

export function startLabel(setup: MatchSetup, roster: RosterEntry[]): string {
  const counts = botCounts(roster, setup);
  const a = humanCount(roster, 0) + counts[0], b = humanCount(roster, 1) + counts[1];
  return a && b ? `开始 · ${a}v${b}` : "自由练习";
}

export function setupControls(setup: MatchSetup, editable: boolean): string {
  const opt = (id: string, items: [string, string][], cur: string) =>
    `<div class="row" data-group="${id}">${items.map(([v, l]) => `<button class="${v === cur ? "sel" : "alt"}" data-v="${v}" ${editable ? "" : "disabled"}>${l}</button>`).join("")}</div>`;
  return `
    <h2>地图</h2>${opt("map", MAPS.map((m, i) => [String(i), m.name]), String(setup.map))}
    <p class="small">${MAPS[setup.map].blurb}</p>
    <h2>机器人强度</h2>${opt("skill", (Object.keys(BOT_SKILL) as BotSkill[]).map((k) => [k, SKILL_NAME[k]]), setup.skill)}
    ${setup.skill === "ultimate" ? '<p class="small">终极机器人会预判变向、闪避来弹。纯人机队依次配备蓄力狙、速射枪和加特林。</p>' : ""}
    <h2>时长</h2>${opt("seconds", [["90", "90 秒"], ["180", "3 分钟"], ["300", "5 分钟"]], String(setup.seconds))}`;
}
export function bindSetup(screen: HTMLElement, setup: MatchSetup, roster: RosterEntry[], after: () => void): void {
  const on = (selector: string, handler: () => void) => { screen.querySelector<HTMLElement>(selector)!.onclick = handler; };
  on("#fill", () => {
    setup.bots = null;
    after();
  });
  on("#clear", () => {
    setup.bots = [0, 0];
    after();
  });
  screen.querySelectorAll<HTMLButtonElement>("[data-delta]").forEach((button) => {
    button.onclick = () => {
      const t = Number(button.dataset.team) as Team;
      setup.bots = botCounts(roster, setup);
      setup.bots[t] += Number(button.dataset.delta);
      after();
    };
  });
  screen.querySelectorAll<HTMLElement>("[data-group]").forEach((g) => {
    g.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.onclick = () => {
        const k = g.dataset.group!;
        const v = b.dataset.v!;
        if (k === "mode") setup.mode = v === "relay" || v === "control" ? v : "turf";
        else if (k === "teamSize") {
          if (!canFit(roster, +v)) return;
          setup.teamSize = v === "3" ? 3 : 2;
          if (setup.bots) setup.bots = botCounts(roster, setup);
        } else if (k === "map") setup.map = +v;
        else if (k === "skill") setup.skill = v as BotSkill;
        else setup.seconds = +v;
        after();
      };
    });
  });
}
