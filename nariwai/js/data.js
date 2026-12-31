// ゲームデータ。品・作業・加工・設備・作物・掲示板の依頼主はここに足していく。
(function (N) {
  'use strict';

  N.SEASONS = ['春', '夏', '秋', '冬'];

  N.TOOL_TYPES = { axe: '斧', pick: 'つるはし', hunt: '猟具', hoe: '鍬' };

  // price: 基準価格。tier: 掲示板に出てくる段階（信用が上がると高い段階の依頼が増える）
  N.ITEMS = {
    log:        { name: '原木',     price: 2,  tier: 0, cat: 'fuel' },
    bark:       { name: '樹皮',     price: 1,  tier: 1, cat: 'wood' },
    resin:      { name: '樹脂',     price: 5,  tier: 1, cat: 'wood' },
    fiber:      { name: '植物繊維', price: 1,  tier: 0, cat: 'plant' },
    nut:        { name: '木の実',   price: 2,  tier: 0, cat: 'food' },
    herb:       { name: '薬草',     price: 4,  tier: 0, cat: 'plant' },
    stone:      { name: '石',       price: 1,  tier: 0, cat: 'stone' },
    clay:       { name: '粘土',     price: 1,  tier: 0, cat: 'stone' },
    copper_ore: { name: '銅鉱石',   price: 5,  tier: 1, cat: 'ore' },
    iron_ore:   { name: '鉄鉱石',   price: 7,  tier: 1, cat: 'ore' },
    coal:       { name: '石炭',     price: 3,  tier: 1, cat: 'fuel' },
    silver_ore: { name: '銀鉱石',   price: 22, tier: 3, cat: 'ore' },
    meat:       { name: '獣肉',     price: 4,  tier: 0, cat: 'food' },
    rawhide:    { name: '生皮',     price: 6,  tier: 0, cat: 'hide' },
    bone:       { name: '骨',       price: 2,  tier: 0, cat: 'hide' },
    antler:     { name: '鹿角',     price: 15, tier: 2, cat: 'hide' },
    wheat:      { name: '麦',       price: 2,  tier: 0, cat: 'food' },
    potato:     { name: '芋',       price: 2,  tier: 0, cat: 'food' },
    flax:       { name: '亜麻',     price: 3,  tier: 1, cat: 'plant' },

    rope:       { name: '縄',       price: 5,  tier: 0, cat: 'goods' },
    plank:      { name: '板材',     price: 3,  tier: 1, cat: 'wood' },
    charcoal:   { name: '木炭',     price: 2,  tier: 1, cat: 'fuel' },
    brick:      { name: '煉瓦',     price: 3,  tier: 1, cat: 'stone' },
    copper:     { name: '銅',       price: 16, tier: 1, cat: 'metal' },
    iron:       { name: '鉄',       price: 24, tier: 2, cat: 'metal' },
    silver:     { name: '銀',       price: 60, tier: 3, cat: 'metal' },
    nails:      { name: '釘',       price: 3,  tier: 2, cat: 'metal' },
    leather:    { name: '革',       price: 18, tier: 2, cat: 'hide' },
    jerky:      { name: '干し肉',   price: 7,  tier: 1, cat: 'food' },
    flour:      { name: '小麦粉',   price: 6,  tier: 1, cat: 'food' },
    bread:      { name: '黒パン',   price: 5,  tier: 1, cat: 'food' },
    bonemeal:   { name: '骨粉',     price: 6,  tier: 2, cat: 'plant' },
    salve:      { name: '軟膏',     price: 22, tier: 1, cat: 'goods' },
    thread:     { name: '麻糸',     price: 6,  tier: 2, cat: 'cloth' },
    linen:      { name: '麻布',     price: 26, tier: 3, cat: 'cloth' },
    crate:      { name: '木箱',     price: 30, tier: 2, cat: 'goods' },
    bag:        { name: '革袋',     price: 48, tier: 2, cat: 'goods' },
    pot:        { name: '銅鍋',     price: 60, tier: 2, cat: 'goods' },
    silverware: { name: '銀細工',   price: 90, tier: 3, cat: 'goods' },

    stone_axe:  { name: '石斧',         price: 10, tier: 0, cat: 'tool', tool: { type: 'axe', tier: 1 } },
    stone_pick: { name: '石のつるはし', price: 10, tier: 0, cat: 'tool', tool: { type: 'pick', tier: 1 } },
    trap:       { name: '罠',           price: 12, tier: 0, cat: 'tool', tool: { type: 'hunt', tier: 1 } },
    bow:        { name: '弓',           price: 20, tier: 1, cat: 'tool', tool: { type: 'hunt', tier: 2 } },
    iron_axe:   { name: '鉄斧',         price: 60, tier: 2, cat: 'tool', tool: { type: 'axe', tier: 2 } },
    iron_pick:  { name: '鉄のつるはし', price: 80, tier: 2, cat: 'tool', tool: { type: 'pick', tier: 2 } },
    iron_hoe:   { name: '鉄の鍬',       price: 60, tier: 2, cat: 'tool', tool: { type: 'hoe', tier: 1 } },
  };

  // 冬は燃料と食料の買い取りが増え、値も上がる [春, 夏, 秋, 冬]
  N.SEASON_DEMAND = {
    fuel: [1, 0.7, 1.2, 2.2],
    food: [1, 1, 0.9, 1.6],
    hide: [1, 0.8, 1.2, 1.4],
  };

  // drops の base は平均の獲得数。道具が必要段階より 1 上がるごとに 5 割増し
  // seasons: 採れる季節（省略で通年）、needs: 必要な設備
  N.ACTIVITIES = {
    forage: {
      name: '採集', place: '森', hours: 2,
      drops: [
        { item: 'fiber', base: 3 },
        { item: 'log', base: 1 },
        { item: 'herb', base: 1, seasons: [0, 1, 2] },
        { item: 'nut', base: 1, seasons: [1] },
        { item: 'nut', base: 3, seasons: [2] },
        { item: 'resin', base: 0.3 },
      ],
    },
    chop: {
      name: '伐採', place: '森', hours: 3, tool: 'axe', minTier: 1,
      drops: [{ item: 'log', base: 4 }, { item: 'bark', base: 2 }, { item: 'resin', base: 0.4 }],
    },
    quarry: {
      name: '石・粘土取り', place: '河原', hours: 2,
      drops: [{ item: 'stone', base: 3 }, { item: 'clay', base: 2.5 }],
    },
    mine: {
      name: '採掘', place: '鉱山', hours: 4, tool: 'pick', minTier: 1,
      drops: [
        { item: 'stone', base: 2 },
        { item: 'copper_ore', base: 1.5 },
        { item: 'coal', base: 1.5 },
        { item: 'iron_ore', base: 0.8 },
      ],
    },
    deep_mine: {
      name: '深掘り', place: '坑道奥', hours: 5, tool: 'pick', minTier: 2, needs: 'shaft',
      drops: [{ item: 'iron_ore', base: 2.5 }, { item: 'coal', base: 2 }, { item: 'silver_ore', base: 0.5 }],
    },
    trap: {
      name: '罠猟', place: '荒野', hours: 3, tool: 'hunt', minTier: 1,
      drops: [{ item: 'meat', base: 1.5 }, { item: 'rawhide', base: 0.8 }, { item: 'bone', base: 1.2 }],
    },
    bowhunt: {
      name: '弓猟', place: '荒野', hours: 4, tool: 'hunt', minTier: 2,
      drops: [
        { item: 'meat', base: 3 },
        { item: 'rawhide', base: 1.8 },
        { item: 'bone', base: 2 },
        { item: 'antler', base: 0.25 },
      ],
    },
  };

  // station: 必要な設備（null は手作業）。hours は 1 回あたり
  N.RECIPES = {
    rope:       { in: { fiber: 4 }, out: { rope: 1 }, station: null, hours: 1 },
    stone_axe:  { in: { log: 1, stone: 2, rope: 1 }, out: { stone_axe: 1 }, station: null, hours: 1 },
    stone_pick: { in: { log: 1, stone: 3, rope: 1 }, out: { stone_pick: 1 }, station: null, hours: 1 },
    trap:       { in: { log: 2, rope: 2 }, out: { trap: 1 }, station: null, hours: 1 },
    salve:      { in: { herb: 3, resin: 1 }, out: { salve: 1 }, station: null, hours: 1 },
    plank:      { in: { log: 2 }, out: { plank: 3 }, station: 'bench', hours: 1 },
    bow:        { in: { plank: 2, rope: 2 }, out: { bow: 1 }, station: 'bench', hours: 2 },
    crate:      { in: { plank: 4, nails: 4 }, out: { crate: 1 }, station: 'bench', hours: 1 },
    bag:        { in: { leather: 2, rope: 1 }, out: { bag: 1 }, station: 'bench', hours: 2 },
    charcoal:   { in: { log: 3 }, out: { charcoal: 4 }, station: 'kiln', hours: 2 },
    brick:      { in: { clay: 3, charcoal: 1 }, out: { brick: 3 }, station: 'kiln', hours: 2 },
    bread:      { in: { flour: 1, log: 1 }, out: { bread: 3 }, station: 'kiln', hours: 1 },
    copper:     { in: { copper_ore: 2, charcoal: 1 }, out: { copper: 1 }, station: 'furnace', hours: 1 },
    iron:       { in: { iron_ore: 2, coal: 1 }, out: { iron: 1 }, station: 'furnace', hours: 1 },
    silver:     { in: { silver_ore: 2, coal: 1 }, out: { silver: 1 }, station: 'furnace', hours: 1 },
    nails:      { in: { iron: 1 }, out: { nails: 12 }, station: 'anvil', hours: 1 },
    iron_axe:   { in: { iron: 2, plank: 1 }, out: { iron_axe: 1 }, station: 'anvil', hours: 2 },
    iron_pick:  { in: { iron: 3, plank: 1 }, out: { iron_pick: 1 }, station: 'anvil', hours: 2 },
    iron_hoe:   { in: { iron: 2, plank: 1 }, out: { iron_hoe: 1 }, station: 'anvil', hours: 2 },
    pot:        { in: { copper: 3 }, out: { pot: 1 }, station: 'anvil', hours: 2 },
    silverware: { in: { silver: 1 }, out: { silverware: 1 }, station: 'anvil', hours: 2 },
    leather:    { in: { rawhide: 1, bark: 2 }, out: { leather: 1 }, station: 'tannery', hours: 2 },
    jerky:      { in: { meat: 2, log: 1 }, out: { jerky: 2 }, station: 'smokehouse', hours: 1 },
    flour:      { in: { wheat: 4 }, out: { flour: 2 }, station: 'mill', hours: 1 },
    bonemeal:   { in: { bone: 2 }, out: { bonemeal: 1 }, station: 'mill', hours: 1 },
    thread:     { in: { flax: 3 }, out: { thread: 2 }, station: 'loom', hours: 1 },
    linen:      { in: { thread: 3 }, out: { linen: 1 }, station: 'loom', hours: 2 },
  };

  // money: 材料のほかに払う銭（職人の手間賃）
  N.FACILITIES = {
    bench:      { name: '作業台',     cost: { log: 8, stone: 4, rope: 2 }, hours: 4, desc: '板材・弓・木箱・革袋' },
    kiln:       { name: '炭窯',       cost: { stone: 12, clay: 12 }, hours: 6, desc: '木炭・煉瓦・黒パン' },
    furnace:    { name: '炉',         cost: { brick: 15, stone: 10 }, money: 40, hours: 8, requires: 'kiln', desc: '銅・鉄・銀の精錬' },
    anvil:      { name: '金床',       cost: { iron: 4, log: 4 }, money: 80, hours: 4, requires: 'furnace', desc: '鉄の道具・釘・銅鍋・銀細工' },
    tannery:    { name: 'なめし桶',   cost: { plank: 6, rope: 3 }, money: 20, hours: 3, requires: 'bench', desc: '革' },
    smokehouse: { name: '燻製小屋',   cost: { plank: 10, stone: 8 }, money: 30, hours: 6, requires: 'bench', desc: '干し肉' },
    mill:       { name: '石臼',       cost: { stone: 20, log: 4 }, money: 30, hours: 6, desc: '小麦粉・骨粉' },
    loom:       { name: '機織り機',   cost: { plank: 12, rope: 4, nails: 12 }, money: 150, hours: 6, requires: 'anvil', desc: '麻糸・麻布' },
    shaft:      { name: '坑道の補強', cost: { plank: 20, rope: 6, nails: 24 }, money: 250, hours: 8, requires: 'anvil', desc: '深掘りができる' },
  };

  // 種は収穫物そのもの。骨粉をまくと 5 割増し、鍬があると 3 割増し。冬は育たない
  N.CROPS = {
    potato: { seed: 2, days: 4, yield: 8 },
    wheat:  { seed: 2, days: 6, yield: 10 },
    flax:   { seed: 2, days: 7, yield: 8 },
  };
  N.START_PLOTS = 2;
  N.MAX_PLOTS = 8;
  N.CLEAR_HOURS = 5;

  // 掲示板。信用が閾値を超えるとランクが上がり、依頼の数・規模・品の段階が上がる
  N.RANKS = [
    { name: '流れ者', credit: 0 },
    { name: '顔なじみ', credit: 15 },
    { name: '取引先', credit: 45 },
    { name: '大口', credit: 100 },
  ];
  N.BUYERS = ['北の砦', '鉱夫組合', '宿場', '開拓団', '渡し場', '修道院', '街道の番所', '隣村', '鍛冶組合', '仕立屋', '酒場'];
  N.SELLERS = ['行商隊', '流れの猟師', '鉱夫組合', '開拓団', '種屋', '解体屋', '炭焼き', '古道具屋'];
  N.WHOLESALE_RATE = 0.5;
})(window.N = window.N || {});
