// 画面。タブごとに DOM を組み立てる関数を持ち、行動のたびに全体を描き直す。
// 新しいタブを足すときは TABS に { key, label, view } を追加する。
(function (N) {
  'use strict';

  const LOG_LINES = 60;
  const $ = (id) => document.getElementById(id);
  const name = (id) => N.ITEMS[id].name;

  let game;
  let tab = 'work';
  let resetArmed = false;
  let useFert = false;

  // --- DOM 部品 ---

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
    return el;
  }

  // 行動を実行してセーブし、描き直す
  function act(fn) {
    return () => {
      fn();
      resetArmed = false;
      N.save(game);
      render();
    };
  }

  function btn(label, fn, blocker, cls) {
    return h('button', { type: 'button', class: cls, disabled: !!blocker, title: blocker || null, onclick: blocker ? null : act(fn) }, label);
  }

  function table(headers, rows, cls) {
    return h(
      'div',
      { class: 'tablewrap' },
      h(
        'table',
        { class: cls },
        h('thead', null, h('tr', null, headers.map((t) => h('th', null, t)))),
        h('tbody', null, rows.map((r) => h('tr', { class: r.cls }, r.cells.map((c) => h('td', { class: c && c.cls }, c && c.node !== undefined ? c.node : c))))),
      ),
    );
  }

  const num = (n) => ({ node: String(n), cls: 'num' });
  const muted = (t) => ({ node: t, cls: 'muted' });

  // 材料を「所持/必要」で並べ、足りない物を目立たせる
  function needList(items, times = 1) {
    return h(
      'span',
      { class: 'needs' },
      Object.entries(items).map(([id, n]) =>
        h('span', { class: game.count(id) >= n * times ? 'ok' : 'short' }, `${name(id)} ${game.count(id)}/${n * times}`),
      ),
    );
  }

  const outList = (out) =>
    Object.entries(out)
      .map(([id, n]) => (n > 1 ? `${name(id)} ×${n}` : name(id)))
      .join('、');

  const section = (title, ...kids) => h('section', { class: 'block' }, h('h2', null, title), ...kids);

  // --- タブ ---

  function workView() {
    const rows = Object.entries(N.ACTIVITIES).map(([id, a]) => {
      const blocker = game.activityBlocker(id);
      const exp = Object.entries(game.expectedDrops(id))
        .map(([item, n]) => `${name(item)} ${n < 1 ? '時々' : '~' + Math.round(n)}`)
        .join('　');
      return {
        cls: blocker ? 'off' : null,
        cells: [a.name, muted(a.place), num(`${a.hours}h`), exp, btn('行う', () => game.doActivity(id), blocker)],
      };
    });
    const tools = Object.entries(N.TOOL_TYPES).map(([t, label]) => {
      const tier = game.toolTier(t);
      const best = Object.keys(game.s.inv).find((id) => N.ITEMS[id].tool && N.ITEMS[id].tool.type === t && N.ITEMS[id].tool.tier === tier);
      return h('span', { class: best ? 'ok' : 'short' }, `${label}: ${best ? name(best) : 'なし'}`);
    });
    return [
      section('作業', table(['作業', '場所', '時間', '見込み', ''], rows)),
      section('道具', h('p', { class: 'needs' }, tools), h('p', { class: 'note' }, '道具は持っているだけで効く。必要な段階より上の道具なら収穫が 5 割増し。')),
      endDayBar(),
    ];
  }

  function endDayBar() {
    return h(
      'div',
      { class: 'endday' },
      h('span', { class: 'muted' }, `日没まで ${game.hoursLeft()}h`),
      btn('今日はここまで', () => game.endDay(), null, 'strong'),
    );
  }

  function craftView() {
    const groups = [[null, '手作業'], ...Object.entries(N.FACILITIES).map(([id, f]) => [id, f.name])];
    const out = [];
    const unbuilt = [];
    for (const [station, label] of groups) {
      const recipes = Object.entries(N.RECIPES).filter(([, r]) => r.station === station);
      if (!recipes.length) continue;
      if (station && !game.s.facilities[station]) {
        unbuilt.push(`${label}（${N.FACILITIES[station].desc}）`);
        continue;
      }
      const rows = recipes.map(([rid, r]) => {
        const blocker = game.craftBlocker(rid);
        const max = game.maxCraftable(rid);
        return {
          cls: blocker ? 'off' : null,
          cells: [
            outList(r.out),
            needList(r.in),
            num(`${r.hours}h`),
            h(
              'span',
              { class: 'btns' },
              btn('×1', () => game.craft(rid, 1), blocker),
              btn('×5', () => game.craft(rid, 5), max < 5 ? blocker || '5回分ない' : null),
              btn(`最大${max}`, () => game.craft(rid, max), blocker),
            ),
          ],
        };
      });
      out.push(section(label, table(['産出', '材料', '1回', ''], rows)));
    }
    if (unbuilt.length) out.push(section('未建設', h('p', { class: 'note' }, unbuilt.join('　/　'))));
    out.push(endDayBar());
    return out;
  }

  function fieldView() {
    const crops = Object.entries(N.CROPS);
    const rows = game.s.plots.map((p, i) => {
      if (!p.crop) {
        return {
          cells: [
            num(i + 1),
            muted('空き'),
            '',
            h('span', { class: 'btns' }, crops.map(([c]) => btn(`${name(c)}を植える`, () => game.plant(i, c, useFert), game.plantBlocker(i, c)))),
          ],
        };
      }
      const c = N.CROPS[p.crop];
      const ready = game.plotReady(i);
      return {
        cls: ready ? 'ready' : null,
        cells: [
          num(i + 1),
          `${name(p.crop)}${p.fert ? '（骨粉）' : ''}`,
          num(ready ? '実った' : `${p.grown}/${c.days}日`),
          ready ? btn('収穫', () => game.harvest(i), game.hoursLeft() < 1 ? '日没' : null, 'strong') : muted(`見込み ~${Math.round(game.cropYield(p))}`),
        ],
      };
    });
    const fert = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: useFert, onchange: (e) => (useFert = e.target.checked) }), ` 骨粉をまく（所持 ${game.count('bonemeal')}）`);
    const info = crops.map(([c, k]) => `${name(c)}: 種${k.seed} → ${k.yield}・${k.days}日`).join('　');
    return [
      section(
        `畑（${game.s.plots.length}/${N.MAX_PLOTS}区画）`,
        table(['区画', '作物', '生育', ''], rows),
        h('div', { class: 'row' }, fert, btn(`開墾する（${N.CLEAR_HOURS}h）`, () => game.clearLand(), game.clearBlocker())),
        h('p', { class: 'note' }, info),
        h('p', { class: 'note' }, '植える・収穫は 1 区画 1h。種は収穫物を使う。冬は育たない。骨粉 5 割増し、鉄の鍬 3 割増し。'),
      ),
      endDayBar(),
    ];
  }

  function boardView() {
    const s = game.s;
    const r = game.rank();
    const next = N.RANKS[r + 1];
    const buyRows = s.board.buy.map((p) => {
      const blocker = game.deliverBlocker(p.id);
      return {
        cls: blocker ? null : 'ready',
        cells: [
          muted(p.client),
          name(p.item),
          num(p.qty),
          num(p.price),
          num(p.qty * p.price),
          num(`${p.days}日`),
          num(game.count(p.item)),
          btn('納品', () => game.deliver(p.id), blocker),
        ],
      };
    });
    const sellRows = s.board.sell.map((p) => {
      const afford = Math.floor(s.money / p.price);
      const short = afford < 1 ? '銭が足りない' : null;
      return {
        cells: [
          muted(p.client),
          name(p.item),
          num(p.qty),
          num(p.price),
          num(`${p.days}日`),
          num(game.count(p.item)),
          h(
            'span',
            { class: 'btns' },
            btn('1', () => game.buyFromPost(p.id, 1), short),
            btn('10', () => game.buyFromPost(p.id, 10), p.qty >= 10 && afford < 10 ? '銭が足りない' : p.qty < 10 ? '残り不足' : null),
            btn('全部', () => game.buyFromPost(p.id, p.qty), afford < p.qty ? '銭が足りない' : null),
          ),
        ],
      };
    });
    return [
      h(
        'p',
        { class: 'rankline' },
        `信用 ${s.credit}　${N.RANKS[r].name}`,
        next ? h('span', { class: 'muted' }, `　次（${next.name}）まで ${next.credit - s.credit}`) : null,
      ),
      section('買います', table(['依頼主', '品', '数', '単価', '計', '期限', '手持ち', ''], buyRows, 'board'), h('p', { class: 'note' }, '全量そろえて納品。期限前に他の者が納めて消えることもある。毎朝貼り替わる。')),
      section('売ります', table(['出品者', '品', '残', '単価', '期限', '手持ち', ''], sellRows, 'board')),
    ];
  }

  function facilityView() {
    const rows = Object.entries(N.FACILITIES).map(([id, f]) => {
      const built = game.s.facilities[id];
      const blocker = game.buildBlocker(id);
      return {
        cls: built ? 'done' : !game.facilityVisible(id) ? 'off' : null,
        cells: [
          f.name,
          muted(f.desc),
          built ? muted('—') : h('span', null, needList(f.cost), f.money ? h('span', { class: game.s.money >= f.money ? 'ok' : 'short' }, `　銭 ${f.money}`) : null),
          num(`${f.hours}h`),
          built ? muted(`${built}日目`) : btn('建てる', () => game.build(id), blocker),
        ],
      };
    });
    return [section('設備', table(['設備', 'できること', '材料', '工期', ''], rows)), endDayBar()];
  }

  function storeView() {
    const s = game.s;
    const ids = Object.keys(N.ITEMS).filter((id) => s.inv[id]);
    const goods = ids.filter((id) => !N.ITEMS[id].tool);
    const tools = ids.filter((id) => N.ITEMS[id].tool);
    const rows = goods.map((id) => {
      const n = game.count(id);
      return {
        cells: [
          name(id),
          num(n),
          num(game.wholesalePrice(id)),
          h(
            'span',
            { class: 'btns' },
            btn('1', () => game.sellWholesale(id, 1)),
            btn('10', () => game.sellWholesale(id, 10), n < 10 ? '10 ない' : null),
            btn(`全部 ${game.wholesaleQuote(id, n)}`, () => game.sellWholesale(id, n)),
          ),
        ],
      };
    });
    const reset = h(
      'button',
      {
        type: 'button',
        class: resetArmed ? 'danger' : null,
        onclick: () => {
          if (!resetArmed) {
            resetArmed = true;
            return render();
          }
          N.clearSave();
          game = N.Game.newGame();
          N.save(game);
          resetArmed = false;
          tab = 'work';
          render();
        },
      },
      resetArmed ? '本当に消す（もう一度押す）' : '最初からやり直す',
    );
    return [
      section(
        '倉庫',
        goods.length ? table(['品', '数', '問屋値', '問屋に売る'], rows) : h('p', { class: 'note' }, '空。'),
        h('p', { class: 'note' }, `問屋は何でも買うが基準価格の${N.WHOLESALE_RATE * 10}掛け。端数は切り捨て。`),
      ),
      section('道具', h('p', null, tools.length ? tools.map(name).join('、') : 'なし')),
      section(
        '記録',
        h('p', null, `総資産 ${game.worth()}文　納品 ${s.stats.delivered}件　売上 ${s.stats.earned}文　${s.day}日目`),
        h('p', { class: 'note' }, '行動のたびにこのブラウザへ自動で保存される。'),
        reset,
      ),
    ];
  }

  const TABS = [
    { key: 'work', label: '作業', view: workView },
    { key: 'craft', label: '加工', view: craftView },
    { key: 'field', label: '畑', view: fieldView },
    { key: 'board', label: '掲示板', view: boardView },
    { key: 'facility', label: '設備', view: facilityView },
    { key: 'store', label: '倉庫', view: storeView },
  ];

  // --- 描画 ---

  function renderBar() {
    const s = game.s;
    $('date').textContent = game.dateLabel();
    $('clock').textContent = N.fmtHour(s.hour);
    $('daylight').style.width = `${(100 * game.hoursLeft()) / (N.DAY_END - N.DAY_START)}%`;
    $('money').textContent = `${s.money.toLocaleString()}文`;
    $('credit').textContent = `${N.RANKS[game.rank()].name} ${s.credit}`;
  }

  function renderTabs() {
    const nav = $('tabs');
    nav.textContent = '';
    TABS.forEach((t, i) => {
      const ready = t.key === 'board' && game.s.board.buy.some((p) => !game.deliverBlocker(p.id));
      nav.append(
        h(
          'button',
          { type: 'button', class: t.key === tab ? 'on' : null, 'aria-pressed': t.key === tab ? 'true' : 'false', onclick: () => switchTab(t.key) },
          h('span', { class: 'key' }, String(i + 1)),
          t.label,
          ready ? h('span', { class: 'dot', title: '納品できる依頼がある' }, '●') : null,
        ),
      );
    });
  }

  function renderView() {
    const view = $('view');
    view.textContent = '';
    view.append(...TABS.find((t) => t.key === tab).view());
  }

  function renderLog() {
    const el = $('log');
    el.textContent = '';
    for (const e of game.s.log.slice(-LOG_LINES)) {
      el.append(
        h('p', { class: e.cls }, e.cls === 'day' ? null : h('span', { class: 'time' }, N.fmtHour(e.hour)), e.text),
      );
    }
    el.scrollTop = el.scrollHeight;
  }

  function render() {
    renderBar();
    renderTabs();
    renderView();
    renderLog();
  }

  function switchTab(key) {
    tab = key;
    resetArmed = false;
    render();
  }

  function onKey(e) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.target.tagName === 'INPUT') return;
    const i = Number(e.key) - 1;
    if (TABS[i]) {
      e.preventDefault();
      switchTab(TABS[i].key);
    }
  }

  N.startUI = function () {
    game = N.load() || N.Game.newGame();
    N.save(game);
    tab = 'work';
    document.addEventListener('keydown', onKey);
    render();
  };
  N.stopUI = function () {
    document.removeEventListener('keydown', onKey);
  };
})(window.N = window.N || {});
