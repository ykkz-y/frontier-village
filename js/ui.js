// 画面。各画面は { title, lines, options } を返す関数で、番号メニューとして描画される。
// 新しい画面を足すときは SCREENS に関数を追加し、どこかの option から nav('名前') で開く。
(function (V) {
  'use strict';

  const PAGE_SIZE = 8;
  const LOG_LINES = 14;
  const $ = (id) => document.getElementById(id);

  let game;
  let stack = [{ name: 'main' }];
  let page = 0;

  function nav(name, arg) {
    stack.push({ name, arg });
    page = 0;
    render();
  }

  function back() {
    if (stack.length > 1) stack.pop();
    page = 0;
    render();
  }

  // 行動を実行してセーブし、再描画する
  function act(fn) {
    return () => {
      fn();
      V.save(game);
      render();
    };
  }

  // 行動して前の画面へ戻る
  function actBack(fn) {
    return () => {
      fn();
      V.save(game);
      back();
    };
  }

  const name = (id) => V.ITEMS[id].name;
  const matList = (items) =>
    Object.entries(items)
      .map(([id, n]) => `${name(id)} ${game.count(id)}/${n}`)
      .join('、');

  function trend(m) {
    if (m >= 1.15) return '▲';
    if (m <= 0.85) return '▼';
    return '';
  }

  const SCREENS = {
    main() {
      const s = game.s;
      const loc = V.LOCATIONS[s.location];
      const options = [];
      for (const [id, a] of Object.entries(V.ACTIVITIES)) {
        if (a.location !== s.location) continue;
        const blocker = game.activityBlocker(id);
        options.push({
          label: a.name,
          hint: `${a.hours}時間・体力${game.staminaCost(a.stamina)}`,
          disabled: blocker,
          run: act(() => game.doActivity(id)),
        });
      }
      if (s.location === 'village') {
        options.push({ label: '作る', run: () => nav('craft') });
        options.push({ label: '店に行く', run: () => nav('shops') });
        options.push({ label: '村の復興', hint: `${Object.keys(s.buildings).length}/${Object.keys(V.BUILDINGS).length}`, run: () => nav('build') });
        if (s.buildings.well) options.push({ label: '村人', hint: `${s.workers.length}/${game.maxWorkers()}人`, run: () => nav('workers') });
      }
      options.push({ label: '出かける', run: () => nav('travel') });
      options.push({ label: '食べる', run: () => nav('eat') });
      options.push({ label: '休む・眠る', run: () => nav('rest') });
      options.push({ label: '持ち物・熟練度', run: () => nav('inventory') });
      options.push({ label: '設定', run: () => nav('settings') });
      return { title: loc.name, options };
    },

    travel() {
      const options = Object.entries(V.LOCATIONS)
        .filter(([id]) => id !== game.s.location)
        .map(([id, l]) => ({
          label: `${l.name}へ`,
          hint: `${game.travelCost(id)}時間`,
          disabled: game.locationUnlocked(id) ? null : `${V.BUILDINGS[l.requires].name}が必要`,
          run: actBack(() => game.travel(id)),
        }));
      return { title: 'どこへ行く？', options };
    },

    rest() {
      const village = game.s.location === 'village';
      return {
        title: '休む',
        lines: ['休むと体力が 1時間につき 1 回復する。眠ると翌朝まで時間が進む。', '村人は 8:00〜18:00 の間働く。'],
        options: [
          { label: '1時間休む', run: act(() => game.rest(1)) },
          { label: '3時間休む', run: act(() => game.rest(3)) },
          { label: village ? '眠る（翌朝まで）' : '野宿する（疲れが半分しか取れない）', run: actBack(() => game.sleep()) },
        ],
      };
    },

    eat() {
      const foods = Object.keys(game.s.inv).filter((id) => V.ITEMS[id].food || V.ITEMS[id].stamina);
      const options = foods.map((id) => {
        const it = V.ITEMS[id];
        const fx = [it.food && `満腹+${it.food}`, it.stamina && `体力+${it.stamina}`].filter(Boolean).join(' ');
        return { label: `${it.name} x${game.count(id)}`, hint: fx, run: act(() => game.eat(id)) };
      });
      return { title: '何を食べる？', lines: foods.length ? [] : ['食べられる物を持っていない。'], options };
    },

    inventory() {
      const s = game.s;
      const lines = [];
      const ids = Object.keys(s.inv);
      lines.push('【持ち物】');
      if (!ids.length) lines.push('　なし');
      const byCat = {};
      for (const id of ids) (byCat[V.ITEMS[id].cat] = byCat[V.ITEMS[id].cat] || []).push(id);
      for (const list of Object.values(byCat)) lines.push('　' + list.map((id) => `${name(id)} x${s.inv[id]}`).join('、'));
      lines.push('【道具】');
      lines.push('　' + Object.entries(V.TOOL_TYPES).map(([t, n]) => `${n}: ${game.toolTier(t) ? '段階' + game.toolTier(t) : 'なし'}`).join('　'));
      lines.push('【熟練度】');
      lines.push('　' + Object.entries(V.SKILLS).map(([k, n]) => `${n} Lv${s.skills[k].lv}`).join('　'));
      return { title: '持ち物・熟練度', lines, options: [] };
    },

    craft() {
      const options = [];
      let locked = 0;
      for (const [rid, r] of Object.entries(V.RECIPES)) {
        if (!game.recipeAvailable(rid)) {
          locked++;
          continue;
        }
        options.push({
          label: fmtOut(r.out),
          hint: matList(r.in),
          disabled: game.maxCraftable(rid) < 1 ? '材料不足' : null,
          run: () => nav('craftDo', rid),
        });
      }
      const lines = game.s.location === 'village' ? [] : ['※ 加工は村でしかできない。'];
      if (locked) lines.push(`まだ作れないレシピが ${locked} 個ある（建物を建てると解放）。`);
      return { title: '何を作る？', lines, options };
    },

    craftDo(rid) {
      const r = V.RECIPES[rid];
      const max = game.maxCraftable(rid);
      const lines = [
        `材料: ${matList(r.in)}`,
        `できる物: ${fmtOut(r.out)}`,
        `1回あたり ${r.hours}時間・体力${game.staminaCost(r.stamina)}`,
      ];
      const options = [1, 5].map((n) => ({
        label: `${n}回作る`,
        disabled: max < n ? '材料不足' : null,
        run: act(() => game.craft(rid, n)),
      }));
      options.push({ label: `作れるだけ作る（最大${max}回）`, disabled: max < 1 ? '材料不足' : null, run: act(() => game.craft(rid, max)) });
      return { title: fmtOut(r.out), lines, options };
    },

    shops() {
      if (game.s.location !== 'village') return { title: '店', lines: ['店は村にある。'], options: [] };
      const options = Object.entries(V.NPCS)
        .filter(([id]) => game.npcPresent(id))
        .map(([id, npc]) => ({ label: npc.name, run: () => nav('shop', id) }));
      const lines = game.npcPresent('peddler') ? [] : ['行商人は時々村にやってくる。'];
      return { title: 'どの店に行く？', lines, options };
    },

    shop(npcId) {
      const npc = V.NPCS[npcId];
      const lines = [npc.greet];
      if (npcId === 'peddler') {
        lines.push(`高く買う物: ${game.s.peddler.wants.map(name).join('、')}（あと${game.s.peddler.daysLeft}日滞在）`);
      }
      return {
        title: npc.name,
        lines,
        options: [
          { label: '売る', run: () => nav('sellList', npcId) },
          { label: '買う', run: () => nav('buyList', npcId) },
        ],
      };
    },

    sellList(npcId) {
      const ids = Object.keys(game.s.inv).filter((id) => game.npcBuys(npcId, id));
      const options = ids.map((id) => {
        const wanted = npcId === 'peddler' && game.s.peddler.wants.includes(id) ? '★' : '';
        return {
          label: `${wanted}${name(id)} x${game.count(id)}`,
          hint: `${game.sellPrice(npcId, id)}G ${trend(game.s.market[id])}`,
          run: () => nav('sellItem', [npcId, id]),
        };
      });
      return {
        title: '何を売る？',
        lines: ['▲ 相場が高い　▼ 相場が安い（売るほど下がり、日が経つと戻る）', ...(ids.length ? [] : ['買い取ってもらえる物がない。'])],
        options,
      };
    },

    sellItem([npcId, id]) {
      const have = game.count(id);
      if (!have) return { title: name(id), lines: ['もう持っていない。'], options: [] };
      const qtys = [...new Set([1, 5, 10].filter((n) => n < have).concat(have))];
      const options = qtys.map((n) => ({
        label: n === have ? `全部売る（${n}個）` : `${n}個売る`,
        hint: `${game.sellQuote(npcId, id, n)}G`,
        run: act(() => game.sell(npcId, id, n)),
      }));
      return { title: `${name(id)}を売る`, lines: [`所持 ${have}個　今の単価 ${game.sellPrice(npcId, id)}G`], options };
    },

    buyList(npcId) {
      const options = V.NPCS[npcId].sells.map((id) => ({
        label: name(id),
        hint: `${game.buyPrice(id)}G`,
        run: () => nav('buyItem', [npcId, id]),
      }));
      return { title: '何を買う？', options };
    },

    buyItem([npcId, id]) {
      const price = game.buyPrice(id);
      const options = [1, 5, 10].map((n) => ({
        label: `${n}個買う`,
        hint: `${price * n}G`,
        disabled: game.s.money < price * n ? 'お金が足りない' : null,
        run: act(() => game.buy(npcId, id, n)),
      }));
      return { title: `${name(id)}を買う`, lines: [`所持 ${game.count(id)}個　所持金 ${game.s.money}G`], options };
    },

    build() {
      const s = game.s;
      const lines = [];
      const done = Object.keys(V.BUILDINGS).filter((id) => s.buildings[id]);
      if (done.length) lines.push('完成: ' + done.map((id) => V.BUILDINGS[id].name).join('、'));
      const options = [];
      for (const [id, b] of Object.entries(V.BUILDINGS)) {
        if (s.buildings[id]) continue;
        if (!game.buildingVisible(id)) {
          lines.push(`？？？（${b.requires.filter((r) => !s.buildings[r]).map((r) => V.BUILDINGS[r].name).join('・')}の完成後）`);
          continue;
        }
        options.push({ label: b.name, hint: game.canBuild(id) ? '建てられる!' : '', run: () => nav('buildDo', id) });
      }
      if (s.location !== 'village') lines.push('※ 建設は村でしかできない。');
      return { title: '村の復興', lines, options };
    },

    buildDo(id) {
      const b = V.BUILDINGS[id];
      const lines = [
        b.desc,
        `材料: ${matList(b.cost)}`,
        `費用: ${b.money}G（所持 ${game.s.money}G）`,
        `${V.BUILD_HOURS}時間・体力${game.staminaCost(V.BUILD_STAMINA)}`,
      ];
      return {
        title: b.name,
        lines,
        options: [{ label: '建てる', disabled: game.canBuild(id) ? null : '材料かお金が足りない', run: actBack(() => game.build(id)) }],
      };
    },

    workers() {
      const s = game.s;
      const lines = [`雇用中 ${s.workers.length}/${game.maxWorkers()}人　日給合計 ${s.workers.reduce((a, w) => a + w.wage, 0)}G`];
      lines.push('村人は 8:00〜18:00 に働き、成果は直接持ち物に入る。日給は毎朝払う。');
      const options = s.workers.map((w) => ({
        label: `${w.name} Lv${w.lv}`,
        hint: w.job ? V.ACTIVITIES[w.job].name : '仕事なし',
        run: () => nav('workerDo', w.id),
      }));
      options.push({
        label: '村人を雇う',
        disabled: s.workers.length >= game.maxWorkers() ? '空きがない' : null,
        run: () => nav('hire'),
      });
      return { title: '村人', lines, options };
    },

    workerDo(workerId) {
      const w = game.s.workers.find((x) => x.id === workerId);
      if (!w) return { title: '村人', lines: ['もういない。'], options: [] };
      const options = Object.entries(V.ACTIVITIES).map(([job, a]) => ({
        label: `${a.name}（${V.LOCATIONS[a.location].name}）${w.job === job ? ' ←今' : ''}`,
        disabled: game.jobBlocker(job),
        run: act(() => game.assign(w.id, job)),
      }));
      options.push({ label: '休ませる', run: act(() => game.assign(w.id, null)) });
      options.push({ label: '解雇する', run: actBack(() => game.fire(w.id)) });
      return {
        title: `${w.name}（Lv${w.lv}・日給${w.wage}G）`,
        lines: ['道具は、あなたが持っている一番良い物を村人も使う。'],
        options,
      };
    },

    hire() {
      const options = game.s.candidates.map((c, i) => ({
        label: `${c.name} Lv${c.lv}`,
        hint: `日給${c.wage}G`,
        disabled: game.s.money < c.wage ? 'お金が足りない' : null,
        run: actBack(() => game.hire(i)),
      }));
      return {
        title: '誰を雇う？',
        lines: ['雇うとその日の日給をすぐに払う。候補は毎朝入れ替わる。', ...(options.length ? [] : ['今日は候補がいない。'])],
        options,
      };
    },

    settings() {
      return {
        title: '設定',
        lines: ['ゲームは行動のたびに自動でセーブされる。'],
        options: [{ label: '最初からやり直す', run: () => nav('confirmReset') }],
      };
    },

    confirmReset() {
      return {
        title: '本当にやり直す？',
        lines: ['今のセーブデータは消える。'],
        options: [
          {
            label: 'やり直す',
            run: () => {
              V.clearSave();
              game = V.Game.newGame();
              V.save(game);
              stack = [{ name: 'main' }];
              render();
            },
          },
        ],
      };
    },
  };

  function fmtOut(out) {
    return Object.entries(out)
      .map(([id, n]) => (n > 1 ? `${name(id)} x${n}` : name(id)))
      .join('、');
  }

  // --- 描画 ---

  let currentOptions = []; // 番号 → 実行関数（キーボード用）

  function renderStatus() {
    const s = game.s;
    $('date').textContent = `${game.dateLabel()}　${V.fmtHour(s.hour)}`;
    $('place').textContent = V.LOCATIONS[s.location].name;
    $('money').textContent = `${s.money}G`;
    $('stamina-text').textContent = `${s.stamina}/${s.maxStamina}`;
    $('stamina-bar').style.width = `${(100 * s.stamina) / s.maxStamina}%`;
    $('satiety-text').textContent = `${s.satiety}%`;
    $('satiety-bar').style.width = `${s.satiety}%`;
    $('satiety-bar').classList.toggle('low', s.satiety <= 20);
  }

  function renderLog() {
    const el = $('log');
    el.textContent = '';
    for (const entry of game.s.log.slice(-LOG_LINES)) {
      const p = document.createElement('p');
      if (entry.cls) p.className = entry.cls;
      if (entry.cls !== 'day') {
        const t = document.createElement('span');
        t.className = 'time';
        t.textContent = V.fmtHour(entry.hour);
        p.append(t);
      }
      p.append(entry.text);
      el.append(p);
    }
    el.scrollTop = el.scrollHeight;
  }

  function renderMenu() {
    const top = stack[stack.length - 1];
    const screen = SCREENS[top.name](top.arg);
    const all = screen.options || [];
    const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    const paged = all.length > 9;
    if (page >= pages) page = 0;
    const shown = paged ? all.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE) : all;

    $('menu-title').textContent = screen.title + (paged ? `（${page + 1}/${pages}）` : '');
    const lines = $('menu-lines');
    lines.textContent = '';
    for (const text of screen.lines || []) {
      const p = document.createElement('p');
      p.textContent = text;
      lines.append(p);
    }

    const list = $('menu-options');
    list.textContent = '';
    currentOptions = [];
    const addButton = (key, opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = !!opt.disabled;
      const k = document.createElement('span');
      k.className = 'key';
      k.textContent = key;
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = opt.label;
      const hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = opt.disabled || opt.hint || '';
      btn.append(k, label, hint);
      if (!opt.disabled) {
        btn.addEventListener('click', opt.run);
        currentOptions[key] = opt.run;
      }
      list.append(btn);
    };
    shown.forEach((opt, i) => addButton(i + 1, opt));
    if (paged) addButton(9, { label: '次のページ', run: () => { page = (page + 1) % pages; render(); } });
    if (stack.length > 1) addButton(0, { label: '戻る', run: back });
  }

  function render() {
    renderStatus();
    renderLog();
    renderMenu();
  }

  function onKey(e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    let key = null;
    if (/^[0-9]$/.test(e.key)) key = Number(e.key);
    else if (e.key === 'Escape' || e.key === 'Backspace') key = 0;
    if (key === null || !currentOptions[key]) return;
    e.preventDefault();
    currentOptions[key]();
  }

  V.startUI = function () {
    game = V.load() || V.Game.newGame();
    V.save(game);
    document.addEventListener('keydown', onKey);
    render();
  };
})(window.V = window.V || {});
