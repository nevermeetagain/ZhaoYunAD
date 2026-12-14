'use strict';
// 兵种、武将、武器。所有数值集中在这里；改了这里所有对局都会变。
// 依据：原版体验视频逐帧 + 玩家截图 + 公开报道。
//   - 5 列 × 10 行、上下各一半、刀弓枪骑四种兵、"斗"（阿斗）在角落、馒头征兵
//   - 武将不是直接抽到，而是抽"赵""云"这样的名字字，按顺序摆在一起才合成
//   - 每位武将有专属武器，武器描述就是技能（龙胆亮银枪、丈八蛇矛、方天画戟来自视频原文）
// 视频里看不清的数值（攻击力、攻速、技能触发次数等）是工作默认，已在文档登记。

// 每秒 20 个逻辑帧（1 帧 = 50 毫秒）
var TROOP_ORDER = ['dao', 'gong', 'qiang', 'qi'];

// 兵种：attack 决定打几个 target
//   single 打一个；line 打同一直线一串（枪）；area 打目标周围一片（骑）
// dmg 单次伤害，cd 攻击间隔（帧），range 射程（毫格，1000 = 1 格）
var TROOPS = {
  dao:   { char: '刀', name: '刀兵', attack: 'single', dmg: 3, cd: 14, range: 1000 },
  gong:  { char: '弓', name: '弓兵', attack: 'single', dmg: 2, cd: 12, range: 3000 },
  qiang: { char: '枪', name: '枪兵', attack: 'line',   dmg: 2, cd: 16, range: 2000, lane: 500 },
  qi:    { char: '骑', name: '骑兵', attack: 'area',   dmg: 3, cd: 20, range: 1500, splash: 700 }
};

// 兵器类别决定武将怎么出手，也决定画什么动作：
//   dao 挥砍  qiang 突刺  mao 长矛横扫  gong 射箭  jian 剑刺
var WEAPONS = {
  longdan:   { name: '龙胆亮银枪', cls: 'qiang', atk: 10, desc: '每次攻击有10%概率召唤飞枪，对所有敌人无差别打击', skill: { every: 8, kind: 'spears', count: 8 } },
  zhangba:   { name: '丈八蛇矛',   cls: 'mao',   atk: 9,  desc: '释放灵蛇拦路攻击敌人；英雄每升一级多一条灵蛇', skill: { every: 6, kind: 'burst', mult: 3 } },
  hutou:     { name: '虎头湛金枪', cls: 'qiang', atk: 10, desc: '每次攻击有概率甩出枪阵，同时刺穿一排敌人', skill: { every: 5, kind: 'spears', count: 5 } },
  qinglong:  { name: '青龙偃月刀', cls: 'dao',   atk: 10, desc: '每几次攻击挥出一记横扫，对一整条线上的敌人造成3倍伤害', skill: { every: 5, kind: 'burst', mult: 3 } },
  fangtian:  { name: '方天画戟',   cls: 'mao',   atk: 10, desc: '每次攻击有概率将敌人挑起扔在地上，造成5倍伤害，并砸倒一片敌人', skill: { every: 7, kind: 'burst', mult: 5 } },
  luori:     { name: '落日弓',     cls: 'gong',  atk: 9,  desc: '蓄力射出一支贯日箭，穿透一整列敌人', skill: { every: 6, kind: 'spears', count: 4 } },
  yitian:    { name: '倚天剑',     cls: 'jian',  atk: 11, desc: '剑锋所至有概率震晕目标', skill: { every: 6, kind: 'stunOne', ticks: 40 } },
  xuanyuan:  { name: '轩辕剑',     cls: 'jian',  atk: 10, desc: '剑气爆发，震晕周围所有敌人', skill: { every: 7, kind: 'stun', radius: 1600, ticks: 40 } },
  zhuge:     { name: '诸葛连弩',   cls: 'gong',  atk: 8,  desc: '一次同时射击两个目标', skill: { every: 4, kind: 'spears', count: 2 } },
  bawang:    { name: '霸王弓',     cls: 'gong',  atk: 11, desc: '拉满弓弦，射出一记双倍伤害的重箭', skill: { every: 5, kind: 'burst', mult: 2 } },
  guding:    { name: '古锭刀',     cls: 'dao',   atk: 8,  desc: '刀锋带火，命中后让敌人持续灼烧', skill: { every: 6, kind: 'burn', ticks: 60 } },
  huxiao:    { name: '虎啸战刀',   cls: 'dao',   atk: 9,  desc: '一刀劈下，砸倒目标周围一片敌人', skill: { every: 6, kind: 'stun', radius: 1200, ticks: 30 } },
  qixing:    { name: '七星刀',     cls: 'dao',   atk: 9,  desc: '连斩两次，第二刀伤害翻倍', skill: { every: 4, kind: 'burst', mult: 2 } },
  santian:   { name: '三尖刀',     cls: 'dao',   atk: 9,  desc: '三尖齐出，同时刺穿三个敌人', skill: { every: 5, kind: 'spears', count: 3 } },
  changdao:  { name: '长刀',       cls: 'dao',   atk: 7,  desc: '普通的长柄刀，攻击稳定', skill: { every: 6, kind: 'burst', mult: 2 } },
  diangang:  { name: '点钢枪',     cls: 'qiang', atk: 9,  desc: '枪尖点钢，刺穿一条线上的敌人', skill: { every: 5, kind: 'spears', count: 3 } },
  lihua:     { name: '梨花枪',     cls: 'qiang', atk: 8,  desc: '枪花一抖，连刺三个敌人', skill: { every: 5, kind: 'spears', count: 3 } },
  gouliang:  { name: '钩镰枪',     cls: 'qiang', atk: 8,  desc: '钩住敌人往回拖，打退一段距离', skill: { every: 6, kind: 'knock', cells: 1200 } },
  daji:      { name: '大戟',       cls: 'mao',   atk: 9,  desc: '大戟横扫，同时打倒一排敌人', skill: { every: 6, kind: 'burst', mult: 2 } },
  shendiao:  { name: '射雕弓',     cls: 'gong',  atk: 8,  desc: '射程极远的强弓', skill: { every: 5, kind: 'burst', mult: 2 } },
  tietai:    { name: '铁胎弓',     cls: 'gong',  atk: 8,  desc: '铁胎硬弓，箭势沉重', skill: { every: 6, kind: 'burst', mult: 2 } },
  shenbi:    { name: '神臂弓',     cls: 'gong',  atk: 9,  desc: '神臂开弓，一支箭穿透一排敌人', skill: { every: 6, kind: 'spears', count: 3 } },
  luoyue:    { name: '落月弓',     cls: 'gong',  atk: 8,  desc: '月落箭出，射程很远', skill: { every: 5, kind: 'burst', mult: 2 } },
  jiao:      { name: '角弓',       cls: 'gong',  atk: 7,  desc: '轻巧的角弓，出手快', skill: { every: 6, kind: 'burst', mult: 2 } },
  changgong: { name: '长弓',       cls: 'gong',  atk: 7,  desc: '射程长的普通长弓', skill: { every: 6, kind: 'burst', mult: 2 } },
  moye:      { name: '莫邪',       cls: 'jian',  atk: 9,  desc: '雌剑出鞘，连刺两个敌人', skill: { every: 5, kind: 'spears', count: 2 } },
  ganjiang:  { name: '干将',       cls: 'jian',  atk: 9,  desc: '雄剑出鞘，重击目标', skill: { every: 5, kind: 'burst', mult: 3 } },
  dugu:      { name: '独孤九剑',   cls: 'jian',  atk: 10, desc: '剑意连绵，同时击中多个敌人', skill: { every: 5, kind: 'spears', count: 4 } },
  longyuan:  { name: '龙渊剑',     cls: 'jian',  atk: 10, desc: '剑气如龙，震晕周围敌人', skill: { every: 6, kind: 'stun', radius: 1400, ticks: 30 } },
  shuanggu:  { name: '双股剑',     cls: 'jian',  atk: 8,  desc: '双剑齐出，攻击两个目标', skill: { every: 5, kind: 'spears', count: 2 } },
  qinggang:  { name: '青釭剑',     cls: 'jian',  atk: 9,  desc: '削铁如泥，暴击目标', skill: { every: 5, kind: 'burst', mult: 2 } },
  qili:      { name: '七里剑',     cls: 'jian',  atk: 8,  desc: '剑光七里，穿透一排敌人', skill: { every: 6, kind: 'spears', count: 3 } },
  langya:    { name: '狼牙棒',     cls: 'dao',   atk: 8,  desc: '重棒砸地，震晕一片敌人', skill: { every: 7, kind: 'stun', radius: 1200, ticks: 30 } },
  tiejili:   { name: '铁蒺藜骨朵', cls: 'dao',   atk: 8,  desc: '骨朵横扫，砸倒一排敌人', skill: { every: 6, kind: 'burst', mult: 2 } }
};

// 武器掉落池：q 是品质档（1~5），atk 在基础值上加 (q-1)
var WEAPON_ORDER = [];
(function () {
  var k;
  for (k in WEAPONS) WEAPON_ORDER.push(k);
})();

// 16 名武将。chars 是名字字，按顺序摆在一起才合成；quality 金/紫决定最高等级。
// weapon 是专属武器；range/attack 从武器类别推出来，这里只写不同的地方。
// 来源：原版截图"我的武将"一栏（赵云/张飞/马超/关羽/黄忠/关平/关兴/张苞/张翼/黄盖/刘备/黄祖/孙尚香/甄宓/貂蝉/马忠）。
var HERO_ORDER = ['zhaoyun', 'zhangfei', 'machao', 'guanyu', 'huangzhong', 'guanping', 'guanxing', 'zhangbao',
                  'zhangyi', 'huanggai', 'liubei', 'huangzu', 'sunshangxiang', 'zhenmi', 'diaochan', 'mazhong'];
var HEROES = {
  zhaoyun:       { name: '赵云', chars: ['赵', '云'], quality: 'gold',   weapon: 'longdan' },
  zhangfei:      { name: '张飞', chars: ['张', '飞'], quality: 'gold',   weapon: 'zhangba' },
  machao:        { name: '马超', chars: ['马', '超'], quality: 'gold',   weapon: 'hutou' },
  guanyu:        { name: '关羽', chars: ['关', '羽'], quality: 'gold',   weapon: 'qinglong' },
  huangzhong:    { name: '黄忠', chars: ['黄', '忠'], quality: 'gold',   weapon: 'luori' },
  guanping:      { name: '关平', chars: ['关', '平'], quality: 'purple', weapon: 'fangtian' },
  guanxing:      { name: '关兴', chars: ['关', '兴'], quality: 'purple', weapon: 'fangtian' },
  zhangbao:      { name: '张苞', chars: ['张', '苞'], quality: 'purple', weapon: 'longdan' },
  zhangyi:       { name: '张翼', chars: ['张', '翼'], quality: 'purple', weapon: 'xuanyuan' },
  huanggai:      { name: '黄盖', chars: ['黄', '盖'], quality: 'purple', weapon: 'xuanyuan' },
  liubei:        { name: '刘备', chars: ['刘', '备'], quality: 'purple', weapon: 'xuanyuan' },
  huangzu:       { name: '黄祖', chars: ['黄', '祖'], quality: 'purple', weapon: 'luori' },
  // 隐藏武将：公告原文"玩家大帝段后通过击杀对应boss解锁"
  sunshangxiang: { name: '孙尚香', chars: ['孙', '尚', '香'], quality: 'gold',   weapon: 'luori', hidden: true },
  zhenmi:        { name: '甄宓', chars: ['甄', '宓'], quality: 'gold',   weapon: 'gong',  hidden: true },
  diaochan:      { name: '貂蝉', chars: ['貂', '蝉'], quality: 'gold',   weapon: 'jian',  hidden: true },
  mazhong:       { name: '马忠', chars: ['马', '忠'], quality: 'purple', weapon: 'gong',  hidden: true }
};
// 没写专属武器的隐藏武将用类别名代替具体武器，这里补一把同类别的基础武器。
HEROES.zhenmi.weapon = 'changgong';
HEROES.diaochan.weapon = 'shuanggu';
HEROES.mazhong.weapon = 'jiao';

// 012345 名字字表（去重）。抽字时按这张表等概率抽；隐藏武将没解锁时把他的字剔掉。
var CHARS = [];
(function () {
  var seen = {}, i, k, cs, c;
  for (i = 0; i < HERO_ORDER.length; i++) {
    cs = HEROES[HERO_ORDER[i]].chars;
    for (k = 0; k < cs.length; k++) {
      c = cs[k];
      if (!seen[c]) { seen[c] = 1; CHARS.push(c); }
    }
  }
})();

// 名字 → 武将 id。两个字、三个字都支持。
var NAMES = {};
(function () {
  var i, h;
  for (i = 0; i < HERO_ORDER.length; i++) {
    h = HEROES[HERO_ORDER[i]];
    NAMES[h.chars.join('')] = HERO_ORDER[i];
  }
})();

function heroBase(id) {
  var h = HEROES[id], w = WEAPONS[h.weapon];
  var range = w.cls === 'gong' ? 3000 : w.cls === 'jian' ? 1200 : w.cls === 'dao' ? 1000 : 2000;
  return { attack: w.cls === 'gong' ? 'single' : w.cls === 'dao' ? 'single' : 'line', range: range, cd: w.cls === 'gong' ? 18 : 15 };
}
// 给每个武将补上攻击方式/射程/攻速，地图、AI、战斗都从这里读。
(function () {
  var i, id, b;
  for (i = 0; i < HERO_ORDER.length; i++) {
    id = HERO_ORDER[i];
    b = heroBase(id);
    HEROES[id].attack = b.attack;
    HEROES[id].range = b.range;
    HEROES[id].cd = b.cd;
  }
})();

// 每升一级的攻击/攻速倍率（千分比）
var LEVEL_MUL = [1000, 1400, 1900, 2400, 3000];
var HERO_MUL = [1000, 1300, 1650, 2000, 2400];

module.exports = {
  TROOP_ORDER: TROOP_ORDER,
  TROOPS: TROOPS,
  WEAPONS: WEAPONS,
  WEAPON_ORDER: WEAPON_ORDER,
  HERO_ORDER: HERO_ORDER,
  HEROES: HEROES,
  CHARS: CHARS,
  NAMES: NAMES,
  levelMul: LEVEL_MUL,
  heroMul: HERO_MUL,
  heroMaxLevel: { gold: 5, purple: 3 },
  heroExpStep: 8,
  burnEvery: 10,
  burnDmg: 1
};
