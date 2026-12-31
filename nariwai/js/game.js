// ゲームのロジック。DOM には触らない（テストから直接動かせるように）。
(function (N) {
  'use strict';

  const DAYS_PER_SEASON = 10;
  const DAY_START = 6;
  const DAY_END = 20;
  const MAX_LOG = 300;
  const TAKEN_CHANCE = 0.1; // 買います依頼が他の者に取られる 1 日あたりの確率

  Object.assign(N, { DAYS_PER_SEASON, DAY_START, DAY_END });

  const name = (id) => N.ITEMS[id].name;
  function fmtItems(items) {
    return Object.entries(items)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => `${name(id)} ${n}`)
      .join('、');
  }
  N.fmtItems = fmtItems;
  N.fmtHour = (h) => `${String(h).padStart(2, '0')}:00`;

  class Game {
    constructor(state) {
      this.s = state;
    }

    static newGame(seed = (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0) {
      const s = {
        version: 1,
        seed,
        rng: seed >>> 0,
        day: 1,
        hour: DAY_START,
        money: 30,
        credit: 0,
        inv: { potato: 4, wheat: 4, rope: 1 },
        facilities: {},
        plots: [],
        board: { buy: [], sell: [] },
        nextPostId: 1,
        stats: { delivered: 0, earned: 0 },
        log: [],
      };
      for (let i = 0; i < N.START_PLOTS; i++) s.plots.push({ crop: null, grown: 0, fert: false });
      const g = new Game(s);
      g.fillBoard();
      g.log(`${g.dateLabel()}`, 'day');
      g.log('荒地の小屋。畑が 2 区画、手元に芋と麦が少し。', 'info');
      return g;
    }

    static fromState(s) {
      const g = new Game(s);
      s.inv = s.inv || {};
      s.facilities = s.facilities || {};
      s.stats = s.stats || { delivered: 0, earned: 0 };
      s.board = s.board || { buy: [], sell: [] };
      return g;
    }

    // --- 乱数（セーブに状態を持つので、同じ seed なら同じ展開になる） ---

    rand() {
      let t = (this.s.rng = (this.s.rng + 0x6d2b79f5) >>> 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    randInt(min, max) {
      return min + Math.floor(this.rand() * (max - min + 1));
    }
    pick(arr) {
      return arr[Math.floor(this.rand() * arr.length)];
    }
    roundRandom(x) {
      const n = Math.floor(x);
      return n + (this.rand() < x - n ? 1 : 0);
    }
    pickWeighted(entries) {
      const total = entries.reduce((a, [, w]) => a + w, 0);
      let r = this.rand() * total;
      for (const [v, w] of entries) if ((r -= w) < 0) return v;
      return entries[entries.length - 1][0];
    }

    log(text, cls) {
      this.s.log.push({ day: this.s.day, hour: this.s.hour, text, cls });
      if (this.s.log.length > MAX_LOG) this.s.log.splice(0, this.s.log.length - MAX_LOG);
    }

    // --- 暦 ---

    get seasonIndex() {
      return Math.floor((this.s.day - 1) / DAYS_PER_SEASON) % 4;
    }
    get year() {
      return Math.floor((this.s.day - 1) / (DAYS_PER_SEASON * 4)) + 1;
    }
    dateLabel() {
      const d = ((this.s.day - 1) % DAYS_PER_SEASON) + 1;
      return `${this.year}年目 ${N.SEASONS[this.seasonIndex]} ${d}日`;
    }
    hoursLeft() {
      return DAY_END - this.s.hour;
    }

    // 時間を進める。日没に達したら翌朝へ
    spend(hours) {
      this.s.hour += hours;
      if (this.s.hour >= DAY_END) this.endDay();
    }

    endDay() {
      const s = this.s;
      s.day++;
      s.hour = DAY_START;
      const winter = this.seasonIndex === 3;
      for (const p of s.plots) if (p.crop && !winter) p.grown++;
      this.log(this.dateLabel(), 'day');
      if (winter && ((s.day - 1) % DAYS_PER_SEASON) === 0 && s.plots.some((p) => p.crop)) {
        this.log('冬。畑の作物は春まで育たない。', 'info');
      }
      this.updateBoard();
      return true;
    }

    // --- 持ち物 ---

    count(id) {
      return this.s.inv[id] || 0;
    }
    add(id, n) {
      if (n <= 0) return;
      this.s.inv[id] = this.count(id) + n;
    }
    remove(id, n) {
      const left = this.count(id) - n;
      if (left > 0) this.s.inv[id] = left;
      else delete this.s.inv[id];
    }
    has(items, times = 1) {
      return Object.entries(items).every(([id, n]) => this.count(id) >= n * times);
    }
    toolTier(type) {
      let best = 0;
      for (const id of Object.keys(this.s.inv)) {
        const t = N.ITEMS[id].tool;
        if (t && t.type === type && t.tier > best) best = t.tier;
      }
      return best;
    }

    // --- 作業 ---

    activityBlocker(id) {
      const a = N.ACTIVITIES[id];
      if (a.needs && !this.s.facilities[a.needs]) return `${N.FACILITIES[a.needs].name}が必要`;
      if (a.tool && this.toolTier(a.tool) < a.minTier) return `${N.TOOL_TYPES[a.tool]}${a.minTier}段以上が必要`;
      if (this.hoursLeft() < a.hours) return '日没までに終わらない';
      return null;
    }

    activityMult(id) {
      const a = N.ACTIVITIES[id];
      return a.tool ? 1 + 0.5 * Math.max(0, this.toolTier(a.tool) - a.minTier) : 1;
    }

    // 今の季節に採れるもの（同じ品は合算）と平均の数
    expectedDrops(id) {
      const a = N.ACTIVITIES[id];
      const mult = this.activityMult(id);
      const out = {};
      for (const d of a.drops) {
        if (d.seasons && !d.seasons.includes(this.seasonIndex)) continue;
        out[d.item] = (out[d.item] || 0) + d.base * mult;
      }
      return out;
    }

    doActivity(id) {
      const a = N.ACTIVITIES[id];
      if (!a || this.activityBlocker(id)) return false;
      const got = {};
      for (const [item, exp] of Object.entries(this.expectedDrops(id))) {
        const n = this.roundRandom(exp * (0.7 + this.rand() * 0.6));
        if (n > 0) got[item] = n;
      }
      for (const [item, n] of Object.entries(got)) this.add(item, n);
      this.log(`${a.name}（${a.place}・${a.hours}h）: ${fmtItems(got) || '収穫なし'}`, 'gain');
      this.spend(a.hours);
      return true;
    }

    // --- 加工 ---

    recipeAvailable(rid) {
      const st = N.RECIPES[rid].station;
      return !st || !!this.s.facilities[st];
    }

    maxCraftable(rid) {
      const r = N.RECIPES[rid];
      if (!this.recipeAvailable(rid)) return 0;
      let n = Math.floor(this.hoursLeft() / r.hours);
      for (const [id, k] of Object.entries(r.in)) n = Math.min(n, Math.floor(this.count(id) / k));
      return Math.max(0, n);
    }

    craftBlocker(rid) {
      const r = N.RECIPES[rid];
      if (!this.recipeAvailable(rid)) return `${N.FACILITIES[r.station].name}が必要`;
      if (!this.has(r.in)) return '材料不足';
      if (this.hoursLeft() < r.hours) return '日没までに終わらない';
      return null;
    }

    craft(rid, times = 1) {
      const r = N.RECIPES[rid];
      if (!r) return 0;
      const n = Math.min(times, this.maxCraftable(rid));
      if (n < 1) return 0;
      const used = {};
      const made = {};
      for (const [id, k] of Object.entries(r.in)) {
        this.remove(id, k * n);
        used[id] = k * n;
      }
      for (const [id, k] of Object.entries(r.out)) {
        this.add(id, k * n);
        made[id] = k * n;
      }
      this.log(`加工 ${r.hours * n}h: ${fmtItems(used)} → ${fmtItems(made)}`, 'gain');
      this.spend(r.hours * n);
      return n;
    }

    // --- 設備 ---

    facilityVisible(fid) {
      const f = N.FACILITIES[fid];
      return !f.requires || !!this.s.facilities[f.requires];
    }

    buildBlocker(fid) {
      const f = N.FACILITIES[fid];
      if (this.s.facilities[fid]) return '建設済み';
      if (!this.facilityVisible(fid)) return `${N.FACILITIES[f.requires].name}が先`;
      if (!this.has(f.cost)) return '材料不足';
      if (this.s.money < (f.money || 0)) return '銭が足りない';
      if (this.hoursLeft() < f.hours) return '日没までに終わらない';
      return null;
    }

    build(fid) {
      const f = N.FACILITIES[fid];
      if (!f || this.buildBlocker(fid)) return false;
      for (const [id, n] of Object.entries(f.cost)) this.remove(id, n);
      this.s.money -= f.money || 0;
      this.s.facilities[fid] = this.s.day;
      this.log(`${f.name}を建てた（${f.hours}h）。${f.desc}。`, 'good');
      this.spend(f.hours);
      return true;
    }

    // --- 畑 ---

    plantBlocker(i, crop) {
      const p = this.s.plots[i];
      const c = N.CROPS[crop];
      if (!p || !c) return '不明';
      if (p.crop) return '使用中';
      if (this.seasonIndex === 3) return '冬は植えられない';
      if (this.count(crop) < c.seed) return `種（${name(crop)}${c.seed}）がない`;
      if (this.hoursLeft() < 1) return '日没';
      return null;
    }

    plant(i, crop, fert = false) {
      if (this.plantBlocker(i, crop)) return false;
      const useFert = fert && this.count('bonemeal') > 0;
      this.remove(crop, N.CROPS[crop].seed);
      if (useFert) this.remove('bonemeal', 1);
      Object.assign(this.s.plots[i], { crop, grown: 0, fert: useFert });
      this.log(`区画${i + 1}に${name(crop)}を植えた${useFert ? '（骨粉あり）' : ''}。`, 'info');
      this.spend(1);
      return true;
    }

    plotReady(i) {
      const p = this.s.plots[i];
      return !!(p && p.crop && p.grown >= N.CROPS[p.crop].days);
    }

    cropYield(p) {
      const c = N.CROPS[p.crop];
      return c.yield * (p.fert ? 1.5 : 1) * (this.toolTier('hoe') ? 1.3 : 1);
    }

    harvest(i) {
      const p = this.s.plots[i];
      if (!this.plotReady(i) || this.hoursLeft() < 1) return false;
      const n = this.roundRandom(this.cropYield(p) * (0.8 + this.rand() * 0.4));
      this.add(p.crop, n);
      this.log(`区画${i + 1}: ${name(p.crop)} ${n} を収穫。`, 'gain');
      Object.assign(p, { crop: null, grown: 0, fert: false });
      this.spend(1);
      return true;
    }

    clearBlocker() {
      if (this.s.plots.length >= N.MAX_PLOTS) return '上限';
      if (this.hoursLeft() < N.CLEAR_HOURS) return '日没までに終わらない';
      return null;
    }

    clearLand() {
      if (this.clearBlocker()) return false;
      this.s.plots.push({ crop: null, grown: 0, fert: false });
      this.log(`荒地を開墾した（${N.CLEAR_HOURS}h）。畑 ${this.s.plots.length} 区画。`, 'good');
      this.spend(N.CLEAR_HOURS);
      return true;
    }

    // --- 交易 ---

    rank() {
      let r = 0;
      N.RANKS.forEach((k, i) => {
        if (this.s.credit >= k.credit) r = i;
      });
      return r;
    }

    wholesalePrice(id) {
      return N.ITEMS[id].price * N.WHOLESALE_RATE;
    }

    wholesaleQuote(id, n) {
      return Math.floor(this.wholesalePrice(id) * n);
    }

    // 問屋はいつでも何でも買い取るが、基準価格の半値
    sellWholesale(id, n) {
      n = Math.min(n, this.count(id));
      if (!N.ITEMS[id] || n < 1) return false;
      const pay = this.wholesaleQuote(id, n);
      this.remove(id, n);
      this.s.money += pay;
      this.s.stats.earned += pay;
      this.log(`問屋に ${name(id)} ${n} を売った: ${pay}文`, 'trade');
      return true;
    }

    findPost(postId) {
      for (const kind of ['buy', 'sell']) {
        const i = this.s.board[kind].findIndex((p) => p.id === postId);
        if (i >= 0) return { kind, i, post: this.s.board[kind][i] };
      }
      return null;
    }

    deliverBlocker(postId) {
      const f = this.findPost(postId);
      if (!f || f.kind !== 'buy') return 'ない';
      if (this.count(f.post.item) < f.post.qty) return `あと${f.post.qty - this.count(f.post.item)}`;
      return null;
    }

    // 買います依頼に納める（全量のみ）
    deliver(postId) {
      if (this.deliverBlocker(postId)) return false;
      const { i, post } = this.findPost(postId);
      const pay = post.qty * post.price;
      const gain = 1 + N.ITEMS[post.item].tier;
      const before = this.rank();
      this.remove(post.item, post.qty);
      this.s.money += pay;
      this.s.credit += gain;
      this.s.stats.earned += pay;
      this.s.stats.delivered++;
      this.s.board.buy.splice(i, 1);
      this.log(`${post.client}に ${name(post.item)} ${post.qty} を納品: ${pay}文（信用+${gain}）`, 'trade');
      if (this.rank() > before) this.log(`信用が上がった: ${N.RANKS[this.rank()].name}。掲示板の依頼が増える。`, 'good');
      return true;
    }

    // 売ります出品から買う（数量は自由）
    buyFromPost(postId, n) {
      const f = this.findPost(postId);
      if (!f || f.kind !== 'sell') return false;
      const post = f.post;
      n = Math.min(n, post.qty, Math.floor(this.s.money / post.price));
      if (n < 1) return false;
      this.s.money -= n * post.price;
      this.add(post.item, n);
      post.qty -= n;
      if (post.qty <= 0) this.s.board.sell.splice(f.i, 1);
      this.log(`${post.client}から ${name(post.item)} ${n} を買った: ${n * post.price}文`, 'trade');
      return true;
    }

    boardTarget() {
      const r = this.rank();
      return { buy: 7 + r * 2, sell: 4 + r };
    }

    makePost(kind) {
      const s = this.s;
      const r = this.rank();
      const season = this.seasonIndex;
      const taken = new Set(s.board[kind].map((p) => p.item));
      const pool = Object.entries(N.ITEMS)
        .filter(([id, it]) => it.tier <= r + 1 && !taken.has(id))
        .filter(([, it]) => kind === 'sell' || !it.tool || this.rand() < 0.3)
        .map(([id, it]) => {
          let w = kind === 'buy' ? (N.SEASON_DEMAND[it.cat] || [1, 1, 1, 1])[season] : 1;
          if (it.tier === r + 1) w *= 0.6;
          if (kind === 'sell' && id === 'flax' && !this.count('flax')) w *= 4;
          return [id, w];
        });
      if (!pool.length) return null;
      const id = this.pickWeighted(pool);
      const it = N.ITEMS[id];
      let price;
      let value;
      if (kind === 'buy') {
        const demand = (N.SEASON_DEMAND[it.cat] || [1, 1, 1, 1])[season];
        price = Math.max(1, Math.round(it.price * (1.3 + this.rand() * 0.7) * (1 + Math.max(0, demand - 1) * 0.3)));
        value = (25 + this.rand() * 50) * (1 + r * 0.8);
      } else {
        price = Math.max(1, Math.ceil(it.price * (0.9 + this.rand() * 0.5)));
        value = (20 + this.rand() * 40) * (1 + r * 0.6);
      }
      const qty = Math.max(1, Math.min(60, Math.round(value / price)));
      return {
        id: s.nextPostId++,
        client: this.pick(kind === 'buy' ? N.BUYERS : N.SELLERS),
        item: id,
        qty,
        price,
        days: this.randInt(3, 8),
      };
    }

    fillBoard() {
      const target = this.boardTarget();
      for (const kind of ['buy', 'sell']) {
        const list = this.s.board[kind];
        while (list.length < target[kind]) {
          const p = this.makePost(kind);
          if (!p) break;
          list.push(p);
        }
      }
    }

    // 毎朝: 期限切れを外し、他の者に取られた依頼を外し、新しい貼り紙で埋める
    updateBoard() {
      const b = this.s.board;
      for (const kind of ['buy', 'sell']) {
        b[kind] = b[kind].filter((p) => --p.days > 0 && !(kind === 'buy' && this.rand() < TAKEN_CHANCE));
      }
      this.fillBoard();
    }

    // 総資産（所持金 + 持ち物を問屋値で換算）
    worth() {
      return Math.floor(this.s.money + Object.entries(this.s.inv).reduce((a, [id, n]) => a + this.wholesalePrice(id) * n, 0));
    }
  }

  N.Game = Game;

  // --- セーブ（localStorage。使えない環境では何もしない） ---

  const saveKey = () => N.SAVE_KEY || 'nariwai-save-v1';
  N.save = function (game) {
    try {
      localStorage.setItem(saveKey(), JSON.stringify(game.s));
    } catch (e) {
      /* 保存できない環境 */
    }
  };
  N.load = function () {
    try {
      const json = localStorage.getItem(saveKey());
      return json ? Game.fromState(JSON.parse(json)) : null;
    } catch (e) {
      return null;
    }
  };
  N.clearSave = function () {
    try {
      localStorage.removeItem(saveKey());
    } catch (e) {
      /* 保存できない環境 */
    }
  };
})(window.N = window.N || {});
