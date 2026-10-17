// ゲームデータ。新しいアイテム・レシピ・建物・NPC はここに足していく。
(function (V) {
  'use strict';

  V.SEASONS = ['春', '夏', '秋', '冬'];

  V.SKILLS = {
    woodcut: '木こり',
    forage: '採集',
    mining: '採掘',
    hunting: '狩猟',
    craft: '加工',
  };

  V.TOOL_TYPES = { axe: '斧', pick: 'つるはし', bow: '弓' };

  // cat はカテゴリ。季節の相場や店の買い取り対象の判定に使う
  V.ITEMS = {
    wood:         { name: '木材',         price: 3,   cat: 'wood' },
    stone:        { name: '石',           price: 2,   cat: 'mineral' },
    berry:        { name: 'ベリー',       price: 4,   cat: 'food', food: 12 },
    herb:         { name: '薬草',         price: 8,   cat: 'herb' },
    mushroom:     { name: 'キノコ',       price: 7,   cat: 'food', food: 12 },
    meat:         { name: '生肉',         price: 10,  cat: 'food', food: 5 },
    hide:         { name: '毛皮',         price: 14,  cat: 'hide' },
    feather:      { name: '羽根',         price: 5,   cat: 'hide' },
    copper_ore:   { name: '銅鉱石',       price: 8,   cat: 'ore' },
    iron_ore:     { name: '鉄鉱石',       price: 15,  cat: 'ore' },
    silver_ore:   { name: '銀鉱石',       price: 40,  cat: 'ore' },
    crystal:      { name: '水晶',         price: 120, cat: 'gem' },
    plank:        { name: '板材',         price: 8,   cat: 'wood' },
    charcoal:     { name: '木炭',         price: 4,   cat: 'wood' },
    copper_ingot: { name: '銅インゴット', price: 26,  cat: 'metal' },
    iron_ingot:   { name: '鉄インゴット', price: 48,  cat: 'metal' },
    silver_ingot: { name: '銀インゴット', price: 110, cat: 'metal' },
    leather:      { name: '革',           price: 40,  cat: 'hide' },
    cooked_meat:  { name: '焼き肉',       price: 20,  cat: 'food', food: 35 },
    jam:          { name: 'ベリージャム', price: 16,  cat: 'food', food: 25 },
    bread:        { name: 'パン',         price: 5,   cat: 'food', food: 30 },
    potion:       { name: '元気の薬',     price: 45,  cat: 'herb', stamina: 5 },
    stone_axe:    { name: '石の斧',       price: 16,  cat: 'tool', tool: { type: 'axe', tier: 1 } },
    stone_pick:   { name: '石のつるはし', price: 18,  cat: 'tool', tool: { type: 'pick', tier: 1 } },
    bow:          { name: '木の弓',       price: 40,  cat: 'tool', tool: { type: 'bow', tier: 1 } },
    copper_axe:   { name: '銅の斧',       price: 90,  cat: 'tool', tool: { type: 'axe', tier: 2 } },
    copper_pick:  { name: '銅のつるはし', price: 90,  cat: 'tool', tool: { type: 'pick', tier: 2 } },
    composite_bow:{ name: '合成弓',       price: 120, cat: 'tool', tool: { type: 'bow', tier: 2 } },
    iron_axe:     { name: '鉄の斧',       price: 160, cat: 'tool', tool: { type: 'axe', tier: 3 } },
    iron_pick:    { name: '鉄のつるはし', price: 160, cat: 'tool', tool: { type: 'pick', tier: 3 } },
  };

  // 季節ごとの相場倍率 [春, 夏, 秋, 冬]
  V.SEASON_PRICE = {
    food: [1.0, 0.9, 0.9, 1.3],
    wood: [1.0, 0.9, 1.1, 1.3],
    hide: [1.0, 0.9, 1.2, 1.3],
    herb: [0.9, 1.0, 1.1, 1.3],
  };

  // travel: 村からの移動時間
  V.LOCATIONS = {
    village:  { name: '村',   travel: 0, desc: '寂れた辺境の村。広場の井戸は枯れ、家々の半分は空き家だ。' },
    forest:   { name: '森',   travel: 1, desc: '村の北に広がる森。木々の間に木の実や薬草が見える。' },
    mine:     { name: '鉱山', travel: 1, desc: '廃坑になりかけた鉱山。まだ鉱脈は残っている。' },
    hunting:  { name: '狩場', travel: 1, desc: '獣の足跡が続く草原。' },
    mountain: { name: '山奥', travel: 2, desc: '橋の向こうの険しい山。珍しい鉱石が眠っている。', requires: 'bridge' },
  };

  // 採集系の行動。drops の base は道具なし・熟練度 1 での平均獲得数
  // seasons: 採れる季節（省略で通年）、minTier: 必要な道具の段階、chance: 出る確率
  V.ACTIVITIES = {
    chop: {
      name: '木を切る', location: 'forest', hours: 2, stamina: 2, skill: 'woodcut', tool: 'axe', minTier: 0,
      drops: [{ item: 'wood', base: 2 }],
    },
    forage: {
      name: '採集する', location: 'forest', hours: 2, stamina: 1, skill: 'forage',
      drops: [
        { item: 'berry', base: 2, seasons: [0, 1] },
        { item: 'herb', base: 1, seasons: [0, 1, 2] },
        { item: 'mushroom', base: 2, seasons: [2] },
        { item: 'wood', base: 1, seasons: [3] },
      ],
    },
    gather_stone: {
      name: '石を拾う', location: 'mine', hours: 2, stamina: 2, skill: 'mining',
      drops: [{ item: 'stone', base: 2.5 }],
    },
    mine: {
      name: '鉱脈を掘る', location: 'mine', hours: 3, stamina: 3, skill: 'mining', tool: 'pick', minTier: 1,
      drops: [
        { item: 'stone', base: 2 },
        { item: 'copper_ore', base: 1.2 },
        { item: 'iron_ore', base: 0.6, minTier: 2 },
      ],
    },
    hunt: {
      name: '狩りをする', location: 'hunting', hours: 3, stamina: 3, skill: 'hunting', tool: 'bow', minTier: 1,
      drops: [
        { item: 'meat', base: 1.2 },
        { item: 'hide', base: 0.8 },
        { item: 'feather', base: 1, chance: 0.5 },
      ],
    },
    deep_mine: {
      name: '奥の鉱脈を掘る', location: 'mountain', hours: 3, stamina: 4, skill: 'mining', tool: 'pick', minTier: 2,
      drops: [
        { item: 'iron_ore', base: 1.2 },
        { item: 'silver_ore', base: 0.6, minTier: 3 },
        { item: 'crystal', base: 1, chance: 0.12 },
      ],
    },
  };

  // station: 必要な建物（null なら手作業でどこでも村で作れる）
  V.RECIPES = {
    stone_axe:     { in: { wood: 3, stone: 3 }, out: { stone_axe: 1 }, station: null, hours: 1, stamina: 1 },
    stone_pick:    { in: { wood: 3, stone: 4 }, out: { stone_pick: 1 }, station: null, hours: 1, stamina: 1 },
    cooked_meat:   { in: { meat: 1, wood: 1 }, out: { cooked_meat: 1 }, station: null, hours: 1, stamina: 0 },
    jam:           { in: { berry: 3 }, out: { jam: 1 }, station: null, hours: 1, stamina: 0 },
    potion:        { in: { herb: 3, berry: 1 }, out: { potion: 1 }, station: null, hours: 1, stamina: 0 },
    plank:         { in: { wood: 6 }, out: { plank: 3 }, station: 'workshop', hours: 1, stamina: 1 },
    bow:           { in: { plank: 3, wood: 2 }, out: { bow: 1 }, station: 'workshop', hours: 2, stamina: 1 },
    leather:       { in: { hide: 2, herb: 1 }, out: { leather: 1 }, station: 'workshop', hours: 2, stamina: 1 },
    charcoal:      { in: { wood: 3 }, out: { charcoal: 3 }, station: 'furnace', hours: 1, stamina: 0 },
    copper_ingot:  { in: { copper_ore: 2, charcoal: 1 }, out: { copper_ingot: 1 }, station: 'furnace', hours: 1, stamina: 1 },
    iron_ingot:    { in: { iron_ore: 2, charcoal: 2 }, out: { iron_ingot: 1 }, station: 'furnace', hours: 1, stamina: 1 },
    silver_ingot:  { in: { silver_ore: 2, charcoal: 2 }, out: { silver_ingot: 1 }, station: 'furnace', hours: 1, stamina: 1 },
    copper_axe:    { in: { copper_ingot: 3, plank: 1 }, out: { copper_axe: 1 }, station: 'forge', hours: 2, stamina: 2 },
    copper_pick:   { in: { copper_ingot: 3, plank: 1 }, out: { copper_pick: 1 }, station: 'forge', hours: 2, stamina: 2 },
    composite_bow: { in: { plank: 2, leather: 1, copper_ingot: 1 }, out: { composite_bow: 1 }, station: 'forge', hours: 2, stamina: 2 },
    iron_axe:      { in: { iron_ingot: 3, plank: 1 }, out: { iron_axe: 1 }, station: 'forge', hours: 2, stamina: 2 },
    iron_pick:     { in: { iron_ingot: 3, plank: 1 }, out: { iron_pick: 1 }, station: 'forge', hours: 2, stamina: 2 },
  };

  // 村の復興計画。上から順に解放されていく
  V.BUILDINGS = {
    workshop: {
      name: '作業場', cost: { wood: 15, stone: 10 }, money: 20, requires: [],
      desc: '板材・弓・革が作れるようになる。',
    },
    well: {
      name: '井戸の修理', cost: { stone: 20, plank: 6 }, money: 50, requires: ['workshop'],
      desc: '水が戻り、村人が帰ってくる。村人を雇えるようになる（2人まで）。',
    },
    furnace: {
      name: '炉', cost: { stone: 30, plank: 6 }, money: 80, requires: ['workshop'],
      desc: '木炭とインゴットが作れるようになる。',
    },
    forge: {
      name: '鍛冶場', cost: { stone: 20, plank: 10, copper_ingot: 5 }, money: 200, requires: ['furnace'],
      desc: '金属の道具が作れるようになる。鍛冶屋が店を開く。',
    },
    houses: {
      name: '空き家の修繕', cost: { plank: 24, stone: 20 }, money: 150, requires: ['well'],
      desc: '雇える村人が 2 人増える。',
    },
    market: {
      name: '市場', cost: { plank: 30, leather: 4 }, money: 300, requires: ['well'],
      desc: 'どの店でも売値が 1 割上がる。行商人がよく来るようになる。',
    },
    inn: {
      name: '宿屋', cost: { plank: 40, iron_ingot: 5, cooked_meat: 10 }, money: 500, requires: ['houses'],
      desc: '雇える村人が 2 人増える。旅人が増え、食べ物が 2 割高く売れる。',
    },
    bridge: {
      name: '橋の再建', cost: { plank: 50, iron_ingot: 10 }, money: 800, requires: ['forge'],
      desc: '山奥へ行けるようになる。',
    },
    bell: {
      name: '教会の鐘', cost: { silver_ingot: 8, crystal: 2, iron_ingot: 10 }, money: 2000,
      requires: ['bridge', 'inn', 'market'],
      desc: '村の復興の象徴。鐘が鳴れば、人々はこの村が蘇ったことを知るだろう。',
    },
  };
  V.BUILD_HOURS = 4;
  V.BUILD_STAMINA = 3;

  // buyMult: 買い取り倍率、buys: 買い取るカテゴリ（'all' なら全部）、sells: 売っている品
  V.NPCS = {
    general: {
      name: '雑貨屋のマルタ', buyMult: 0.8, buys: 'all', sells: ['bread', 'stone_axe', 'stone_pick'],
      greet: '「いらっしゃい。村にお客なんて久しぶりだよ」',
    },
    smith: {
      name: '鍛冶屋のゴードン', buyMult: 1.15, buys: ['ore', 'metal', 'tool', 'gem'], sells: ['charcoal', 'copper_ingot'],
      requires: 'forge',
      greet: '「鉱石と金属なら、どこよりも高く買うぞ」',
    },
    peddler: {
      name: '行商人のリコ', buyMult: 1.0, buys: 'all', sells: ['potion', 'leather', 'iron_ingot', 'crystal'],
      greet: '「やあ、旅の途中でね。欲しい物があれば高く買うよ」',
    },
  };
  V.PEDDLER_WANT_MULT = 1.6;

  V.WORKER_NAMES = [
    'ハンス', 'ミア', 'トーマス', 'エルザ', 'ルーカス', 'アンナ', 'ペーター', 'クララ',
    'フリッツ', 'リーゼ', 'オットー', 'ハンナ', 'カール', 'ゾフィー', 'ヨハン', 'マリー',
  ];
})(window.V = window.V || {});
