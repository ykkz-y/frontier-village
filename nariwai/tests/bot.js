// バランス確認用の自動プレイヤー。道具と設備を順にそろえ、あとは掲示板の依頼を追う。
// 上手なプレイヤーではないので、人間ならこれより早く進められるはず。
(function (N) {
  'use strict';

  const BLOCKED = 'blocked';
  const GOALS = [
    'stone_axe', 'stone_pick', 'bench', 'kiln', 'furnace', 'anvil', 'trap', 'tannery',
    'mill', 'smokehouse', 'iron_pick', 'iron_axe', 'loom', 'shaft', 'iron_hoe', 'bow',
  ];

  const recipeFor = (item) => Object.keys(N.RECIPES).find((r) => N.RECIPES[r].out[item]);
  const toolFor = (type, tier) =>
    Object.keys(N.ITEMS)
      .filter((id) => N.ITEMS[id].tool && N.ITEMS[id].tool.type === type && N.ITEMS[id].tool.tier >= tier)
      .sort((a, b) => N.ITEMS[a].tool.tier - N.ITEMS[b].tool.tier)[0];

  function activitiesFor(g, item) {
    const found = [];
    for (const [aid, a] of Object.entries(N.ACTIVITIES)) {
      const d = a.drops.find((x) => x.item === item && (!x.seasons || x.seasons.includes(g.seasonIndex)));
      if (!d) continue;
      if (a.needs && !g.s.facilities[a.needs]) continue;
      const ready = !a.tool || g.toolTier(a.tool) >= a.minTier;
      found.push({ aid, a, ready, rate: d.base / a.hours });
    }
    return found.sort((x, y) => y.rate - x.rate);
  }

  function boardOffer(g, item) {
    return g.s.board.sell.find((p) => p.item === item && p.price <= g.s.money);
  }

  // item を qty 個そろえるための次の一手（関数）。そろっていれば null、無理なら BLOCKED
  function plan(g, item, qty, visiting = new Set()) {
    if (g.count(item) >= qty) return null;
    if (visiting.has(item) || visiting.size > 10) return BLOCKED;
    const seen = new Set(visiting).add(item);
    const offer = boardOffer(g, item);
    if (offer && N.ITEMS[item].tool) return () => g.buyFromPost(offer.id, 1);
    const rid = recipeFor(item);
    if (rid) {
      if (!g.recipeAvailable(rid)) return offer ? () => g.buyFromPost(offer.id, qty - g.count(item)) : BLOCKED;
      for (const [inp, n] of Object.entries(N.RECIPES[rid].in)) {
        const a = plan(g, inp, n, seen);
        if (a) return a;
      }
      return () => g.craft(rid, 1) > 0;
    }
    for (const c of activitiesFor(g, item)) {
      if (c.ready) return () => g.doActivity(c.aid);
      const tool = toolFor(c.a.tool, c.a.minTier);
      const a = plan(g, tool, 1, seen);
      if (a !== BLOCKED) return a;
    }
    if (offer) return () => g.buyFromPost(offer.id, qty - g.count(item));
    return BLOCKED;
  }

  function planGoal(g, goal) {
    if (N.ITEMS[goal]) return plan(g, goal, 1);
    if (g.s.facilities[goal]) return null;
    for (const [item, n] of Object.entries(N.FACILITIES[goal].cost)) {
      const a = plan(g, item, n);
      if (a) return a;
    }
    return () => g.build(goal);
  }

  function farm(g) {
    for (let i = 0; i < g.s.plots.length; i++) {
      if (g.plotReady(i)) return g.harvest(i);
    }
    const crop = Object.keys(N.CROPS)
      .filter((c) => g.count(c) >= N.CROPS[c].seed)
      .sort((a, b) => g.count(a) - g.count(b))[0];
    for (let i = 0; crop && i < g.s.plots.length; i++) {
      if (!g.plantBlocker(i, crop)) return g.plant(i, crop, true);
    }
    return false;
  }

  function trade(g) {
    for (const p of g.s.board.buy) if (!g.deliverBlocker(p.id)) return g.deliver(p.id);
    return false;
  }

  function chase(g, state) {
    let post = g.s.board.buy.find((p) => p.id === state.target);
    if (!post) {
      const ranked = [...g.s.board.buy].sort((a, b) => b.qty * b.price - a.qty * a.price);
      post = ranked.find((p) => plan(g, p.item, p.qty) !== BLOCKED);
      state.target = post && post.id;
    }
    if (!post) return false;
    const a = plan(g, post.item, post.qty);
    if (a === BLOCKED || !a) {
      state.target = null;
      return false;
    }
    return a();
  }

  function step(g, state) {
    if (trade(g) || farm(g)) return true;
    if (g.s.plots.length < 4 && !g.clearBlocker() && g.s.day > 5) return g.clearLand();
    const goal = GOALS.find((x) => (N.ITEMS[x] ? !g.count(x) : !g.s.facilities[x]));
    if (goal) {
      const a = planGoal(g, goal);
      if (a && a !== BLOCKED && a()) return true;
    }
    if (chase(g, state)) return true;
    return g.doActivity('forage') || g.doActivity('quarry');
  }

  N.runBot = function (seed, days = 120) {
    const g = N.Game.newGame(seed);
    const builtOn = {};
    const state = { target: null };
    while (g.s.day <= days) {
      const day = g.s.day;
      let steps = 0;
      while (g.s.day === day && steps++ < 200) {
        if (!step(g, state)) break;
        for (const id of Object.keys(g.s.facilities)) builtOn[id] = builtOn[id] || g.s.facilities[id];
      }
      if (g.s.day === day) g.endDay();
    }
    const allBuilt = Object.keys(N.FACILITIES).every((id) => g.s.facilities[id]);
    const doneDay = allBuilt ? Math.max(...Object.values(g.s.facilities)) : null;
    return { game: g, builtOn, doneDay };
  };
})(window.N = window.N || {});
