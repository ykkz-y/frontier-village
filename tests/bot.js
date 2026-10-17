// バランス確認用の自動プレイヤー。建物を上から順に建てることだけを目指して遊ぶ。
// 上手なプレイヤーではないので、人間ならこれより早くクリアできるはず。
(function (V) {
  'use strict';

  const BLOCKED = 'blocked';
  const BUILD_ORDER = Object.keys(V.BUILDINGS);
  const EARN_TARGETS = ['silver_ingot', 'iron_ingot', 'copper_ingot', 'plank', 'wood'];

  const toolsByType = {};
  for (const [id, it] of Object.entries(V.ITEMS)) {
    if (it.tool) (toolsByType[it.tool.type] = toolsByType[it.tool.type] || []).push({ id, tier: it.tool.tier });
  }
  for (const list of Object.values(toolsByType)) list.sort((a, b) => a.tier - b.tier);

  const recipeFor = (item) => Object.keys(V.RECIPES).find((r) => V.RECIPES[r].out[item]);

  function goTo(g, loc) {
    return g.s.location === loc || g.travel(loc);
  }

  function activityFor(g, item) {
    const found = [];
    for (const [aid, a] of Object.entries(V.ACTIVITIES)) {
      const d = a.drops.find((x) => x.item === item);
      if (!d || !g.locationUnlocked(a.location)) continue;
      if (d.seasons && !d.seasons.includes(g.seasonIndex)) continue;
      const needTier = a.tool ? Math.max(a.minTier || 0, d.minTier || 0) : 0;
      const ready = !a.tool || g.toolTier(a.tool) >= needTier;
      found.push({ aid, a, needTier, ready, rate: (d.base * (d.chance || 1)) / a.hours });
    }
    found.sort((x, y) => y.ready - x.ready || y.rate - x.rate);
    return found[0];
  }

  // item を qty 個そろえるための次の一手。そろっていれば null、無理なら BLOCKED
  function plan(g, item, qty, depth = 0) {
    if (g.count(item) >= qty) return null;
    if (depth > 8) return BLOCKED;
    const rid = recipeFor(item);
    if (rid) {
      if (!g.recipeAvailable(rid)) return BLOCKED;
      for (const [inp, n] of Object.entries(V.RECIPES[rid].in)) {
        const a = plan(g, inp, n, depth + 1);
        if (a) return a;
      }
      return () => goTo(g, 'village') && g.craft(rid, 1) > 0;
    }
    const c = activityFor(g, item);
    if (!c) return BLOCKED;
    if (!c.ready) {
      const tool = toolsByType[c.a.tool].find((t) => t.tier >= c.needTier);
      return plan(g, tool.id, 1, depth + 1);
    }
    return () => goTo(g, c.a.location) && g.doActivity(c.aid);
  }

  function bestBuyer(g, id) {
    let best = null;
    for (const npc of Object.keys(V.NPCS)) {
      if (!g.npcPresent(npc) || !g.npcBuys(npc, id)) continue;
      if (!best || g.sellPrice(npc, id) > g.sellPrice(best, id)) best = npc;
    }
    return best;
  }

  function surplus(g, reserve) {
    return Object.keys(g.s.inv)
      .filter((id) => !V.ITEMS[id].tool)
      .map((id) => [id, g.count(id) - (reserve[id] || 0) - (V.ITEMS[id].food ? 3 : 0)])
      .filter(([, n]) => n > 0);
  }

  function earn(g, reserve) {
    const extra = surplus(g, reserve);
    const value = extra.reduce((sum, [id, n]) => sum + V.ITEMS[id].price * n, 0);
    if (g.s.location === 'village' && extra.length) {
      const [id, n] = extra[0];
      return g.sell(bestBuyer(g, id), id, n);
    }
    if (value >= 80) return goTo(g, 'village');
    for (const target of EARN_TARGETS) {
      const a = plan(g, target, g.count(target) + 1 + (reserve[target] || 0));
      if (a && a !== BLOCKED) return a();
    }
    return false;
  }

  function manageWorkers(g) {
    const s = g.s;
    if (!s.buildings.well) return;
    if (s.workers.length < g.maxWorkers() && s.candidates.length && s.money > 150) g.hire(0);
    const jobs = ['mine', 'chop', 'gather_stone', 'forage'].filter((j) => !g.jobBlocker(j));
    s.workers.forEach((w, i) => {
      if (!w.job || g.jobBlocker(w.job)) g.assign(w.id, jobs[i % jobs.length]);
    });
  }

  function step(g) {
    const s = g.s;
    manageWorkers(g);
    if (s.satiety < 35) {
      const food = Object.keys(s.inv)
        .filter((id) => V.ITEMS[id].food)
        .sort((a, b) => V.ITEMS[b].food - V.ITEMS[a].food)[0];
      if (food) return g.eat(food);
      if (s.location === 'village' && s.money >= g.buyPrice('bread') * 2) return g.buy('general', 'bread', 2);
      for (const wild of ['berry', 'mushroom']) {
        const a = plan(g, wild, 1);
        if (a && a !== BLOCKED) return a();
      }
    }
    const goal = BUILD_ORDER.find((id) => !s.buildings[id]);
    if (!goal) return 'done';
    const b = V.BUILDINGS[goal];
    let blocked = false;
    for (const [item, n] of Object.entries(b.cost)) {
      const a = plan(g, item, n);
      if (a === BLOCKED) blocked = true;
      else if (a) return a();
    }
    if (!blocked && s.money >= b.money) return goTo(g, 'village') && g.build(goal);
    return earn(g, b.cost);
  }

  function endDay(g) {
    if (g.s.location !== 'village' && g.s.hour + g.travelCost('village') <= V.DAY_END) g.travel('village');
    g.sleep();
  }

  V.runBot = function (seed, maxDays = 400) {
    const g = V.Game.newGame(seed);
    const builtOn = {};
    while (g.s.day <= maxDays && !g.s.completed) {
      let steps = 0;
      const day = g.s.day;
      while (g.s.day === day && steps++ < 300) {
        if (g.s.hour >= 22) break;
        const r = step(g);
        if (r === 'done') break;
        if (!r && !(g.s.hour + 3 <= 20 && g.s.stamina < 3 && g.rest(3))) break;
        for (const id of BUILD_ORDER) if (g.s.buildings[id] && !builtOn[id]) builtOn[id] = g.s.day;
      }
      if (g.s.day === day) endDay(g);
    }
    return { completedDay: g.s.completed ? g.s.day : null, builtOn, game: g };
  };
})(window.V = window.V || {});
