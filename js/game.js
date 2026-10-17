// ゲームのロジック。DOM には触らない（テストから直接動かせるように）。
(function (V) {
  'use strict';

  const DAYS_PER_SEASON = 10;
  const DAY_START = 6;
  const DAY_END = 24;
  const WORK_START = 8;
  const WORK_END = 18;
  const SATIETY_PER_HOUR = 2;
  const SATIETY_PER_HOUR_SLEEPING = 1;
  const WORKER_EFFICIENCY = 0.6;
  const MAX_LOG = 300;

  Object.assign(V, { DAYS_PER_SEASON, DAY_START, DAY_END, WORK_START, WORK_END });

  function fmtItems(items) {
    return Object.entries(items)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => `${V.ITEMS[id].name} x${n}`)
      .join('、');
  }
  V.fmtItems = fmtItems;

  function fmtHour(h) {
    return `${String(h).padStart(2, '0')}:00`;
  }
  V.fmtHour = fmtHour;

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
        money: 50,
        stamina: 10,
        maxStamina: 10,
        satiety: 80,
        location: 'village',
        inv: { berry: 5, bread: 2 },
        skills: {},
        buildings: {},
        workers: [],
        candidates: [],
        nextWorkerId: 1,
        market: {},
        peddler: { daysLeft: 0, wants: [] },
        completed: false,
        log: [],
      };
      const g = Game.fromState(s);
      g.log('あなたは寂れた辺境の村に流れ着いた。', 'story');
      g.log('村長「この村も昔は賑わっていたんだが…。もしよければ、村の立て直しを手伝ってくれんか」', 'story');
      g.log('まずは森で木を集め、鉱山で石を拾って「作業場」を建てよう。', 'hint');
      return g;
    }

    // セーブデータを読み込むときにも通る。データが増えても古いセーブで動くよう、足りない値を埋める
    static fromState(s) {
      s.skills = s.skills || {};
      for (const k of Object.keys(V.SKILLS)) s.skills[k] = s.skills[k] || { lv: 1, xp: 0 };
      s.market = s.market || {};
      for (const k of Object.keys(V.ITEMS)) if (typeof s.market[k] !== 'number') s.market[k] = 1;
      return new Game(s);
    }

    // --- 乱数（シード付き。セーブに状態が残るのでロードしても再現する） ---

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

    // --- 表示用の問い合わせ ---

    log(text, cls = '') {
      this.s.log.push({ day: this.s.day, hour: this.s.hour, text, cls });
      if (this.s.log.length > MAX_LOG) this.s.log.splice(0, this.s.log.length - MAX_LOG);
    }

    get seasonIndex() {
      return Math.floor((this.s.day - 1) / DAYS_PER_SEASON) % 4;
    }

    get year() {
      return Math.floor((this.s.day - 1) / (DAYS_PER_SEASON * 4)) + 1;
    }

    get dayOfSeason() {
      return ((this.s.day - 1) % DAYS_PER_SEASON) + 1;
    }

    dateLabel() {
      return `${this.year}年目 ${V.SEASONS[this.seasonIndex]} ${this.dayOfSeason}日`;
    }

    count(id) {
      return this.s.inv[id] || 0;
    }

    addItem(id, n) {
      this.s.inv[id] = this.count(id) + n;
      if (this.s.inv[id] <= 0) delete this.s.inv[id];
    }

    has(items) {
      return Object.entries(items).every(([id, n]) => this.count(id) >= n);
    }

    toolTier(type) {
      let best = 0;
      for (const id of Object.keys(this.s.inv)) {
        const t = V.ITEMS[id] && V.ITEMS[id].tool;
        if (t && t.type === type && t.tier > best) best = t.tier;
      }
      return best;
    }

    staminaCost(base) {
      return base > 0 && this.s.satiety <= 0 ? base + 1 : base;
    }

    locationUnlocked(id) {
      const req = V.LOCATIONS[id].requires;
      return !req || !!this.s.buildings[req];
    }

    // 行動ができない理由（できるなら null）
    activityBlocker(id) {
      const a = V.ACTIVITIES[id];
      if (a.tool && this.toolTier(a.tool) < (a.minTier || 0)) return `${V.TOOL_TYPES[a.tool]}が必要`;
      return null;
    }

    maxWorkers() {
      const b = this.s.buildings;
      return (b.well ? 2 : 0) + (b.houses ? 2 : 0) + (b.inn ? 2 : 0);
    }

    // --- 時間 ---

    checkTime(hours) {
      if (this.s.hour + hours > DAY_END) {
        this.log('もう遅い。今日は休もう。', 'warn');
        return false;
      }
      return true;
    }

    checkStamina(cost) {
      if (cost > this.s.stamina) {
        this.log(this.s.satiety <= 0 ? 'お腹が空いて力が出ない…。' : '疲れていてこれ以上は無理だ。', 'warn');
        return false;
      }
      return true;
    }

    advanceTime(hours, sleeping = false) {
      for (let i = 0; i < hours; i++) {
        if (this.s.hour >= WORK_START && this.s.hour < WORK_END) this.workersWork();
        this.s.hour++;
        const before = this.s.satiety;
        this.s.satiety = Math.max(0, this.s.satiety - (sleeping ? SATIETY_PER_HOUR_SLEEPING : SATIETY_PER_HOUR));
        if (before > 0 && this.s.satiety <= 0) this.log('お腹がぺこぺこだ。何か食べないと作業がつらい。', 'warn');
      }
    }

    rest(hours) {
      if (!this.checkTime(hours)) return false;
      this.s.stamina = Math.min(this.s.maxStamina, this.s.stamina + hours);
      this.advanceTime(hours);
      this.log(`${hours}時間休んだ。`);
      return true;
    }

    sleep() {
      const outdoors = this.s.location !== 'village';
      const hours = DAY_END - this.s.hour + DAY_START;
      this.advanceTime(hours, true);
      this.newDay(outdoors);
      return true;
    }

    newDay(outdoors = false) {
      const s = this.s;
      const prevSeason = this.seasonIndex;
      s.day++;
      s.hour = DAY_START;

      const halfRest = outdoors || s.satiety <= 0;
      s.stamina = halfRest ? Math.max(s.stamina, Math.ceil(s.maxStamina / 2)) : s.maxStamina;
      this.log(`―― ${this.dateLabel()} ――`, 'day');
      if (outdoors) this.log('野宿をした。あまり疲れが取れなかった。', 'warn');
      else if (s.satiety <= 0) this.log('空腹でよく眠れなかった。', 'warn');

      this.reportWorkers();
      this.payWages();
      this.updateMarket();
      this.updatePeddler();
      if (s.buildings.well) this.refreshCandidates();
      if (this.seasonIndex !== prevSeason) this.announceSeason();
    }

    announceSeason() {
      const msgs = [
        '春が来た。森にベリーと薬草が芽吹いている。',
        '夏が来た。日差しが強い。木の実がよく採れる。',
        '秋が来た。森にキノコが顔を出し、毛皮の需要が高まってきた。',
        '冬が来た。森は雪に覆われ、食べ物と薪が高く売れる季節だ。',
      ];
      this.log(msgs[this.seasonIndex], 'story');
    }

    // --- 採集・狩猟・採掘 ---

    expectedDrop(a, d, tier, lv) {
      if (d.seasons && !d.seasons.includes(this.seasonIndex)) return 0;
      if (d.minTier && tier < d.minTier) return 0;
      const toolMult = a.tool ? 1 + 0.5 * tier : 1;
      return d.base * toolMult * (1 + 0.1 * (lv - 1));
    }

    rollDrops(a, tier, lv) {
      const got = {};
      for (const d of a.drops) {
        const exp = this.expectedDrop(a, d, tier, lv);
        if (!exp) continue;
        if (d.chance !== undefined && this.rand() >= d.chance) continue;
        const n = this.roundRandom(exp * (0.75 + this.rand() * 0.5));
        if (n > 0) got[d.item] = (got[d.item] || 0) + n;
      }
      return got;
    }

    doActivity(id) {
      const a = V.ACTIVITIES[id];
      if (!a || a.location !== this.s.location) return false;
      const blocker = this.activityBlocker(id);
      if (blocker) {
        this.log(`${blocker}だ。`, 'warn');
        return false;
      }
      const cost = this.staminaCost(a.stamina);
      if (!this.checkTime(a.hours) || !this.checkStamina(cost)) return false;

      const got = this.rollDrops(a, a.tool ? this.toolTier(a.tool) : 0, this.s.skills[a.skill].lv);
      for (const [item, n] of Object.entries(got)) this.addItem(item, n);
      this.s.stamina -= cost;
      this.advanceTime(a.hours);
      this.log(`${a.name}（${a.hours}時間）: ${fmtItems(got) || '何も得られなかった'}`, 'gain');
      this.gainXp(a.skill, a.hours * 2);
      return true;
    }

    xpToNext(lv) {
      return 10 * lv;
    }

    gainXp(skill, amount) {
      const sk = this.s.skills[skill];
      sk.xp += amount;
      while (sk.xp >= this.xpToNext(sk.lv)) {
        sk.xp -= this.xpToNext(sk.lv);
        sk.lv++;
        this.log(`${V.SKILLS[skill]}の熟練度が Lv${sk.lv} に上がった!`, 'good');
      }
    }

    // --- 移動・食事 ---

    travelCost(dest) {
      const from = V.LOCATIONS[this.s.location];
      const to = V.LOCATIONS[dest];
      if (this.s.location === 'village') return to.travel;
      if (dest === 'village') return from.travel;
      return from.travel + to.travel;
    }

    travel(dest) {
      if (dest === this.s.location || !V.LOCATIONS[dest]) return false;
      if (!this.locationUnlocked(dest)) {
        this.log('まだ行けない。', 'warn');
        return false;
      }
      const hours = this.travelCost(dest);
      if (!this.checkTime(hours)) return false;
      this.advanceTime(hours);
      this.s.location = dest;
      this.log(`${V.LOCATIONS[dest].name}に着いた。${V.LOCATIONS[dest].desc}`);
      return true;
    }

    eat(id) {
      const it = V.ITEMS[id];
      if (!it || !(it.food || it.stamina) || this.count(id) < 1) return false;
      this.addItem(id, -1);
      const parts = [];
      if (it.food) {
        this.s.satiety = Math.min(100, this.s.satiety + it.food);
        parts.push(`満腹度 +${it.food}`);
      }
      if (it.stamina) {
        this.s.stamina = Math.min(this.s.maxStamina, this.s.stamina + it.stamina);
        parts.push(`体力 +${it.stamina}`);
      }
      this.log(`${it.name}を口にした。（${parts.join('、')}）`);
      return true;
    }

    // --- 加工 ---

    recipeAvailable(rid) {
      const st = V.RECIPES[rid].station;
      return !st || !!this.s.buildings[st];
    }

    maxCraftable(rid) {
      const r = V.RECIPES[rid];
      return Math.min(...Object.entries(r.in).map(([id, n]) => Math.floor(this.count(id) / n)));
    }

    craft(rid, times = 1) {
      const r = V.RECIPES[rid];
      if (this.s.location !== 'village') {
        this.log('加工は村でしかできない。', 'warn');
        return 0;
      }
      if (!this.recipeAvailable(rid)) {
        this.log(`${V.BUILDINGS[r.station].name}が必要だ。`, 'warn');
        return 0;
      }
      const total = {};
      let done = 0;
      for (; done < times; done++) {
        if (!this.has(r.in)) {
          if (done === 0) this.log('材料が足りない。', 'warn');
          break;
        }
        const cost = this.staminaCost(r.stamina);
        if (!this.checkTime(r.hours) || !this.checkStamina(cost)) break;
        for (const [id, n] of Object.entries(r.in)) this.addItem(id, -n);
        const bonusChance = 0.05 * (this.s.skills.craft.lv - 1);
        for (const [id, n] of Object.entries(r.out)) {
          const extra = !V.ITEMS[id].tool && this.rand() < bonusChance ? 1 : 0;
          this.addItem(id, n + extra);
          total[id] = (total[id] || 0) + n + extra;
        }
        this.s.stamina -= cost;
        this.advanceTime(r.hours);
        this.gainXp('craft', r.hours * 2);
      }
      if (done > 0) this.log(`${done}回加工した: ${fmtItems(total)}`, 'gain');
      return done;
    }

    // --- 村の復興 ---

    buildingVisible(id) {
      return V.BUILDINGS[id].requires.every((r) => this.s.buildings[r]);
    }

    canBuild(id) {
      const b = V.BUILDINGS[id];
      return !this.s.buildings[id] && this.buildingVisible(id) && this.has(b.cost) && this.s.money >= b.money;
    }

    build(id) {
      const b = V.BUILDINGS[id];
      if (this.s.location !== 'village') return false;
      if (!this.canBuild(id)) {
        this.log('材料かお金が足りない。', 'warn');
        return false;
      }
      const cost = this.staminaCost(V.BUILD_STAMINA);
      if (!this.checkTime(V.BUILD_HOURS) || !this.checkStamina(cost)) return false;
      for (const [item, n] of Object.entries(b.cost)) this.addItem(item, -n);
      this.s.money -= b.money;
      this.s.stamina -= cost;
      this.advanceTime(V.BUILD_HOURS);
      this.s.buildings[id] = true;
      this.log(`「${b.name}」が完成した! ${b.desc}`, 'good');
      if (id === 'well') {
        this.refreshCandidates();
        this.log('井戸に水が戻ると、村を離れていた人々が少しずつ帰ってきた。', 'story');
      }
      if (id === 'forge') this.log('鍛冶屋のゴードンが店を開いた。', 'story');
      if (id === 'bell') this.complete();
      return true;
    }

    complete() {
      this.s.completed = true;
      this.log('カーン、カーン…。教会の鐘の音が谷じゅうに響き渡る。', 'story');
      this.log(`村長「ありがとう。この村は蘇った!」（${this.dateLabel()}に達成）`, 'story');
      this.log('復興は果たした。ここからは好きなだけ村で暮らそう。', 'hint');
    }

    // --- 相場と交易 ---

    seasonMult(id) {
      const table = V.SEASON_PRICE[V.ITEMS[id].cat];
      return table ? table[this.seasonIndex] : 1;
    }

    npcPresent(npcId) {
      if (npcId === 'peddler') return this.s.peddler.daysLeft > 0;
      const req = V.NPCS[npcId].requires;
      return !req || !!this.s.buildings[req];
    }

    npcBuys(npcId, id) {
      const buys = V.NPCS[npcId].buys;
      return buys === 'all' || buys.includes(V.ITEMS[id].cat);
    }

    // 相場倍率 market を受け取って 1 個の売値を返す（見積もりと実売で共有）
    unitSellPrice(npcId, id, market) {
      const it = V.ITEMS[id];
      let m = V.NPCS[npcId].buyMult;
      if (npcId === 'peddler' && this.s.peddler.wants.includes(id)) m = V.PEDDLER_WANT_MULT;
      if (this.s.buildings.market) m *= 1.1;
      if (this.s.buildings.inn && it.cat === 'food') m *= 1.2;
      if (it.cat === 'tool') m *= 0.5;
      return Math.max(1, Math.round(it.price * market * this.seasonMult(id) * m));
    }

    // 1 個売るごとの相場の下がり幅。安い物は大量に売ってもあまり崩れない
    marketDrop(id) {
      return 0.006 + 0.024 * Math.min(1, V.ITEMS[id].price / 30);
    }

    sellPrice(npcId, id) {
      return this.unitSellPrice(npcId, id, this.s.market[id]);
    }

    // qty 個売ったときの合計額（売るたびに相場が下がるのを織り込む）
    sellQuote(npcId, id, qty) {
      let market = this.s.market[id];
      let total = 0;
      for (let i = 0; i < qty; i++) {
        total += this.unitSellPrice(npcId, id, market);
        market = Math.max(0.3, market - this.marketDrop(id));
      }
      return total;
    }

    sell(npcId, id, qty) {
      if (!this.npcPresent(npcId) || !this.npcBuys(npcId, id)) return false;
      qty = Math.min(qty, this.count(id));
      if (qty <= 0) return false;
      const total = this.sellQuote(npcId, id, qty);
      this.s.market[id] = Math.max(0.3, this.s.market[id] - this.marketDrop(id) * qty);
      this.addItem(id, -qty);
      this.s.money += total;
      this.log(`${V.ITEMS[id].name} x${qty} を ${total}G で売った。`, 'gain');
      return true;
    }

    buyPrice(id) {
      return Math.max(1, Math.round(V.ITEMS[id].price * this.seasonMult(id) * 1.4));
    }

    buy(npcId, id, qty) {
      if (!this.npcPresent(npcId) || !V.NPCS[npcId].sells.includes(id)) return false;
      const total = this.buyPrice(id) * qty;
      if (this.s.money < total) {
        this.log('お金が足りない。', 'warn');
        return false;
      }
      this.s.money -= total;
      this.addItem(id, qty);
      this.log(`${V.ITEMS[id].name} x${qty} を ${total}G で買った。`, 'gain');
      return true;
    }

    tradeGoods() {
      return Object.keys(V.ITEMS).filter((id) => V.ITEMS[id].cat !== 'tool');
    }

    updateMarket() {
      const m = this.s.market;
      for (const id of Object.keys(m)) {
        m[id] += (1 - m[id]) * 0.25 + (this.rand() - 0.5) * 0.12;
        m[id] = Math.min(1.6, Math.max(0.3, m[id]));
      }
      if (this.rand() < 0.3) {
        const id = this.pick(this.tradeGoods());
        m[id] = Math.min(1.6, m[id] + 0.35);
        this.log(`噂: 町で${V.ITEMS[id].name}が不足しているらしい。（相場上昇）`, 'info');
      }
    }

    updatePeddler() {
      const p = this.s.peddler;
      if (p.daysLeft > 0) {
        p.daysLeft--;
        if (p.daysLeft === 0) this.log('行商人のリコは次の町へ旅立った。', 'info');
        return;
      }
      if (this.rand() < (this.s.buildings.market ? 0.4 : 0.2)) {
        p.daysLeft = 2;
        const goods = this.tradeGoods();
        p.wants = [];
        while (p.wants.length < 3) {
          const id = this.pick(goods);
          if (!p.wants.includes(id)) p.wants.push(id);
        }
        this.log(`行商人のリコが村に来た!（2日間滞在）高く買いたい物: ${p.wants.map((id) => V.ITEMS[id].name).join('、')}`, 'good');
      }
    }

    // --- 村人（放置要素） ---

    refreshCandidates() {
      const used = new Set(this.s.workers.map((w) => w.name));
      const pool = V.WORKER_NAMES.filter((n) => !used.has(n));
      this.s.candidates = [];
      for (let i = 0; i < 3 && pool.length; i++) {
        const name = pool.splice(Math.floor(this.rand() * pool.length), 1)[0];
        const lv = this.rand() < 0.6 ? 1 : this.rand() < 0.7 ? 2 : 3;
        this.s.candidates.push({ name, lv, wage: 8 + lv * 4 + this.randInt(0, 4) });
      }
    }

    hire(index) {
      const c = this.s.candidates[index];
      if (!c) return false;
      if (this.s.workers.length >= this.maxWorkers()) {
        this.log('これ以上は住む場所がない。', 'warn');
        return false;
      }
      if (this.s.money < c.wage) {
        this.log('最初の日給を払うお金が足りない。', 'warn');
        return false;
      }
      this.s.money -= c.wage;
      this.s.candidates.splice(index, 1);
      this.s.workers.push({ id: this.s.nextWorkerId++, name: c.name, lv: c.lv, xp: 0, wage: c.wage, job: null, progress: {}, today: {} });
      this.log(`${c.name}を雇った。仕事を割り当てよう。`, 'good');
      return true;
    }

    fire(workerId) {
      const i = this.s.workers.findIndex((w) => w.id === workerId);
      if (i < 0) return false;
      const [w] = this.s.workers.splice(i, 1);
      this.log(`${w.name}に暇を出した。`);
      return true;
    }

    jobBlocker(job) {
      const a = V.ACTIVITIES[job];
      if (!this.locationUnlocked(a.location)) return `${V.LOCATIONS[a.location].name}にまだ行けない`;
      return this.activityBlocker(job);
    }

    assign(workerId, job) {
      const w = this.s.workers.find((x) => x.id === workerId);
      if (!w) return false;
      if (job !== null) {
        const blocker = this.jobBlocker(job);
        if (blocker) {
          this.log(`${blocker}。`, 'warn');
          return false;
        }
      }
      w.job = job;
      this.log(job ? `${w.name}に「${V.ACTIVITIES[job].name}」を任せた。` : `${w.name}を休ませた。`);
      return true;
    }

    // 1 時間分の村人の働き。期待値を progress に貯めて、1 個分たまったら手に入る
    workersWork() {
      for (const w of this.s.workers) {
        if (!w.job || this.jobBlocker(w.job)) continue;
        const a = V.ACTIVITIES[w.job];
        const tier = a.tool ? this.toolTier(a.tool) : 0;
        for (const d of a.drops) {
          const chance = d.chance === undefined ? 1 : d.chance;
          const perHour = (this.expectedDrop(a, d, tier, w.lv) * chance * WORKER_EFFICIENCY) / a.hours;
          if (!perHour) continue;
          w.progress[d.item] = (w.progress[d.item] || 0) + perHour;
          const whole = Math.floor(w.progress[d.item]);
          if (whole > 0) {
            w.progress[d.item] -= whole;
            this.addItem(d.item, whole);
            w.today[d.item] = (w.today[d.item] || 0) + whole;
          }
        }
        w.xp++;
        if (w.xp >= 20 * w.lv) {
          w.xp -= 20 * w.lv;
          w.lv++;
          this.log(`${w.name}の腕が上がった!（Lv${w.lv}）`, 'good');
        }
      }
    }

    reportWorkers() {
      for (const w of this.s.workers) {
        const text = fmtItems(w.today);
        if (text) this.log(`${w.name}の昨日の成果: ${text}`, 'gain');
        w.today = {};
      }
    }

    payWages() {
      for (const w of [...this.s.workers]) {
        if (this.s.money >= w.wage) {
          this.s.money -= w.wage;
        } else {
          this.s.workers.splice(this.s.workers.indexOf(w), 1);
          this.log(`日給が払えず、${w.name}は去っていった…。`, 'warn');
        }
      }
      const total = this.s.workers.reduce((sum, w) => sum + w.wage, 0);
      if (total > 0) this.log(`村人に日給 ${total}G を払った。`);
    }
  }

  V.Game = Game;

  // --- セーブ（ブラウザの localStorage。使えない環境では何もしない） ---

  // テストでは V.SAVE_KEY を差し替えて、遊んでいるセーブを上書きしないようにする
  const saveKey = () => V.SAVE_KEY || 'village-save-v1';

  V.save = function (game) {
    try {
      localStorage.setItem(saveKey(), JSON.stringify(game.s));
    } catch (e) {
      /* プライベートブラウズ等で保存できなくても遊べるようにする */
    }
  };

  V.load = function () {
    try {
      const json = localStorage.getItem(saveKey());
      return json ? Game.fromState(JSON.parse(json)) : null;
    } catch (e) {
      return null;
    }
  };

  V.clearSave = function () {
    try {
      localStorage.removeItem(saveKey());
    } catch (e) {
      /* 同上 */
    }
  };
})(window.V = window.V || {});
