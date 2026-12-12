'use strict';
// 兵种与武将表。所有数值都是整数（规则见 docs/02-需求/21-核心循环与对战规则.md）。
// dmg：单次伤害；cd：攻击间隔（逻辑帧，1 帧 = 50 毫秒）；range：射程（毫格，1000 = 1 格）。
// 每升一级，伤害约为上一级的 1.7 倍。
module.exports = {
  TROOP_ORDER: ['dao', 'qiang', 'qi', 'gong'],
  TROOPS: {
    dao:   { char: '刀', attack: 'single', levels: [
      { dmg: 14, cd: 15, range: 1300 }, { dmg: 24, cd: 14, range: 1350 }, { dmg: 41, cd: 13, range: 1400 },
      { dmg: 70, cd: 12, range: 1450 }, { dmg: 119, cd: 11, range: 1500 } ] },
    qiang: { char: '枪', attack: 'pierce', pierce: 3, splash: 900, levels: [
      { dmg: 9, cd: 20, range: 2000 }, { dmg: 15, cd: 19, range: 2050 }, { dmg: 26, cd: 18, range: 2100 },
      { dmg: 44, cd: 17, range: 2150 }, { dmg: 75, cd: 16, range: 2200 } ] },
    qi:    { char: '骑', attack: 'splash', splash: 800, levels: [
      { dmg: 7, cd: 18, range: 1300 }, { dmg: 12, cd: 17, range: 1350 }, { dmg: 20, cd: 16, range: 1400 },
      { dmg: 34, cd: 15, range: 1450 }, { dmg: 58, cd: 14, range: 1500 } ] },
    gong:  { char: '弓', attack: 'single', levels: [
      { dmg: 8, cd: 10, range: 3000 }, { dmg: 14, cd: 10, range: 3050 }, { dmg: 24, cd: 9, range: 3150 },
      { dmg: 40, cd: 9, range: 3250 }, { dmg: 68, cd: 8, range: 3400 } ] }
  },

  // 武将：攻击沿用对应兵种的方式，另带一个技能。skill.kind 为 passive 时没有主动技能。
  HERO_ORDER: ['guanyu', 'zhangfei', 'zhaoyun', 'huangzhong', 'machao', 'liubei'],
  HEROES: {
    guanyu:     { name: '关羽', troop: 'dao',   dmg: 46, cd: 13, range: 1400,
                  skill: { name: '青龙偃月', kind: 'aoe',  every: 160, radius: 1500, mult: 4 } },
    zhangfei:   { name: '张飞', troop: 'qiang', dmg: 20, cd: 18, range: 2100,
                  skill: { name: '燕人咆哮', kind: 'stun', every: 200, radius: 2100, ticks: 30 } },
    zhaoyun:    { name: '赵云', troop: 'qi',    dmg: 28, cd: 16, range: 1400,
                  skill: { name: '七进七出', kind: 'aoe',  every: 180, radius: 2000, mult: 3 } },
    huangzhong: { name: '黄忠', troop: 'gong',  dmg: 30, cd: 9,  range: 3100,
                  skill: { name: '百步穿杨', kind: 'line', every: 140, width: 600, mult: 3, max: 5 } },
    machao:     { name: '马超', troop: 'qi',    dmg: 26, cd: 11, range: 1400,
                  skill: { name: '铁骑',     kind: 'passive' } },
    liubei:     { name: '刘备', troop: 'dao',   dmg: 30, cd: 14, range: 1350,
                  skill: { name: '仁德',     kind: 'gold', every: 120, amount: 6 } }
  }
};
