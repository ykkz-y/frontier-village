// ロジックのテスト + 画面のランダム操作テスト + bot によるクリア確認。
(function (V) {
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
  const newGame = (seed = 1) => V.Game.newGame(seed);

  // --- ロジック ---

  test('新しいゲームの初期状態', () => {
    const g = newGame();
    eq(g.s.day, 1);
    eq(g.s.hour, V.DAY_START);
    eq(g.s.location, 'village');
    eq(g.dateLabel(), '1年目 春 1日');
  });

  test('森で木を切ると木材が増え、時間と体力が減る', () => {
    const g = newGame();
    g.travel('forest');
    const hour = g.s.hour;
    assert(g.doActivity('chop'));
    assert(g.count('wood') > 0, '木材がない');
    eq(g.s.hour, hour + 2);
    eq(g.s.stamina, 8);
  });

  test('その場所にない行動はできない', () => {
    const g = newGame();
    assert(!g.doActivity('chop'));
  });

  test('つるはしがないと鉱脈は掘れない', () => {
    const g = newGame();
    g.travel('mine');
    assert(!g.doActivity('mine'));
    g.addItem('stone_pick', 1);
    assert(g.doActivity('mine'));
  });

  test('良い道具ほど収穫が多い（期待値）', () => {
    const g = newGame();
    const a = V.ACTIVITIES.chop;
    assert(g.expectedDrop(a, a.drops[0], 1, 1) > g.expectedDrop(a, a.drops[0], 0, 1));
  });

  test('季節外の物は採れない', () => {
    const g = newGame();
    const a = V.ACTIVITIES.forage;
    const mushroom = a.drops.find((d) => d.item === 'mushroom');
    eq(g.expectedDrop(a, mushroom, 0, 1), 0, '春にキノコ');
    g.s.day = 21; // 秋
    assert(g.expectedDrop(a, mushroom, 0, 1) > 0, '秋にキノコが出ない');
  });

  test('夜遅くは作業できない', () => {
    const g = newGame();
    g.travel('forest');
    g.s.hour = 23;
    assert(!g.doActivity('chop'));
  });

  test('体力が足りないと作業できない', () => {
    const g = newGame();
    g.travel('forest');
    g.s.stamina = 1;
    assert(!g.doActivity('chop'));
  });

  test('空腹だと体力消費が 1 増える', () => {
    const g = newGame();
    g.s.satiety = 0;
    eq(g.staminaCost(2), 3);
    eq(g.staminaCost(0), 0);
  });

  test('眠ると翌朝になり体力が回復する', () => {
    const g = newGame();
    g.s.stamina = 1;
    g.sleep();
    eq(g.s.day, 2);
    eq(g.s.hour, V.DAY_START);
    eq(g.s.stamina, g.s.maxStamina);
  });

  test('野宿だと体力は半分しか回復しない', () => {
    const g = newGame();
    g.travel('forest');
    g.s.stamina = 0;
    g.sleep();
    eq(g.s.stamina, Math.ceil(g.s.maxStamina / 2));
  });

  test('食べると満腹度が上がる', () => {
    const g = newGame();
    g.s.satiety = 50;
    assert(g.eat('berry'));
    eq(g.s.satiety, 62);
    eq(g.count('berry'), 4);
  });

  test('作業場がないと板材は作れない', () => {
    const g = newGame();
    g.addItem('wood', 6);
    eq(g.craft('plank', 1), 0);
    g.s.buildings.workshop = true;
    eq(g.craft('plank', 1), 1);
    assert(g.count('plank') >= 3);
    eq(g.count('wood'), 0);
  });

  test('手作業のレシピは村ならどこでも作れる', () => {
    const g = newGame();
    g.addItem('wood', 3);
    g.addItem('stone', 3);
    eq(g.craft('stone_axe', 1), 1);
    eq(g.toolTier('axe'), 1);
  });

  test('建設には材料とお金が必要', () => {
    const g = newGame();
    assert(!g.build('workshop'));
    g.addItem('wood', 15);
    g.addItem('stone', 10);
    assert(g.build('workshop'));
    assert(g.s.buildings.workshop);
    eq(g.s.money, 30);
    eq(g.count('wood'), 0);
  });

  test('前提の建物がないと建てられない', () => {
    const g = newGame();
    g.addItem('stone', 99);
    g.addItem('plank', 99);
    g.s.money = 9999;
    assert(!g.canBuild('well'));
  });

  test('鐘を建てると復興達成', () => {
    const g = newGame();
    for (const id of Object.keys(V.BUILDINGS)) if (id !== 'bell') g.s.buildings[id] = true;
    for (const [id, n] of Object.entries(V.BUILDINGS.bell.cost)) g.addItem(id, n);
    g.s.money = 2000;
    assert(g.build('bell'));
    assert(g.s.completed);
  });

  test('売ると相場が下がり、見積もりと実際の額が一致する', () => {
    const g = newGame();
    g.addItem('wood', 20);
    const quote = g.sellQuote('general', 'wood', 20);
    const before = g.s.money;
    assert(g.sell('general', 'wood', 20));
    eq(g.s.money - before, quote);
    assert(g.s.market.wood < 1);
  });

  test('相場は日が経つと戻っていく', () => {
    const g = newGame();
    g.s.market.wood = 0.3;
    for (let i = 0; i < 10; i++) g.updateMarket();
    assert(g.s.market.wood > 0.7, `戻らない: ${g.s.market.wood}`);
  });

  test('鍛冶屋は鍛冶場ができるまでいない、木材は買わない', () => {
    const g = newGame();
    assert(!g.npcPresent('smith'));
    g.s.buildings.forge = true;
    assert(g.npcPresent('smith'));
    assert(!g.npcBuys('smith', 'wood'));
    assert(g.npcBuys('smith', 'iron_ore'));
  });

  test('行商人は欲しい物を高く買う', () => {
    const g = newGame();
    g.s.peddler = { daysLeft: 2, wants: ['hide'] };
    assert(g.sellPrice('peddler', 'hide') > g.sellPrice('general', 'hide'));
  });

  test('買うとお金が減って持ち物が増える', () => {
    const g = newGame();
    const price = g.buyPrice('bread');
    const before = g.count('bread');
    assert(g.buy('general', 'bread', 1));
    eq(g.s.money, 50 - price);
    eq(g.count('bread'), before + 1);
    g.s.money = 0;
    assert(!g.buy('general', 'bread', 1));
  });

  test('村人は休んでいる間も働き、日給は翌朝払う', () => {
    const g = newGame();
    g.s.buildings.well = true;
    g.refreshCandidates();
    g.s.money = 100;
    const wage = g.s.candidates[0].wage;
    assert(g.hire(0));
    const w = g.s.workers[0];
    assert(g.assign(w.id, 'gather_stone'));
    g.s.hour = V.WORK_START;
    g.rest(10);
    assert(g.count('stone') > 0, '石が増えていない');
    const money = g.s.money;
    g.sleep();
    eq(g.s.money, money - wage);
  });

  test('道具がない仕事は村人に任せられない', () => {
    const g = newGame();
    g.s.buildings.well = true;
    g.refreshCandidates();
    g.hire(0);
    assert(!g.assign(g.s.workers[0].id, 'mine'));
    assert(!g.assign(g.s.workers[0].id, 'deep_mine'));
  });

  test('日給が払えないと村人は去る', () => {
    const g = newGame();
    g.s.buildings.well = true;
    g.refreshCandidates();
    g.hire(0);
    g.s.money = 0;
    g.sleep();
    eq(g.s.workers.length, 0);
  });

  test('橋がないと山奥には行けない', () => {
    const g = newGame();
    assert(!g.travel('mountain'));
    g.s.buildings.bridge = true;
    assert(g.travel('mountain'));
  });

  test('季節が巡る', () => {
    const g = newGame();
    g.s.day = 11;
    eq(V.SEASONS[g.seasonIndex], '夏');
    g.s.day = 41;
    eq(g.dateLabel(), '2年目 春 1日');
  });

  test('セーブして読み込むと同じ状態で、乱数も続きから再現する', () => {
    const g = newGame(5);
    g.travel('forest');
    g.doActivity('chop');
    const json = JSON.stringify(g.s);
    const h = V.Game.fromState(JSON.parse(json));
    eq(JSON.stringify(h.s), json);
    eq(g.rand(), h.rand());
  });

  test('古いセーブに新しいアイテムや熟練度がなくても読み込める', () => {
    const g = newGame();
    delete g.s.market.crystal;
    delete g.s.skills.craft;
    const h = V.Game.fromState(JSON.parse(JSON.stringify(g.s)));
    eq(h.s.market.crystal, 1);
    eq(h.s.skills.craft.lv, 1);
  });

  test('ランダムに遊び続けても状態が壊れない', () => {
    const g = newGame(7);
    const npcs = Object.keys(V.NPCS);
    const items = Object.keys(V.ITEMS);
    const actions = [
      () => g.doActivity(g.pick(Object.keys(V.ACTIVITIES))),
      () => g.travel(g.pick(Object.keys(V.LOCATIONS))),
      () => g.craft(g.pick(Object.keys(V.RECIPES)), g.randInt(1, 5)),
      () => g.build(g.pick(Object.keys(V.BUILDINGS))),
      () => g.sell(g.pick(npcs), g.pick(items), g.randInt(1, 10)),
      () => g.buy(g.pick(npcs), g.pick(items), 1),
      () => g.eat(g.pick(items)),
      () => g.rest(g.randInt(1, 3)),
      () => g.sleep(),
      () => g.hire(0),
      () => g.s.workers[0] && g.assign(g.s.workers[0].id, g.pick(Object.keys(V.ACTIVITIES))),
    ];
    for (let i = 0; i < 5000; i++) {
      g.pick(actions)();
      const s = g.s;
      assert(s.money >= 0, 'お金がマイナス');
      assert(s.stamina >= 0 && s.stamina <= s.maxStamina, `体力が範囲外 ${s.stamina}`);
      assert(s.satiety >= 0 && s.satiety <= 100, '満腹度が範囲外');
      assert(s.hour >= V.DAY_START && s.hour <= V.DAY_END, `時刻が範囲外 ${s.hour}`);
      assert(Object.values(s.inv).every((n) => n > 0), '持ち物が 0 以下');
    }
  });

  // --- 画面 ---

  test('画面をランダムに操作してもエラーが出ない', () => {
    const errors = [];
    const onError = (e) => errors.push(e.message);
    window.addEventListener('error', onError);
    V.clearSave();
    V.startUI();
    let rng = 12345;
    const next = () => (rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 4000 && !errors.length; i++) {
      const key = String(Math.floor(next() * 10));
      document.dispatchEvent(new KeyboardEvent('keydown', { key }));
      // 時々ボタンを直接押す
      if (next() < 0.1) {
        const btns = [...document.querySelectorAll('#menu-options button:not(:disabled)')];
        if (btns.length) btns[Math.floor(next() * btns.length)].click();
      }
    }
    window.removeEventListener('error', onError);
    V.clearSave();
    assert(!errors.length, errors[0]);
    assert(document.querySelectorAll('#menu-options button').length > 0, 'メニューが空');
  });

  // --- bot でクリアできるか ---

  const botReport = [];
  test('bot が復興を達成できる', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = V.runBot(seed);
      const order = Object.entries(r.builtOn).map(([id, d]) => `${V.BUILDINGS[id].name}:${d}`).join(' ');
      botReport.push(`seed ${seed}: ${r.completedDay ? r.completedDay + '日目にクリア' : '未クリア'} | ${order}`);
      assert(r.completedDay, `seed ${seed} がクリアできない (day ${r.game.s.day}, money ${r.game.s.money})`);
    }
  });

  const failed = results.filter((r) => r.startsWith('FAIL')).length;
  const out = [...results, '', '[bot]', ...botReport, '', failed ? `${failed} FAILED` : `ALL ${results.length} PASSED`];
  document.getElementById('out').textContent = out.join('\n');
  document.title = failed ? 'FAIL' : 'PASS';
})(window.V);
