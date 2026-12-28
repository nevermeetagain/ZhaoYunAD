'use strict';
// 天赋序列配置（2026-12-19 用户需求第 8 条）。
// 六个分支：刀、剑、枪、弓、锤、矛。每个分支从上到下 6 个节点，不能跨级：
//   1 小格 攻击 +2（5 级）
//   2 大格 分支特效（1 级）
//   3 小格 攻速 +5%（5 级）
//   4 小格 攻速 +5%（5 级）
//   5 大格 分支特效（1 级）
//   6 小格 攻速 +5%（5 级）
// 每升一个大段位 +1 技能点（见 meta.talentState）。
// 原需求中「弓-」大格效果为空，这里取工作默认「10% 概率连射（本次伤害翻倍）」，已在 20 文档登记待确认。
// 2026-12-20 用户需求第 9 条：天赋树暂不开放，首页只保留按钮，第二版完成后再开放。
// 2026-12-20 更晚的裁决：按原版《赵云与阿斗》玩法模式执行——原版没有天赋树体系，
//   首页只有「排行榜 / 武器背包」两个入口（见 .example/首页-参考赵云与阿斗.jpg）。
//   因此本轮「取消天赋树体系」：首页不再绘制天赋入口、不进天赋页、不弹暂未开放提示、
//   帮助文案不再提天赋；开局依旧不带天赋。底层配置/存档/战斗代码保留不删，
//   万一以后要恢复，把下面 OPEN 改成 true 即可让入口与逻辑一起回来（界面绘制同步放开）。
var OPEN = false;
var TAB_ORDER = ['dao', 'jian', 'qiang', 'gong', 'chui', 'mao'];

function small(stat, per, name, desc) {
  return { kind: 'small', stat: stat, per: per, max: 5, name: name, desc: desc };
}
function big(effect, name, desc) {
  return { kind: 'big', stat: 'effect', effect: effect, per: 1, max: 1, name: name, desc: desc };
}
function nodes(effect, bigName, bigDesc) {
  var atk = small('atk', 2, '攻击 +2', '本系兵种与武将攻击力 +2（每级）');
  var spd = function () { return small('spd', 5, '攻速 +5%', '本系兵种与武将出手间隔缩短 5%（每级）'); };
  return [atk, big(effect, bigName, bigDesc), spd(), spd(), big(effect, bigName, bigDesc), spd()];
}

var TABS = {
  dao: {
    id: 'dao', name: '刀', char: '刀', weaponCls: 'dao',
    nodes: nodes('slow', '刀意·迟滞', '攻击时造成 1 秒 10% 减速')
  },
  jian: {
    id: 'jian', name: '剑', char: '剑', weaponCls: 'jian',
    nodes: nodes('slow', '剑意·凝滞', '攻击时造成 1 秒 10% 减速')
  },
  qiang: {
    id: 'qiang', name: '枪', char: '枪', weaponCls: 'qiang',
    nodes: nodes('pierce', '枪意·贯阵', '穿透伤害 +10%')
  },
  gong: {
    id: 'gong', name: '弓', char: '弓', weaponCls: 'gong',
    nodes: nodes('doubleShot', '弓意·连珠', '10% 概率连射（本次伤害翻倍）')
  },
  chui: {
    id: 'chui', name: '锤', char: '锤', weaponCls: 'chui',
    nodes: nodes('stun', '锤意·震魂', '50% 概率眩晕目标')
  },
  mao: {
    id: 'mao', name: '矛', char: '矛', weaponCls: 'mao',
    nodes: nodes('trip', '矛意·横卷', '10% 概率使目标周围一片敌人跌倒')
  }
};

module.exports = {
  OPEN: OPEN,
  TAB_ORDER: TAB_ORDER,
  TABS: TABS,
  NODE_COUNT: 6
};
