// ロジックのテスト + 画面のランダム操作テスト + bot による進行確認。
(function (N) {
  'use strict';

  const results = [];
  function test(name, fn) {
    try {
      fn();
      results.push(`ok   ${name}`);
    } catch (e) {
      results.push(`FAIL ${name}\n     ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n     ') : e}`);
    }
  }
  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'assertion failed');
  }
  function eq(a, b, msg) {
    if (a !== b) throw new Error(`${msg || ''} expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`);
  }
  const newGame = (seed = 1) => N.Game.newGame(seed);

  // --- データ ---

  test('データの参照先がすべて存在する', () => {
    for (const [rid, r] of Object.entries(N.RECIPES)) {
      for (const id of [...Object.keys(r.in), ...Object.keys(r.out)]) assert(N.ITEMS[id], `${rid}: ${id}`);
      assert(r.station === null || N.FACILITIES[r.station], `${rid}: ${r.station}`);
    }
    for (const [aid, a] of Object.entries(N.ACTIVITIES)) {
      for (const d of a.drops) assert(N.ITEMS[d.item], `${aid}: ${d.item}`);
      assert(!a.needs || N.FACILITIES[a.needs], `${aid}: ${a.needs}`);
    }
    for (const [fid, f] of Object.entries(N.FACILITIES)) {
      for (const id of Object.keys(f.cost)) assert(N.ITEMS[id], `${fid}: ${id}`);
      assert(!f.requires || N.FACILITIES[f.requires], `${fid}: ${f.requires}`);
    }
    for (const c of Object.keys(N.CROPS)) assert(N.ITEMS[c], c);
  });

  // --- ロジック ---

  test('新しいゲームの初期状態', () => {
    const g = newGame();
    eq(g.s.hour, N.DAY_START);
    eq(g.s.plots.length, N.START_PLOTS);
    eq(g.dateLabel(), '1年目 春 1日');
    eq(g.s.board.buy.length, g.boardTarget().buy);
    eq(g.s.board.sell.length, g.boardTarget().sell);
  });

  test('同じ seed なら同じ展開になる', () => {
    const a = newGame(42);
    const b = newGame(42);
    a.doActivity('forage');
    b.doActivity('forage');
    eq(JSON.stringify(a.s), JSON.stringify(b.s));
  });

  test('採集で品が増え、時間が進む', () => {
    const g = newGame();
    assert(g.doActivity('forage'));
    assert(g.count('fiber') > 0, '繊維がない');
    eq(g.s.hour, N.DAY_START + 2);
  });

  test('道具がないと伐採できず、石斧を作るとできる', () => {
    const g = newGame();
    assert(g.activityBlocker('chop'));
    assert(!g.doActivity('chop'));
    Object.assign(g.s.inv, { log: 1, stone: 2, rope: 1 });
    eq(g.craft('stone_axe', 1), 1);
    eq(g.toolTier('axe'), 1);
    assert(g.doActivity('chop'));
    assert(g.count('log') > 0);
  });

  test('良い道具ほど収穫の見込みが増える', () => {
    const g = newGame();
    g.s.inv.stone_pick = 1;
    const low = g.expectedDrops('mine').copper_ore;
    g.s.inv.iron_pick = 1;
    eq(g.expectedDrops('mine').copper_ore, low * 1.5);
  });

  test('日没までに終わらない作業はできない', () => {
    const g = newGame();
    g.s.hour = N.DAY_END - 1;
    assert(g.activityBlocker('forage'));
    assert(!g.doActivity('forage'));
  });

  test('日没に達すると翌朝になり、掲示板が更新される', () => {
    const g = newGame();
    g.s.hour = N.DAY_END - 2;
    g.doActivity('forage');
    eq(g.s.day, 2);
    eq(g.s.hour, N.DAY_START);
    assert(g.s.board.buy.every((p) => p.days >= 1), '期限切れが残っている');
    eq(g.s.board.buy.length, g.boardTarget().buy);
  });

  test('作れるだけ作るは材料と残り時間の少ない方に合わせる', () => {
    const g = newGame();
    g.s.facilities.bench = 1;
    g.s.inv.log = 100;
    eq(g.maxCraftable('plank'), N.DAY_END - N.DAY_START);
    g.s.inv.log = 5;
    eq(g.maxCraftable('plank'), 2);
    eq(g.craft('plank', 10), 2);
    eq(g.count('plank'), 6);
    eq(g.count('log'), 1);
  });

  test('設備がないと加工できない', () => {
    const g = newGame();
    g.s.inv.log = 10;
    assert(g.craftBlocker('plank'));
    eq(g.craft('plank', 1), 0);
  });

  test('設備は前提と材料がそろうと建てられ、材料が減る', () => {
    const g = newGame();
    Object.assign(g.s.inv, { brick: 15, stone: 10 });
    assert(g.buildBlocker('furnace'), '炭窯なしで炉が建った');
    g.s.facilities.kiln = 1;
    g.s.money = N.FACILITIES.furnace.money - 1;
    assert(!g.build('furnace'), '銭が足りないのに建った');
    g.s.money = N.FACILITIES.furnace.money;
    assert(g.build('furnace'));
    eq(g.s.money, 0);
    assert(g.s.facilities.furnace);
    eq(g.count('brick'), 0);
    assert(!g.build('furnace'), '二重に建った');
  });

  test('畑: 植えて育てて収穫する。冬は育たない', () => {
    const g = newGame();
    assert(g.plant(0, 'potato'));
    eq(g.count('potato'), 2);
    assert(!g.harvest(0), 'まだ実っていない');
    for (let i = 0; i < N.CROPS.potato.days; i++) g.endDay();
    assert(g.plotReady(0));
    assert(g.harvest(0));
    assert(g.count('potato') > 2);
    eq(g.s.plots[0].crop, null);

    g.s.day = 3 * N.DAYS_PER_SEASON + 1; // 冬
    assert(g.plantBlocker(1, 'wheat'));
    g.s.plots[1] = { crop: 'wheat', grown: 0, fert: false };
    g.endDay();
    eq(g.s.plots[1].grown, 0);
  });

  test('骨粉は植えるときに 1 つ使い、収穫が 5 割増える', () => {
    const g = newGame();
    g.s.inv.bonemeal = 1;
    g.plant(0, 'wheat', true);
    eq(g.count('bonemeal'), 0);
    assert(g.s.plots[0].fert);
    eq(g.cropYield(g.s.plots[0]), N.CROPS.wheat.yield * 1.5);
    g.plant(1, 'potato', true);
    assert(!g.s.plots[1].fert, '骨粉なしで骨粉扱いになった');
  });

  test('開墾で区画が増え、上限で止まる', () => {
    const g = newGame();
    while (g.s.plots.length < N.MAX_PLOTS) {
      if (g.clearBlocker()) g.endDay();
      else g.clearLand();
    }
    assert(!g.clearLand());
    eq(g.s.plots.length, N.MAX_PLOTS);
  });

  test('納品は全量そろって初めてでき、銭と信用が増える', () => {
    const g = newGame();
    const p = g.s.board.buy[0];
    g.s.inv[p.item] = p.qty - 1;
    assert(!g.deliver(p.id));
    g.s.inv[p.item] = p.qty;
    const money = g.s.money;
    assert(g.deliver(p.id));
    eq(g.s.money, money + p.qty * p.price);
    eq(g.s.credit, 1 + N.ITEMS[p.item].tier);
    eq(g.count(p.item), 0);
    assert(!g.findPost(p.id), '貼り紙が残っている');
  });

  test('売ります出品は銭の分だけ買え、売り切れると消える', () => {
    const g = newGame();
    const p = g.s.board.sell[0];
    g.s.money = p.price * 2;
    const qty = p.qty;
    assert(g.buyFromPost(p.id, 100));
    eq(g.count(p.item) >= Math.min(2, qty), true);
    eq(g.s.money, p.price * 2 - Math.min(2, qty) * p.price);
    g.s.money = 1e6;
    if (g.findPost(p.id)) g.buyFromPost(p.id, 1e6);
    assert(!g.findPost(p.id));
  });

  test('問屋は半値で何でも買う', () => {
    const g = newGame();
    g.s.inv.iron = 3;
    const money = g.s.money;
    assert(g.sellWholesale('iron', 3));
    eq(g.s.money, money + Math.floor(N.ITEMS.iron.price * N.WHOLESALE_RATE * 3));
    assert(!g.sellWholesale('iron', 1));
  });

  test('信用が上がると掲示板の依頼が増える', () => {
    const g = newGame();
    const before = g.boardTarget().buy;
    g.s.credit = N.RANKS[2].credit;
    eq(g.rank(), 2);
    assert(g.boardTarget().buy > before);
    g.endDay();
    eq(g.s.board.buy.length, g.boardTarget().buy);
  });

  test('冬は燃料の買取依頼が出やすい', () => {
    const count = (season) => {
      let fuel = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const g = newGame(seed);
        g.s.day = season * N.DAYS_PER_SEASON + 1;
        g.s.board.buy = [];
        g.fillBoard();
        fuel += g.s.board.buy.filter((p) => N.ITEMS[p.item].cat === 'fuel').length;
      }
      return fuel;
    };
    assert(count(3) > count(1), `冬 ${count(3)} 夏 ${count(1)}`);
  });

  test('ランダムに遊び続けても状態が壊れない', () => {
    const g = newGame(7);
    const items = Object.keys(N.ITEMS);
    const ids = (kind) => g.s.board[kind].map((p) => p.id);
    const actions = [
      () => g.doActivity(g.pick(Object.keys(N.ACTIVITIES))),
      () => g.craft(g.pick(Object.keys(N.RECIPES)), g.randInt(1, 5)),
      () => g.build(g.pick(Object.keys(N.FACILITIES))),
      () => g.plant(g.randInt(0, 9), g.pick(Object.keys(N.CROPS)), g.rand() < 0.5),
      () => g.harvest(g.randInt(0, 9)),
      () => g.clearLand(),
      () => g.deliver(g.pick(ids('buy'))),
      () => g.buyFromPost(g.pick(ids('sell')), g.randInt(1, 20)),
      () => g.sellWholesale(g.pick(items), g.randInt(1, 10)),
      () => g.endDay(),
      () => (g.s.inv[g.pick(items)] = g.randInt(1, 30)), // 材料をばらまいて先の段階も通す
    ];
    for (let i = 0; i < 8000; i++) {
      g.pick(actions)();
      const s = g.s;
      assert(s.money >= 0 && Number.isInteger(s.money), `銭が不正 ${s.money}`);
      assert(s.hour >= N.DAY_START && s.hour < N.DAY_END, `時刻が範囲外 ${s.hour}`);
      assert(Object.values(s.inv).every((n) => n > 0), '持ち物が 0 以下');
      assert(s.board.buy.every((p) => p.qty > 0 && p.price > 0 && p.days > 0), '買います貼り紙が不正');
      assert(s.board.sell.every((p) => p.qty > 0 && p.price > 0 && p.days > 0), '売ります貼り紙が不正');
      assert(s.plots.length <= N.MAX_PLOTS);
    }
  });

  test('セーブを読み込み直しても同じ状態', () => {
    const g = newGame(3);
    g.doActivity('forage');
    const h = N.Game.fromState(JSON.parse(JSON.stringify(g.s)));
    eq(JSON.stringify(h.s), JSON.stringify(g.s));
    h.doActivity('quarry');
  });

  // --- 画面 ---

  test('画面をランダムに操作してもエラーが出ない', () => {
    const errors = [];
    const onError = (e) => errors.push(e.message);
    window.addEventListener('error', onError);
    N.clearSave();
    N.startUI();
    let rng = 12345;
    const next = () => (rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 4000 && !errors.length; i++) {
      if (next() < 0.15) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: String(1 + Math.floor(next() * 6)) }));
        continue;
      }
      const btns = [...document.querySelectorAll('#view button:not(:disabled), #view input')];
      if (btns.length) {
        try {
          btns[Math.floor(next() * btns.length)].click();
        } catch (e) {
          errors.push(e.message);
        }
      }
    }
    N.stopUI();
    window.removeEventListener('error', onError);
    N.clearSave();
    assert(!errors.length, errors[0]);
    assert(document.querySelectorAll('#tabs button').length === 6, 'タブがない');
  });

  // --- bot ---

  const botReport = [];
  test('bot が 120 日以内に設備をすべて建てられる', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = N.runBot(seed);
      const s = r.game.s;
      const order = Object.entries(r.builtOn)
        .sort((a, b) => a[1] - b[1])
        .map(([id, d]) => `${N.FACILITIES[id].name}:${d}`)
        .join(' ');
      botReport.push(
        `seed ${seed}: ${r.doneDay ? r.doneDay + '日目に全設備' : '未完'} | 120日目 ${s.money}文 資産${r.game.worth()} 信用${s.credit} 納品${s.stats.delivered} 畑${s.plots.length}\n         ${order}`,
      );
      assert(r.doneDay, `seed ${seed} が全設備を建てられない`);
    }
  });

  const failed = results.filter((r) => r.startsWith('FAIL')).length;
  const out = [...results, '', '[bot]', ...botReport, '', failed ? `${failed} FAILED` : `ALL ${results.length} PASSED`];
  document.getElementById('out').textContent = out.join('\n');
  document.title = failed ? 'FAIL' : 'PASS';
})(window.N);
