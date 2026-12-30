/** The match HUD (DOM over the canvas). */
import type { Team } from "../config";
import { canContest, insidePoint, POINT_RADIUS, type PointState } from "../game/control";
import { lane } from "../game/relay";
import { dashStatus } from "../game/dash";
import type { Player, World } from "../game/world";

const hex = (c: number) => "#" + c.toString(16).padStart(6, "0");

export class Hud {
  readonly root: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly heads: HTMLElement[] = [];
  private readonly headsL: HTMLElement;
  private readonly headsR: HTMLElement;
  private readonly inkFill: HTMLElement;
  private readonly inkBox: HTMLElement;
  private readonly spec: HTMLElement;
  private readonly specTxt: HTMLElement;
  private readonly diveHud: HTMLElement;
  private readonly vitals: HTMLElement;
  private readonly radio: HTMLElement;
  private readonly turf: HTMLElement;
  private readonly feed: HTMLElement;
  private readonly center: HTMLElement;
  private readonly shield: HTMLElement;
  private readonly cross: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly net: HTMLElement;
  private readonly point: HTMLElement;
  private readonly pointText: HTMLElement;
  private readonly scoreA: HTMLElement;
  private readonly scoreB: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly barA: HTMLElement;
  private readonly barB: HTMLElement;
  private readonly map: HTMLCanvasElement;
  private readonly mapCtx: CanvasRenderingContext2D;
  private mapT = 0;
  private hitT = 0;
  private colors: [number, number] = [0, 0];

  constructor(
    parent: HTMLElement,
    private readonly touch = false,
  ) {
    this.root = document.createElement("div");
    this.root.id = "hud";
    this.root.innerHTML = `
      <div class="top"><div class="heads l"></div><div class="clock">3:00</div><div class="heads r"></div></div>
      <div class="point" hidden>
        <span class="score a">A 0</span><b></b><span class="score b">0 B</span><i></i>
      </div>
      <div class="bar"><div class="a"></div><div class="b"></div></div>
      <div class="radio" hidden></div>
      <div class="dive-hud" hidden></div>
      <div class="vitals"></div>
      <div class="cross"><i></i><i></i><i></i><i></i><b></b></div>
      <div class="ink"><div class="fill"></div><span>墨水</span></div>
      <div class="spec"><div class="ring"></div><span>0%</span><em>Q</em></div>
      <div class="turf">0<small>p</small></div>
      <div class="feed"></div>
      <div class="center"></div>
      <div class="shield" hidden></div>
      <div class="banner"></div>
      <canvas class="map" width="120" height="200"></canvas>
      <div class="net"></div>
      ${touch ? "" : `<div class="keys">WASD 移动 · 鼠标 瞄准 · 左键 开火 · 右键 / E 炸弹 · Shift 潜游 · 空格 跳 · Q 大招</div>`}`;
    parent.appendChild(this.root);
    const $ = (s: string) => this.root.querySelector(s) as HTMLElement;
    this.clock = $(".clock");
    this.headsL = $(".heads.l");
    this.headsR = $(".heads.r");
    this.inkFill = $(".ink .fill");
    this.inkBox = $(".ink");
    this.spec = $(".spec");
    this.specTxt = $(".spec span");
    this.radio = $(".radio");
    this.diveHud = $(".dive-hud");
    this.vitals = $(".vitals");
    this.turf = $(".turf");
    this.feed = $(".feed");
    this.center = $(".center");
    this.shield = $(".shield");
    this.cross = $(".cross");
    this.banner = $(".banner");
    this.net = $(".net");
    this.point = $(".point");
    this.pointText = $(".point b");
    this.scoreA = $(".point .a");
    this.scoreB = $(".point .b");
    this.bar = $(".bar");
    this.barA = $(".bar .a");
    this.barB = $(".bar .b");
    this.map = this.root.querySelector(".map") as HTMLCanvasElement;
    this.mapCtx = this.map.getContext("2d")!;
  }

  reset(): void {
    this.hitT = 0;
    this.feed.replaceChildren();
    this.hideBanner();
  }

  show(on: boolean): void {
    this.root.classList.toggle("off", !on);
  }

  setColors(c: [number, number]): void {
    this.colors = c;
    this.root.style.setProperty("--a", hex(c[0]));
    this.root.style.setProperty("--b", hex(c[1]));
  }

  /** Team 0 on the left for everyone; our team's heads get a ring. */
  roster(world: World): void {
    this.root.classList.toggle("expedition", !!world.dive);
    this.diveHud.hidden = !world.dive;
    this.point.hidden = !world.point;
    this.radio.hidden = !world.point?.relay;
    this.root.classList.toggle("relay", !!world.point?.relay);
    this.root.classList.toggle("control", !!world.point);
    this.mapT = 0;
    this.headsL.innerHTML = "";
    this.headsR.innerHTML = "";
    this.heads.length = 0;
    const ps = [...world.players.values()].sort((a, b) => a.team - b.team || a.slot - b.slot);
    for (const p of ps) {
      const h = document.createElement("div");
      h.className = "head t" + p.team + (p.id === world.localId ? " me" : "");
      h.dataset.id = String(p.id);
      h.innerHTML = `<i class="w-${p.weapon}"></i>`;
      h.title = p.name;
      (p.team === 0 ? this.headsL : this.headsR).appendChild(h);
      this.heads.push(h);
    }
  }

  feedLine(html: string): void {
    const d = document.createElement("div");
    d.innerHTML = html;
    this.feed.prepend(d);
    setTimeout(() => d.classList.add("gone"), 4200);
    setTimeout(() => d.remove(), 4800);
    while (this.feed.children.length > 5) this.feed.lastElementChild?.remove();
  }

  name(p: Player | undefined): string {
    if (!p) return "?";
    return `<b style="color:${hex(this.colors[p.team])}">${escapeHtml(p.name)}</b>`;
  }

  hitMarker(): void {
    this.hitT = 0.18;
  }

  bannerText(t: string, cls = ""): void {
    this.banner.textContent = t;
    this.banner.className = "banner show " + cls;
    void this.banner.offsetWidth;
  }

  hideBanner(): void {
    this.banner.className = "banner";
  }

  netLine(t: string): void {
    if (this.net.textContent !== t) this.net.textContent = t;
  }

  update(dt: number, world: World, me: Player | undefined, showBar: boolean): void {
    const s = Math.max(0, Math.ceil(world.clock));
    this.clock.textContent = world.state === "countdown" ? "准备" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    this.clock.classList.toggle("hurry", world.state === "play" && s <= 30);
    for (const h of this.heads) {
      const p = world.players.get(+h.dataset.id!);
      h.classList.toggle("dead", !!p?.dead);
      h.classList.toggle("sp", !!p && p.special >= p.w.special);
    }
    this.bar.classList.toggle("off", !showBar || !!world.point);
    if (world.point) this.updatePoint(world.point, me);
    else if (showBar) {
      const [a, b] = world.paint.coverage();
      this.barA.style.width = `${a * 100}%`;
      this.barB.style.width = `${b * 100}%`;
    }
    this.hitT -= dt;
    this.cross.classList.toggle("hit", this.hitT > 0);
    if (me) {
      if (world.dive) this.updateDive(world, me);
      const hp = Math.ceil(me.hp);
      const status = this.touch ? "" : "   /   F 冲刺 " + (dashStatus(me, world.paint) || "就绪");
      const label = "HP " + hp + "   /   墨 " + Math.floor(me.ink) + status;
      this.vitals.hidden = me.dead;
      this.vitals.classList.toggle("danger", hp <= 40);
      if (this.vitals.textContent !== label) this.vitals.textContent = label;
      this.inkFill.style.height = `${me.ink}%`;
      this.inkBox.classList.toggle("low", me.ink < 20);
      const k = Math.min(1, me.special / me.w.special);
      this.spec.style.setProperty("--k", String(k));
      this.spec.classList.toggle("full", k >= 1);
      this.specTxt.textContent = k >= 1 ? "就绪" : `${Math.floor(k * 100)}%`;
      const turf = world.point ? `在点 ${Math.floor(me.pointTenths / 10)}s` : `${Math.floor(me.turf)} 点`;
      if (this.turf.textContent !== turf) this.turf.textContent = turf;
      this.cross.classList.toggle("charge", me.charge > 0);
      this.cross.style.setProperty("--c", String(me.charge));
      this.shield.hidden = me.dead || me.shieldT <= 0;
      if (!this.shield.hidden) this.shield.textContent = `复活无敌  ${(Math.ceil(me.shieldT * 10) / 10).toFixed(1)} 秒`;
      if (me.dead) this.center.innerHTML = `<div class="dead">被击倒了</div><div>${Math.max(0, me.respawnT).toFixed(1)} 秒后复活</div>`;
      else if (me.ink < 12 && world.state === "play")
        this.center.innerHTML = `<div class="hint">墨水不够了 · ${this.touch ? "点<b>潜游</b>" : "按住 <b>Shift</b>"}在自己的墨里补墨</div>`;
      else this.center.innerHTML = "";
    }
    this.mapT -= dt;
    if (this.mapT <= 0) {
      this.mapT = 0.25;
      this.drawMap(world, me);
    }
  }

  private updateDive(w: World, me: Player): void {
    const d = w.dive!;
    const room = d.room;
    const goal = room.goal;
    const n = d.progress(w);
    const title = goal === "boss" ? (d.phaseTwo ? "狂暴渊主" : "渊主") + " HP " + (room.target - n)
      : (goal === "hunt" ? "击倒" : goal === "paint" ? "累计涂地" : "夺点") + " " + n + " / " + room.target;
    const s = d.strike;
    const danger = !!s && Math.hypot(me.pos.x - s.x, me.pos.z - s.z) <= s.radius;
    let status = goal === "hold" ? this.pointText.textContent ?? "" : d.boss ? "半血后落雷加快" :
      goal === "paint" ? "涂空地或覆盖敌墨" : "小地图亮点是敌人";
    if (s) status = (danger ? "落雷！快离开橙圈 " : "已离开落雷区 ") + s.left.toFixed(1) + "s";
    const label = `第 ${d.run.floor} 层　${title}　<b>♥ ${d.lives}</b><i>${status}</i>`;
    if (this.diveHud.innerHTML !== label) this.diveHud.innerHTML = label;
    this.diveHud.classList.toggle("alert", danger);
  }

  private updatePoint(point: PointState, me: Player | undefined): void {
    this.scoreA.textContent = "A " + point.scores[0];
    this.scoreB.textContent = point.scores[1] + " B";
    const r = point.relay;
    if (r && me) {
      const team = r.scoring;
      const lead = point.owner;
      const side = (t: number) => t === me.team ? "我方" : "敌方";
      const inside = insidePoint(me.pos.x, me.pos.z, r.x);
      const gap = Math.ceil(Math.hypot(me.pos.x - r.x, me.pos.z) - POINT_RADIUS);
      const status = team !== null ? side(team) + "得分" : lead === null ? "平分 · 涂圈" : side(lead) + "缺人";
      const where = !inside ? gap + "m" : me.dead ? "" : me.shieldT > 0 ? "无敌" : me.submerged ? "需浮出" : "在圈";
      const next = r.next === null ? "" : " → " + lane(r.next, me.team) + "区";
      this.pointText.textContent = lane(r.x, me.team) + "区 " + Math.max(1, r.left) + "s" + next + " · " + status;
      const mine = me.team;
      const ink = (t: number) => (r.ink[t] / 10).toFixed(1) + "%";
      this.radio.textContent = "我方 " + (mine === 0 ? "A" : "B") + " " + ink(mine) + "   " + where + "   敌方 " + ink(1 - mine);
      this.radio.classList.toggle("preview", r.next !== null);
      this.point.style.setProperty("--point-color", lead === null ? "#fff" : hex(this.colors[lead]));
      return;
    }
    const team = point.taking ?? point.owner;
    const side = team === 0 ? "A" : "B";
    const color = point.contested ? "#ffdb67" : team === null ? "#fff" : hex(this.colors[team]);
    let status = point.owner === null ? "中立" : side + " 队无人守点";
    if (point.contested) status = "争夺中 · 暂停";
    else if (point.taking !== null) status = `${side} 占领 ${Math.floor(point.progress * 100 + 1e-9)}%`;
    else if (point.occupied) status = side + " 队得分";
    if (me && !me.dead) {
      const d = Math.hypot(me.pos.x, me.pos.z);
      if (!insidePoint(me.pos.x, me.pos.z)) status += " · " + Math.ceil(d - POINT_RADIUS) + "m";
      else if (!canContest(me)) status = me.shieldT > 0 ? "无敌中 · 不计入" : "浮出后可占点";
      else status = "◆ " + status;
    }
    this.pointText.textContent = status;
    this.point.style.setProperty("--point-color", color);
    this.point.style.setProperty("--progress", String(point.taking !== null ? point.progress : 1));
  }

  private drawMap(world: World, me: Player | undefined): void {
    const g = this.mapCtx;
    const a = world.arena;
    const W = this.map.width;
    const H = this.map.height;
    const img = g.createImageData(W, H);
    const ca = [(this.colors[0] >> 16) & 255, (this.colors[0] >> 8) & 255, this.colors[0] & 255];
    const cb = [(this.colors[1] >> 16) & 255, (this.colors[1] >> 8) & 255, this.colors[1] & 255];
    // Our base at the bottom of the map.
    const flip = me?.team === 1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let i = a.w - 1 - Math.floor(((x + 0.5) / W) * a.w);
        let j = a.d - 1 - Math.floor(((y + 0.5) / H) * a.d);
        if (flip) {
          i = a.w - 1 - i;
          j = a.d - 1 - j;
        }
        const idx = j * a.w + i;
        const o = world.paint.owner[idx];
        const h = a.grid[idx];
        const k = (y * W + x) * 4;
        const base = 205 + Math.min(40, h * 14);
        const c = o === 1 ? ca : o === 2 ? cb : [base, base, base - 8];
        img.data[k] = c[0];
        img.data[k + 1] = c[1];
        img.data[k + 2] = c[2];
        img.data[k + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    if (world.point) {
      const cp = world.point;
      const team = cp.taking ?? cp.owner;
      const circle = (offset: number) => {
        const cx = W / 2 + (flip ? 1 : -1) * offset * W / (2 * a.def.halfX);
        g.beginPath();
        g.ellipse(cx, H / 2, W * POINT_RADIUS / (2 * a.def.halfX), H * POINT_RADIUS / (2 * a.def.halfZ), 0, 0, Math.PI * 2);
      };
      if (cp.relay?.next != null) {
        circle(cp.relay.next);
        g.setLineDash([7, 5]);
        g.lineWidth = 7;
        g.strokeStyle = "#141625";
        g.stroke();
        g.lineWidth = 4;
        g.strokeStyle = "#ffeb72";
        g.stroke();
        g.setLineDash([]);
      }
      circle(cp.relay?.x ?? 0);
      g.lineWidth = 7;
      g.strokeStyle = "#141625";
      g.stroke();
      g.lineWidth = 4;
      g.strokeStyle = cp.contested && !cp.relay ? "#ffdb67" : team === null ? "#fff" : hex(this.colors[team]);
      g.stroke();
      g.lineWidth = 1;
    }
    for (const p of world.players.values()) {
      if (p.dead || !me || (p.team !== me.team && (!world.dive || p.submerged))) continue;
      let u = 1 - (p.pos.x + a.def.halfX) / (a.def.halfX * 2);
      let v = 1 - (p.pos.z + a.def.halfZ) / (a.def.halfZ * 2);
      if (flip) {
        u = 1 - u;
        v = 1 - v;
      }
      g.fillStyle = p.id === me.id ? "#fff" : world.dive ? "#fdea53" : "#1b1d2a";
      g.strokeStyle = "#1b1d2a";
      g.beginPath();
      g.arc(u * W, v * H, p.id === me.id ? 4.5 : world.dive ? 6 : 3.5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function teamName(t: Team): string {
  return t === 0 ? "Alpha" : "Bravo";
}
