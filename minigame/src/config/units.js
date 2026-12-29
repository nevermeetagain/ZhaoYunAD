'use strict';
// 兵种、武将、武器。所有数值集中在这里；改了这里所有对局都会变。
// 依据：原版体验视频逐帧 + 玩家截图 + 公开报道。
//   - 8 列 × 10 行、上下各一半、刀弓枪锤矛骑六种兵、"斗"（阿斗）在角落、馒头征兵
//   - 武将不是直接抽到，而是抽"赵""云"这样的名字字，按顺序摆在一起才合成
//   - 武将可以换装武器；武器描述就是技能（2026-12-26 实机视频：原版武将不绑定唯一武器）
// 视频里看不清的数值（攻击力、攻速、技能触发次数等）是工作默认，已在文档登记。
//
// 2026-12-26 用户拍板（77 号文档第 12 节）：未设计 13 将按 v3 落地——
//   ① 武器表对齐原版武器库 41 件（原文见 .workbuddy/shots/v1226-frames/原版武器库抄录）；视频没点开的标 src:'wd'（工作默认）；
//   ② 升级经验 10×N；③ 武将按档位用每级攻击间隔表（只给这 13 位用）；④ 锤系武将攻击力 ×2；
//   ⑤ 最高 3 级的武将没有专属武器，默认拿兵种武器，可在同类里换装；⑥ 马忠正式进名单。
// 五虎 + 刘备 6 位保持已确认方案不动（第 7 条裁决）：他们的攻击间隔仍走小兵倍率表，武器被动/技能也不动。

// 每秒 20 个逻辑帧（1 帧 = 50 毫秒）
// 2026-12-21 用户第 2 条：恢复"骑"兵种（原版 frame-63/64 征兵栏实测有"骑"字牌）。
// 六兵种并存：骑 + 刀 + 弓 + 枪 + 锤 + 矛；锤/矛不删，仍保留上一版裁决。
// 2026-12-27 用户裁决新增第 7 个基础兵种「弩」（WORK-DEFAULT：只出现在玩家侧，电脑暂不征兵，见 WD-N13）。
var TROOP_ORDER = ['dao', 'gong', 'qiang', 'chui', 'mao', 'qi', 'nu'];

// 兵种：attack 决定打几个 target
//   single 打一个；line 打同一直线一串（枪/矛）
// dmg 单次伤害，cd 攻击间隔（帧），range 射程（毫格，1000 = 1 格）
// 2026-12-28 审查 C2（重点参考原版）：
//   原版 13 号：刀「单体、攻击最高」；骑「1.5 格范围且攻击较弱」。
//   调整：刀单次伤害提到最高（6）；骑改成范围攻击（area，溅射 1 格）且单次伤害降到 2（低于刀/锤/枪）。
//   骑兵射程仍按 2026-12-26 裁决 1.5 格（1500 毫格，WD-133）；锤/矛/弩保留原有定位。
var TROOPS = {
  dao:   { char: '刀', name: '刀兵', attack: 'single', dmg: 6, cd: 14, range: 1000 },
  gong:  { char: '弓', name: '弓兵', attack: 'single', dmg: 2, cd: 12, range: 3000 },
  qiang: { char: '枪', name: '枪兵', attack: 'line',   dmg: 2, cd: 16, range: 2000, lane: 500 },
  chui:  { char: '锤', name: '锤兵', attack: 'single', dmg: 5, cd: 20, range: 1000 },
  mao:   { char: '矛', name: '矛兵', attack: 'line',   dmg: 2, cd: 18, range: 2000, lane: 500 },
  qi:    { char: '骑', name: '骑兵', attack: 'area',   dmg: 2, cd: 15, range: 1500, splash: 1000 },
  // 2026-12-27 用户裁决：弩兵。优先打同行/同列四条正向直线（不限格数，core/battle.js 的 nu 分支专门判定）；
  // 2026-12-28 用户实测反馈“没看到弩攻击”：原规则要求格心严格对齐，巨鹿开局 6 个白格只有 col4 两格能打到人，
  //   其余位置永远空站。改为“直线优先 + 近程补射”：没有直线目标时，对 3 格（3000 毫格）内最靠前的敌人平射 1 箭。
  // 形态完全由装备决定（用户原话「轻弩和重弩的区别就在于他们的装备区别」）：
  //   不带武器 / 带 nuKind:'light'（诸葛连弩）＝轻弩：基础伤害 4、间隔 18 帧、只打直线上最靠前的 1 名；
  //   带 nuKind:'heavy'（弩车）＝重弩：基础伤害 3、间隔 24 帧、由近到远最多 3 名、每人击退 2000 毫格（2 格）。
  nu:    { char: '弩', name: '弩兵', attack: 'nu', dmg: 4, cd: 18, range: 3000,
           heavy: { dmg: 3, cd: 24, pierce: 3, knock: 2000 } }
};

// 兵器类别决定武将怎么出手，也决定画什么动作，同时对应天赋序列六分支：
//   dao 刀  jian 剑  qiang 枪  gong 弓  chui 锤  mao 矛（戟归 mao 系，见 WD-112）
//
// 武器字段：
//   atk 攻击力（原版武器库数值；小兵装上后加在兵种底攻上，武将乘等级倍率）
//   owner 专属武将；bonus 只对专属武将生效的加成（原版写"专属：X"，加成数字为工作默认）
//   skill 武器技能。两种触发：带 every = 每 N 次普攻；带 chance / firstHit / onKill = 按条件触发
//   passive 不出手的持续效果（射程、攻速、击杀加成等）
//   src 'wd' = 原版视频里没点开 / 没写数字，整条按工作默认落地（用户 2026-12-26 第 3 条裁决）
var WEAPONS = {
  // ===== 已确认 6 位（五虎 + 刘备）的武器：本人用的数值、被动、技能都不动 =====
  // 只把"别的单位拿这把武器"时的武器技能改成原版原文；6 位本人由 HERO_SKILLS 覆盖，且 wproc:false 不触发武器技能。
  longdan:   { name: '龙胆亮银枪', cls: 'qiang', atk: 10, look: 'silverSpear', tone: '#dfe6ee', owner: 'zhaoyun',
               short: '每次攻击 10% 概率召唤飞枪，每个敌人受 60% 攻击力伤害；赵云专属：每击杀 6 名敌人触发「枪出如龙」',
               desc: '每次攻击有10%概率召唤飞枪，对所有敌人无差别打击（其他武将装备时：每个敌人各受 60% 攻击力伤害）；专属：赵云——沿用已确认的「枪出如龙」（每击杀 6 名敌人触发，工作默认WD-126）',
               skill: { kind: 'feiqiang', chance: 10, pct: 60 },
               passive: { kind: 'qiangchurulong', kills: 6, mult: 2, burnPct: 5, burnSec: 5, burnTickTicks: 20 } },
  // 2026-12-24 用户裁决：张飞专武——直击要害伤害 +50%；张飞满 5 级后阿斗危急召唤雷蛇清场（每局一次）
  zhangba:   { name: '丈八蛇矛',   cls: 'mao',   atk: 9,  look: 'shemo', tone: '#7a9a6a', owner: 'zhangfei',
               short: '攻击伤害 +50%；张飞专属：满 5 级后，阿斗危急时召唤雷蛇毁灭全场敌人（每局 1 次）',
               desc: '初始释放一条灵蛇拦路攻击敌人，英雄每升一级，会释放一条新的灵蛇（原版原文，本作未采用）；专属：张飞——攻击直击要害，造成伤害提升50%；张飞满5级后，阿斗危急时召唤雷蛇毁灭路径上所有敌人（每局仅限一次）',
               skill: { every: 6, kind: 'burst', mult: 3 },
               passive: { kind: 'zhangba', dmgPct: 50, lv5Thunder: true, dangerHearts: 1 } },
  // 2026-12-22 一手图鉴（原版体验视频 32.5s）实测攻击力 6，不是旧工作默认 10
  hutou:     { name: '虎头湛金枪', cls: 'qiang', atk: 6,  look: 'goldSpear', tone: '#f2c23e', owner: 'machao',
               short: '首击 20% 概率戳出 3 个枪阵：共 300% 攻击力并眩晕 0.5 秒；马超专属：每 8 次命中召唤枪阵阻拦敌人 5 秒',
               desc: '首次攻击某个单位时，20%几率从地下戳出3个枪阵（其他武将装备时：共 300% 攻击力伤害并眩晕 0.5 秒）；专属：马超——沿用已确认的「拒敌枪阵」',
               skill: { kind: 'hutou', firstHit: true, chance: 20, pct: 300, ticks: 10 },
               passive: { kind: 'judi', every: 8, count: 3, ticks: 100, ahead: 1000 } },
  // 2026-12-24 用户裁决：关羽专武——击杀进入「单骑」攻速攻击 +15%（可叠时长）；技能令小兵僵直、「关」字取将
  qinglong:  { name: '青龙偃月刀', cls: 'dao',   atk: 10, look: 'qinglong', tone: '#4f8a5b', owner: 'guanyu',
               short: '击杀敌人进入「单骑」：攻击与攻速 +15%，持续 5 秒，每多杀 1 名 +5 秒（最长 15 秒）',
               desc: '武将每斩杀一个敌人，会释放数团刀气无差别攻击所有敌人（原版原文，本作未采用）；专属：关羽——每击杀1名敌人进入「单骑」：攻击与攻速提升15%，持续5秒（每多杀1名+5秒）；技能令敌方小兵僵直，「关」字取将',
               skill: { every: 6, kind: 'burst', mult: 3 },
               passive: { kind: 'danqi', pct: 15, ticks: 100, maxTicks: 300 } },
  // 2026-12-22 一手图鉴（原版体验视频 37.5s）实测攻击力 6，不是旧工作默认 9
  // 2026-12-25 用户确认 74 号方案落地：被动「落日」距离越远伤害越高（普攻与贯日箭同吃）；
  // 专武「贯日箭」每 6 次有命中普攻独立充能，横或竖宽 1 格、射程 3000、200%攻击力×攻速 + 落日加成。
  luori:     { name: '落日弓',     cls: 'gong',  atk: 6,  look: 'luoriBow', tone: '#f2a03a', owner: 'huangzhong',
               short: '目标越远伤害越高：每远 1 格 +5%，最高 +50%；黄忠专属：每 6 次命中充能 1 支贯日箭',
               desc: '攻击距离翻倍，且攻击距离越远，伤害越高（原版原文）；专属：黄忠——按 74 号已确认方案：每远 1 格伤害 +5%、封顶 50%；每 6 次命中充能一支贯日箭',
               skill: { every: 6, kind: 'spears', count: 4 },
               passive: { kind: 'luori', step: 1000, perStep: 5, cap: 50 },
               weaponSkill: { every: 6, kind: 'guanjian', pct: 200, range: 3000, width: 1000 } },
  // 轩辕剑：原版视频里没点开（金 3/5）；刘备沿用已确认的「仁德」，其他武将装备时沿用旧配置
  xuanyuan:  { name: '轩辕剑',     cls: 'jian',  atk: 10, look: 'xuanyuan', tone: '#f2cf6a', owner: 'liubei', src: 'wd',
               short: '每 7 次攻击震晕周围 1.6 格内敌人 2 秒',
               desc: '剑气爆发，震晕周围所有敌人（工作默认：原版未点开；每攻击 7 次触发，震晕自身周围 1.6 格敌人 2 秒）；专属：刘备——沿用已确认的「仁德」',
               skill: { every: 7, kind: 'stun', radius: 1600, ticks: 40 } },

  // ===== 13 将的 6 件专属武器（原版原文 + 专属加成；加成数字为工作默认）=====
  fangtian:  { name: '方天画戟',   cls: 'mao',   atk: 10, look: 'halberd', tone: '#f2c23e', owner: 'lvbu',
               short: '攻击时 25% 概率将敌人挑起砸地：造成 5 倍伤害，落点 1 格内敌人砸倒 0.5 秒；吕布专属：几率 35%，被挑起的敌人也砸倒',
               desc: '每次攻击有概率将敌人挑起扔在地上，造成5倍伤害，并砸倒一片敌人（原版原文：触发 25%、落点周围 1 格眩晕 0.5 秒为工作默认）；专属：吕布——触发几率 35%，被挑起的敌人必定砸倒',
               skill: { kind: 'tiaoshuai', chance: 25, mult: 4, radius: 1000, ticks: 10 },
               bonus: { chance: 35, selfTrip: true } },
  // 2026-12-27 用户裁决：典韦的武器是锤（圆形锤头），不是狼牙棒——显示名改「铁锤」；
  // 原版武器库列表里这件叫「狼牙棒」（见 77 号文档 2.3 节），名称差异在 desc 里注明，便于追溯。
  langya:    { name: '铁锤',       cls: 'chui',  atk: 4,  look: 'chui', tone: '#8a6a3a', owner: 'dianwei',
               short: '攻击时 10% 概率狼嚎：周围 1.5 格友军攻速 +20%，持续 10 秒；典韦专属：几率 20%，攻速与攻击力各 +20%，自己也享受',
               desc: '每次攻击有10%概率狼嚎，提升周围单位20%攻速，持续10秒（原版原文：范围 1.5 格为工作默认）；专属：典韦——狼嚎几率 20%，加成改为攻速与攻击力各 +20%，典韦自己也享受（原版武器库列表里这件名为「狼牙棒」，按用户裁决显示为「铁锤」、画成圆形锤头）',
               skill: { kind: 'langhao', chance: 10, radius: 1500, spd: 20, atk: 0, ticks: 200 },
               bonus: { chance: 20, atk: 20, self: true } },
  gouliang:  { name: '钩镰枪',     cls: 'qiang', atk: 4,  look: 'hookSpear', tone: '#c7a35a', owner: 'zhangliao',
               short: '首次攻击某敌人时 20% 概率钩倒：眩晕 1 秒（将/Boss 0.5 秒）；张辽专属：几率 40%，并往回拖 0.5 格',
               desc: '首次攻击某个单位时，20%几率使之跌倒（原版原文：跌倒 = 眩晕 1 秒、将/Boss 0.5 秒为工作默认）；专属：张辽——几率 40%，跌倒同时被钩镰往回拖 0.5 格',
               skill: { kind: 'gouliao', firstHit: true, chance: 20, ticks: 20, bossTicks: 10 },
               bonus: { chance: 40, pull: 500 } },
  shuanggu:  { name: '双股剑',     cls: 'jian',  atk: 6,  look: 'jian', tone: '#e8d8b0', owner: 'lvmeng',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）；吕蒙专属：君子剑与小人剑必定同时触发',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；两式数字为工作默认：君子剑＝目标及周围 1 格各 100% 攻击力，小人剑＝目标 200% 攻击力并减速 30% 持续 2 秒）；专属：吕蒙——双剑合璧，君子剑与小人剑必定同时触发',
               skill: { every: 10, kind: 'swordart' },
               bonus: { both: true } },
  lihua:     { name: '梨花枪',     cls: 'qiang', atk: 6,  look: 'pearSpear', tone: '#e8e6df', owner: 'lidian',
               short: '击杀敌人后飞出 8 朵梨花：随机打 8 个敌人，每朵 50% 攻击力；李典专属：追踪最靠前 8 名，每朵 80% 攻击力',
               desc: '每击杀一个敌人，飞出8朵旋转的梨花随机打击8个敌人（原版原文；每朵 50% 攻击力为工作默认，不足 8 个时多余梨花消散）；专属：李典——梨花改为追踪最靠前的 8 名敌人，每朵 80% 攻击力伤害',
               skill: { kind: 'lihua', onKill: true, count: 8, pct: 50 },
               bonus: { pct: 80, front: true } },
  qinggang:  { name: '青釭剑',     cls: 'jian',  atk: 7,  look: 'jian', tone: '#a9d6e6', owner: 'huanggai',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）；黄盖专属：必定触发小人剑，伤害 400%',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；数字为工作默认，见双股剑）；专属：黄盖——必定触发小人剑，伤害翻倍（400% 攻击力）',
               skill: { every: 10, kind: 'swordart' },
               bonus: { mode: 'xiaoren', pct: 400 } },

  // ===== 枪 / 戟 / 锤 =====
  daji:      { name: '大戟',       cls: 'mao',   atk: 4,  look: 'halberd', tone: '#c96a3a',
               short: '攻击距离 +1 格',
               desc: '攻击距离+1（原版原文：戟 2 格 → 3 格）', passive: { kind: 'rangeBonus', range: 1000 } },
  tiejili:   { name: '铁蒺藜骨朵', cls: 'chui',  atk: 5,  look: 'chui', tone: '#6a6a70',
               short: '10% 概率眩晕目标 0.8 秒（将/Boss 0.4 秒）',
               desc: '有10%概率造成晕眩（原版原文：晕眩 0.8 秒、将/Boss 0.4 秒为工作默认）',
               skill: { kind: 'stunOne', chance: 10, ticks: 16, bossTicks: 8 } },
  diangang:  { name: '点钢枪',     cls: 'qiang', atk: 5,  look: 'ironSpear', tone: '#9aa7ad',
               short: '击杀敌人后攻速 +50%，持续 2 秒（不叠加）',
               desc: '每击杀一个敌人，攻速+50%，持续2秒（原版原文；重复触发取较长，不叠加）', passive: { kind: 'diansteel', spd: 50, ticks: 40 } },
  changqiang:{ name: '长枪',       cls: 'qiang', atk: 3,  look: 'ironSpear', tone: '#9aa7ad', src: 'wd',
               short: '每 6 次普攻：额外刺穿身后 1 名敌人，造成 80% 攻击力伤害',
               desc: '工作默认（原版未点开）：每 6 次普攻，额外刺穿沿路径跟在目标身后的 1 名敌人，造成 80% 攻击力伤害',
               skill: { every: 6, kind: 'pierceBack', pct: 80 } },
  tieqiang:  { name: '铁枪',       cls: 'qiang', atk: 3,  look: 'ironSpear', tone: '#6a6a70', src: 'wd',
               short: '每 7 次普攻：追加 150% 攻击力重击',
               desc: '工作默认（原版未点开）：每 7 次普攻，这一枪追加 150% 攻击力重击',
               skill: { every: 7, kind: 'heavy', pct: 150 } },

  // ===== 剑（9 把原版剑共用一条：每攻击十次触发君子剑或小人剑）=====
  yitian:    { name: '倚天剑',     cls: 'jian',  atk: 9,  look: 'jian', tone: '#e2b85a',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；数字为工作默认，见双股剑）', skill: { every: 10, kind: 'swordart' } },
  moye:      { name: '莫邪',       cls: 'jian',  atk: 9,  look: 'jian', tone: '#dfe6ee',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；数字为工作默认，见双股剑）', skill: { every: 10, kind: 'swordart' } },
  ganjiang:  { name: '干将',       cls: 'jian',  atk: 9,  look: 'kuojian', tone: '#b07a3a',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；数字为工作默认，见双股剑）', skill: { every: 10, kind: 'swordart' } },
  longyuan:  { name: '龙渊剑',     cls: 'jian',  atk: 6,  look: 'kuojian', tone: '#9fd6b4',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；数字为工作默认，见双股剑）', skill: { every: 10, kind: 'swordart' } },
  qixingJ:   { name: '七星剑',     cls: 'jian',  atk: 8,  look: 'jian', tone: '#d8c7e8',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；数字为工作默认，见双股剑）', skill: { every: 10, kind: 'swordart' } },
  juque:     { name: '巨阙剑',     cls: 'jian',  atk: 4,  look: 'kuojian', tone: '#8a8a90',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；数字为工作默认，见双股剑）', skill: { every: 10, kind: 'swordart' } },
  longquan:  { name: '龙泉剑',     cls: 'jian',  atk: 5,  look: 'jian', tone: '#9fc7d6',
               short: '每 10 次攻击：君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30% 2 秒）',
               desc: '每攻击十次触发君子剑或小人剑效果（原版原文；数字为工作默认，见双股剑）', skill: { every: 10, kind: 'swordart' } },
  changjian: { name: '长剑',       cls: 'jian',  atk: 3,  look: 'jian', tone: '#c9b08a', src: 'wd',
               short: '每 8 次普攻触发小人剑：目标受 200% 攻击力并减速 30% 持续 2 秒',
               desc: '工作默认（原版未点开）：每 8 次普攻触发一次小人剑——目标 200% 攻击力并减速 30% 持续 2 秒',
               skill: { every: 8, kind: 'swordart', mode: 'xiaoren' } },
  tiejian:   { name: '铁剑',       cls: 'jian',  atk: 3,  look: 'jian', tone: '#6a6a70', src: 'wd',
               short: '每 8 次普攻触发君子剑：目标及周围 1 格各受 100% 攻击力',
               desc: '工作默认（原版未点开）：每 8 次普攻触发一次君子剑——目标及周围 1 格各 100% 攻击力',
               skill: { every: 8, kind: 'swordart', mode: 'junzi' } },
  dugu:      { name: '独孤九剑',   cls: 'jian',  atk: 9,  look: 'jian', tone: '#8fb3c7',
               short: '击杀敌人后召唤飞剑横穿战场：每个敌人 100% 攻击力；累计 9 剑后冷却 10 秒',
               desc: '每次击杀召唤一柄飞剑战场穿行，九剑后冷却10秒（原版原文；每个碰到的敌人 100% 攻击力为工作默认）',
               skill: { kind: 'dugu', onKill: true, pct: 100, maxFly: 9, cdTicks: 200 } },

  // ===== 弓 =====
  bawang:    { name: '霸王弓',     cls: 'gong',  atk: 6,  look: 'bawangBow', tone: '#b8493a',
               short: '每次攻击 50% 概率弹射：对 1.5 格内最靠前的另一名敌人造成 70% 攻击力',
               desc: '每击中一个单位，有50%概率弹射一次（原版原文：弹向 1.5 格内另一名敌人、70% 攻击力为工作默认；候选多人时优先最靠前的敌人，WD-144）',
               skill: { kind: 'ricochet', chance: 50, pct: 70, radius: 1500 } },
  // 2026-12-22 v0.6.19：原版黄祖是黄忠下位（面板 Lv1 6.00/1.25）；2026-12-26 原版武器库原文"每射击10次，会射出10支火箭"
  // 2026-12-27 用户裁决：诸葛连弩保留弓类（马忠默认与武器技能不动），加「弩·轻」标签；
  // 弩兵装上它＝轻弩形态；弓兵反而不能再装它（弓兵不得装备带弩标签的武器）。
  zhuge:     { name: '诸葛连弩',   cls: 'gong',  atk: 6,  look: 'gong', tone: '#c9a24a', nuKind: 'light',
               short: '每 10 次射击连射 10 支火箭：每支 60% 攻击力并灼烧 2 秒',
               desc: '每射击10次，会射出10支火箭（原版原文；分给射程内最靠前的敌人、每名最多 3 支、每支 60% 攻击力并灼烧 2 秒为工作默认）',
               skill: { every: 10, kind: 'firevolley', count: 10, perTarget: 3, pct: 60, burnTicks: 40 } },
  shendiao:  { name: '射雕弓',     cls: 'gong',  atk: 4,  look: 'gong', tone: '#8a6a3a',
               short: '每次攻击 10% 概率放出老鹰：沿敌人来路飞 3 格，碰到的敌人各受 100% 攻击力',
               desc: '10%概率打出一只缓慢飞行的老鹰，对沿途敌人造成伤害（原版原文：沿路径飞 3 格、每个敌人 100% 攻击力为工作默认）',
               skill: { kind: 'eagle', chance: 10, pct: 100, range: 3000 } },
  tietai:    { name: '铁胎弓',     cls: 'gong',  atk: 5,  look: 'gong', tone: '#6a6a70',
               short: '每次攻击 10% 概率放出火龙：点燃前方 2 格路径 3 秒，每秒 30% 攻击力灼烧',
               desc: '10%概率打出一道火龙，点燃路径；专属：黄忠的技能效果翻倍（原版原文；点燃前方 2 格、持续 3 秒、每秒 30% 攻击力灼烧为工作默认；黄忠本人沿用已确认方案，不改）',
               skill: { kind: 'firedragon', chance: 10, cells: 2, ticks: 60, dpsPct: 30 } },
  shenbi:    { name: '神臂弓',     cls: 'gong',  atk: 5,  look: 'gong', tone: '#b07a3a',
               short: '连续攻击同一目标：每次攻速 +15%，最多 6 层，换目标清零',
               desc: '攻击同一个单位时，每攻击一次，攻速+15%（原版原文；最多叠 6 层、换目标清零为工作默认）', passive: { kind: 'focus', spd: 15, maxStacks: 6 } },
  luoyue:    { name: '落月弓',     cls: 'gong',  atk: 4,  look: 'gong', tone: '#b9c7e0',
               short: '射中后月光笼罩：5 秒后受最大生命 30% 的伤害；目标 2 格内攻速 +10%，1 格内 +20%',
               desc: '月光笼罩的敌人5秒后被月牙处决，越近射速越快（原版原文；处决 = 受到最大生命 30% 的伤害、2 格内攻速 +10%、1 格内 +20% 为工作默认）',
               skill: { kind: 'moonmark' }, passive: { kind: 'moon', delay: 100, pctMaxHp: 30, haste: true } },
  jiao:      { name: '角弓',       cls: 'gong',  atk: 3,  look: 'gong', tone: '#c9b08a',
               short: '连续攻击同一目标：每次攻速 +5%，最多 8 层，换目标清零',
               desc: '攻击同一个单位时，每攻击一次，攻速+5%（原版原文；最多叠 8 层、换目标清零为工作默认）', passive: { kind: 'focus', spd: 5, maxStacks: 8 } },
  changgong: { name: '长弓',       cls: 'gong',  atk: 2,  look: 'gong', tone: '#a8845c', src: 'wd',
               short: '攻击距离 +0.5 格',
               desc: '工作默认（原版未点开）：攻击距离 +0.5 格（3 格 → 3.5 格），无主动效果', passive: { kind: 'rangeBonus', range: 500 } },
  // 2026-12-27 用户裁决新增装备「弩车」（弩·重，仅弩兵可装）：装上后弩兵转重弩形态，无额外主动技能（WD-N12）。
  nuche:     { name: '弩车',       cls: 'nu',    atk: 5,  look: 'nuche', tone: '#8a6a3a', nuKind: 'heavy',
               short: '弩兵专用：转为重弩，木桩直线穿刺最多 3 人，每人击退 2 格',
               desc: '弩兵专用重弩装备（工作默认）：装备后转为重弩——射出前端削尖的木桩，沿同行/同列直线穿刺最多 3 名敌人，每名各受一次伤害并被击退 2 格；无额外主动技能' },

  // ===== 刀 =====
  guding:    { name: '古锭刀',     cls: 'dao',   atk: 6,  look: 'dao', tone: '#d9662e',
               short: '首次攻击某敌人得 1 个馒头',
               desc: '首次攻击某单位可获得1金币（原版原文；本作金币 = 馒头）', skill: { kind: 'goldHit', firstHit: true } },
  huxiao:    { name: '虎啸战刀',   cls: 'dao',   atk: 7,  look: 'dao', tone: '#e0a63a',
               short: '每次攻击 10% 概率虎啸：周围 1.5 格友军攻速 +30%，持续 10 秒',
               desc: '每次攻击有10%概率虎啸，提升周围单位30%攻速，持续10秒（原版原文；范围 1.5 格为工作默认）',
               skill: { kind: 'langhao', chance: 10, radius: 1500, spd: 30, atk: 0, ticks: 200 } },
  qixing:    { name: '七星刀',     cls: 'dao',   atk: 8,  look: 'qixingDao', tone: '#d8c7e8',
               short: '每次攻击 10% 概率流星雨：目标周围 1.5 格内敌人各受 100% 攻击力',
               desc: '每次攻击有10%几率触发流星雨（原版原文：目标周围 1.5 格内敌人各受 100% 攻击力为工作默认）',
               skill: { kind: 'meteor', chance: 10, pct: 100, radius: 1500 } },
  santian:   { name: '三尖刀',     cls: 'dao',   atk: 4,  look: 'dao', tone: '#9aa7ad',
               short: '每 10 次攻击释放刀气：同一直线 2 格内敌人各受 100% 攻击力',
               desc: '每攻击10次释放刀气（原版原文：同一直线 2 格内敌人各受 100% 攻击力为工作默认）',
               skill: { every: 10, kind: 'bladeWave', pct: 100, range: 2000 } },
  changdao:  { name: '长刀',       cls: 'dao',   atk: 3,  look: 'changdao', tone: '#c9b08a', src: 'wd',
               short: '每 6 次普攻：追加 150% 攻击力重击',
               desc: '工作默认（原版未点开）：每 6 次普攻，这一刀追加 150% 攻击力重击',
               skill: { every: 6, kind: 'heavy', pct: 150 } },
  tiedao:    { name: '铁刀',       cls: 'dao',   atk: 3,  look: 'dao', tone: '#6a6a70', src: 'wd',
               short: '每 7 次普攻：追加 200% 攻击力重击',
               desc: '工作默认（原版未点开）：每 7 次普攻，这一刀追加 200% 攻击力重击',
               skill: { every: 7, kind: 'heavy', pct: 200 } }
};

// 武器掉落池：按 WEAPONS 的书写顺序（新增武器自动进池）
var WEAPON_ORDER = [];
(function () {
  var k;
  for (k in WEAPONS) WEAPON_ORDER.push(k);
})();

// 已作废的自拟武器 id → 现在的替代品。旧存档里如果有这些武器的实例，读档时换成替代品，不丢玩家的东西。
// 巧变枪/破军枪/虎啸枪/七里剑在原版武器库里不存在（2026-12-26 实机视频核对）。
var LEGACY_WEAPONS = { zhanghe_q: 'lihua', guanping_q: 'gouliang', guanxing_q: 'diangang', qili: 'longyuan' };

// 19 名武将（2026-12-26 用户裁决：马忠正式进名单）。chars 按顺序摆在一起才合成。
// 等级上限：金 5 级 / 青 4 级 / 紫 3 级。
// weapon = 默认武器：4–5 级将的专属武器；3 级将没有专属（原版口径），默认拿一件同类兵种武器，可在同类里换装。
// range/attack 从武器类别推出，可在此覆盖。
// 用户设计口径：
//   5 级：刘备(剑)、关羽(刀)、张飞(矛)、马超(枪)、黄忠(弓)、赵云(枪)、吕布(戟)、典韦(锤)
//   4 级：张辽(枪)、吕蒙(剑)、李典(枪)、黄盖(剑)
//   3 级：张苞(枪)、张郃(枪)、关平(枪)、关兴(枪)、马谡(剑)、黄祖(弓)、马忠(弓)
var HERO_ORDER = ['liubei', 'guanyu', 'zhangfei', 'machao', 'huangzhong', 'zhaoyun', 'lvbu', 'dianwei',
                  'zhangliao', 'lvmeng', 'lidian', 'huanggai',
                  'zhangbao', 'zhanghe', 'guanping', 'guanxing', 'masu', 'zhangyi', 'huangzu', 'mazhong'];
var HEROES = {
  // 5 级武将
  liubei:     { name: '刘备', chars: ['刘', '备'], quality: 'gold',   weapon: 'xuanyuan', attack: 'area', splash: 1000 },
  guanyu:     { name: '关羽', chars: ['关', '羽'], quality: 'gold',   weapon: 'qinglong', attack: 'area', splash: 1000 },
  zhangfei:   { name: '张飞', chars: ['张', '飞'], quality: 'gold',   weapon: 'zhangba', attack: 'single' },
  machao:     { name: '马超', chars: ['马', '超'], quality: 'gold',   weapon: 'hutou' },
  huangzhong: { name: '黄忠', chars: ['黄', '忠'], quality: 'gold',   weapon: 'luori' },
  zhaoyun:    { name: '赵云', chars: ['赵', '云'], quality: 'gold',   weapon: 'longdan' },
  lvbu:       { name: '吕布', chars: ['吕', '布'], quality: 'gold',   weapon: 'fangtian' },
  dianwei:    { name: '典韦', chars: ['典', '韦'], quality: 'gold',   weapon: 'langya', attack: 'single' },
  // 4 级武将
  // 2026-12-27 用户第 3 条：张辽普攻改枪系直刺——单一直线穿透，受 2 格射程 + 半格限制（不再周围的敌人一并受击、也不无限伸长）
  zhangliao:  { name: '张辽', chars: ['张', '辽'], quality: 'purple', weapon: 'gouliang', attack: 'line', lane: 500 },
  lvmeng:     { name: '吕蒙', chars: ['吕', '蒙'], quality: 'purple', weapon: 'shuanggu', attack: 'single' },
  lidian:     { name: '李典', chars: ['李', '典'], quality: 'purple', weapon: 'lihua', attack: 'single' },
  huanggai:   { name: '黄盖', chars: ['黄', '盖'], quality: 'purple', weapon: 'qinggang', attack: 'single' },
  // 3 级武将（无专属武器；默认拿同类兵种武器，可换装）
  zhangbao:   { name: '张苞', chars: ['张', '苞'], quality: 'blue',   weapon: 'diangang', attack: 'single' },
  // 2026-12-27 用户第 4 条：张郃与张辽一样，普攻改枪系直刺（单一直线穿透、受 2 格射程 + 半格限制）
  zhanghe:    { name: '张郃', chars: ['张', '郃'], quality: 'blue',   weapon: 'lihua', attack: 'line', lane: 500 },
  guanping:   { name: '关平', chars: ['关', '平'], quality: 'blue',   weapon: 'gouliang', attack: 'area', splash: 1000 },
  guanxing:   { name: '关兴', chars: ['关', '兴'], quality: 'blue',   weapon: 'diangang', attack: 'single' },
  masu:       { name: '马谡', chars: ['马', '谡'], quality: 'blue',   weapon: 'longyuan', attack: 'single' },
  // 2026-12-29 D1 A：张翼回归基础 12 将。原版紫将 3 级封顶（本工程 quality:'blue' 即 3 级紫将档），
  // 默认龙渊剑（longyuan，原版七里剑映射，无专属主），不进 V3_HEROES（沿用五虎/刘备的 15 帧基准 + levelMul 成长）。
  zhangyi:    { name: '张翼', chars: ['张', '翼'], quality: 'blue',   weapon: 'longyuan', attack: 'single' },
  huangzu:    { name: '黄祖', chars: ['黄', '祖'], quality: 'blue',   weapon: 'bawang' },
  mazhong:    { name: '马忠', chars: ['马', '忠'], quality: 'blue',   weapon: 'zhuge' }
};

// 2026-12-26 v3：13 位新设计武将（HERO_ORDER 里除五虎 + 刘备之外的全部）。
var V3_HEROES = ['lvbu', 'dianwei', 'zhangliao', 'lvmeng', 'lidian', 'huanggai',
                 'zhangbao', 'zhanghe', 'guanping', 'guanxing', 'masu', 'huangzu', 'mazhong'];

// 武将主动技能表（按武将 ID，不按武器类别）。人人都有一个主动技能：每 N 次"命中的普攻"触发一次，
// 进度就是武将卡上的液面。规则层纯整数、确定性：用 hits 计数触发，不引入时间/随机；ticks 为逻辑帧（20 帧/秒）。
// 数值都是"%攻击力"，随等级和普攻同比例涨（用户 2026-12-26 第 4 条裁决）；只有典韦按用户指定用"攻击力×攻速"口径。
// wproc:false = 这位武将拿专属武器时不触发武器自己的技能（已确认 6 位保持原样）。
// 依据：五虎 + 刘备为已确认方案；其余 13 位为 77 号 v3 设计（原版未写数字，全部是工作默认，用户已拍板）。
var HERO_SKILLS = {
  // ===== 已确认 6 位（不动）=====
  liubei:     { every: 6, kind: 'slowAll',      pct: 80, ticks: 100, wproc: false },          // 仁德：所有敌方移速 -80%，持续 5 秒
  guanyu:     { every: 6, kind: 'warlordKill', ticks: 40, executePct: 50, heavyMult: 3, radius: 1600, wproc: false },
  zhangfei:   { every: 5, kind: 'feiRoar',      radius: 1800, ticks: 40, mult: 1.5, wproc: false },
  machao:     { every: 5, kind: 'skySpears',    pct: 350, pctOther: 100, topN: 3, ticks: 40, wproc: false,
                countBase: 2, countDiv: 100, countMin: 6, countMax: 22 },
  // 2026-12-27 用户裁决：黄忠的「短暂击退」放在主动技能「对天散射」上，不是专武「贯日箭」；
  // 专属武器技能一般不带辅助功能性（眩晕 / 减速 / 击飞 / 击退）。knock = 300 毫格（0.3 格，工作默认 WD-143）。
  huangzhong: { every: 6, kind: 'skyScatter',   pct: 300, knock: 300, wproc: false },
  zhaoyun:    { every: 8, kind: 'qiji',         pct: 150, hits: 14, ticks: 40, wproc: false },
  // ===== 13 将（77 号 v3）=====
  // 吕布·无双连招：每 5 次。三段（320/520/720ms）各 150% 攻击力打全场敌人；760ms 斩杀血量低于 50% 的敌人
  lvbu:       { every: 5, kind: 'wushuang',     pct: 150, execPct: 50 },
  // 典韦·天降铁锤：每 6 次。以射程内最前敌人为中心 1.8 格，每个敌人一柄锤（420+70*i ms），500%攻击力×攻速；
  // 2026-12-27 优化（WD-143）：锤子砸中后僵直 0.5 秒（10 帧），给金将补上功能性（专武狼嚎仍然只加攻速/攻击，不带控制）
  dianwei:    { every: 6, kind: 'hammerRain',   pct: 500, radius: 1800, ticks: 10 },
  // 张辽·铁骑冲锋：每 5 次。沿主目标所在直线冲锋，每个敌人 500% 攻力（270+70*i ms）；眩晕 1 秒（20 帧）；击退 1.2 格
  zhangliao:  { every: 5, kind: 'cavalry',      pct: 500, ticks: 20, knock: 1200 },
  // 吕蒙·白衣渡江：每 5 次。主目标与沿路径跟在它身后的敌人，共 3 名（300/360/420ms），各 480% 攻击力；
  // 2026-12-27 优化（WD-143）：命中者减速 25%，持续 1.5 秒（30 帧）——补功能性与稳定性
  lvmeng:     { every: 5, kind: 'baiyi',        pct: 480, count: 3, slow: 25, slowTicks: 30 },
  // 李典·长驱直入：每 5 次。主目标 220%（460ms）+ 沿路径身后 2 格内两名 130%（490/530ms）；中枪者 3 秒内受伤 +20%
  lidian:     { every: 5, kind: 'changqu',      pct: 220, pct2: 130, count2: 2, behind: 2000, vuln: 20, vulnTicks: 60 },
  // 黄盖·苦肉火计：每 6 次。最前敌人及沿路径身后 2 格内的敌人各 370% 攻击力（620ms），之后每秒灼烧 30% 攻击力，共 3 秒
  huanggai:   { every: 6, kind: 'kurou',        pct: 370, behind: 2000, burnPct: 30, burnTicks: 60 },
  // 张苞·燕人三连刺：每 5 次。主目标连刺三下（260/420/580ms），每下 100% 攻击力（平衡基准）
  zhangbao:   { every: 5, kind: 'yanren',       pct: 100, hits: 3 },
  // 张郃·巧变回马枪：每 5 次。去程 140%（360ms）；回程 540ms 扫到直线上其他敌人 80%；620ms 再命中主目标 80%
  zhanghe:    { every: 5, kind: 'qiaobian',     pct: 140, pct2: 80 },
  // 关平·破军震地：每 6 次。主目标 110%（420ms）+ 它周围 1.5 格内敌人各 110%（440ms）；震退 0.5 格（WD-143 由 0.3 加强）
  guanping:   { every: 6, kind: 'pojun',        pct: 110, radius: 1500, knock: 500 },
  // 关兴·虎啸锁喉：每 5 次。主目标 200% 攻击力（380ms）+ 眩晕 0.6 秒（12 帧）
  guanxing:   { every: 5, kind: 'huxiao',       pct: 200, ticks: 12 },
  // 马谡·攻心：每 5 次。主目标沿路径倒退 1.2 格（360ms 起 20 帧走完），仍不造成伤害；
  // 2026-12-27 优化（WD-143）：被攻心者 3 秒内受伤 +20%（复用李典的易伤状态），强化功能定位
  masu:       { every: 5, kind: 'gongxin',      cells: 1200, ticks: 20, vuln: 20, vulnTicks: 60 },
  // 张翼·跳斩：每 6 击触发，本次主目标 200% + 周围 50% 溅射并击退 0.3 格（300 毫格），随后 2 次普攻继续跳斩溅射
  zhangyi:    { every: 6, kind: 'leapslash',    mult: 2, turns: 3, knock: 300 },
  // 黄祖·箭雨：每 5 次。射程内最前 4 名敌人（380/440/500/560ms）各 120% 攻击力
  huangzu:    { every: 5, kind: 'jianyu',       pct: 120, count: 4 },
  // 马忠·连珠箭：每 5 次。主目标连射四箭（300/400/500/600ms）各 90% 攻击力；最后一箭后减速 20% 持续 1 秒
  mazhong:    { every: 5, kind: 'lianzhu',      pct: 90, hits: 4, slow: 20, slowTicks: 20 }
};

// 主动技能的名字（图鉴/卡面提示用）。E08：对局画面里不显示这些规则文字。
var HERO_SKILL_NAMES = {
  liubei: '仁德', guanyu: '单骑', zhangfei: '怒吼', machao: '漫天长矛', huangzhong: '对天散射', zhaoyun: '七进七出',
  lvbu: '无双连招', dianwei: '天降铁锤', zhangliao: '铁骑冲锋', lvmeng: '白衣渡江', lidian: '长驱直入', huanggai: '苦肉火计',
  zhangbao: '燕人三连刺', zhanghe: '巧变回马枪', guanping: '破军震地', guanxing: '虎啸锁喉', masu: '攻心', zhangyi: '跳斩', huangzu: '箭雨', mazhong: '连珠箭'
};

// 主动技能的一句话规则说明（只用在局外"武将详情"面板；E08：对局画面里不显示规则文字）。
var HERO_SKILL_DESC = {
  liubei: '所有敌人移速 -80%，持续 5 秒',
  guanyu: '敌方小兵僵直 2 秒；有敌将时「关」字取将，残血的敌将直接斩首',
  zhangfei: '1.8 格内敌人受 150% 伤害，存活者眩晕 2 秒',
  machao: '金枪从天而降：最前 3 名受 350% 攻击力×攻速，其余 100%，全体眩晕 2 秒',
  huangzhong: '对天散射：每个敌人受 3 秒总伤害（攻击力×攻速），并被短暂击退 0.3 格',
  zhaoyun: '2 秒内 14 段突进，每段 150% 攻击力×攻速',
  lvbu: '三段各 150% 攻击力打全场；三段后血量低于 50% 的敌人直接击杀',
  dianwei: '1.8 格内每个敌人落下一柄铁锤，各 500% 攻击力×攻速，并僵直 0.5 秒',
  zhangliao: '沿直线冲锋：每个敌人受 500% 攻击力，眩晕 1 秒并击退 1.2 格',
  lvmeng: '主目标与沿路径跟在它身后 2 格内的敌人，共 3 名，各受 480% 攻击力并减速 25%，持续 1.5 秒',
  lidian: '主目标 220%，身后两名各 130%；中枪者 3 秒内受伤 +20%',
  huanggai: '主目标与身后 2 格内敌人各受 370% 攻击力，之后每秒灼烧 30% 攻击力，共 3 秒',
  zhangbao: '主目标连刺三下，每下 100% 攻击力',
  zhanghe: '去程 140% 攻击力；回程扫到同一直线上的敌人各 80%；再中主目标 80%',
  guanping: '主目标与周围 1.5 格内敌人各受 110% 攻击力，并震退 0.5 格',
  guanxing: '主目标受 200% 攻击力并眩晕 0.6 秒',
  masu: '主目标沿路径倒退 1.2 格，并使其 3 秒内受伤 +20%；不造成伤害',
  zhangyi: '首次主目标受 200% 伤害，本次与接下来 2 次普攻对周围 1 格造成 50% 溅射并击退 0.3 格',
  huangzu: '射程内最前 4 名敌人各受 120% 攻击力',
  mazhong: '主目标连射四箭，每箭 90% 攻击力；之后减速 20% 持续 1 秒'
};

// 012345 名字字表（去重）。抽字时按这张表等概率抽。2026-12-28 审查 B1 起 19 名武将全部默认解锁，不再剔字。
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

// 13 位新设计武将的每级攻击间隔（帧；1 帧 = 50ms）。用户 2026-12-26 第 4 条裁决：
//   3 级将单独一档，满级 10 帧（弓 11 帧）；4–5 级将满级 5 帧（弓 6 帧）；锤将 20 帧起。
//   小兵曲线（levelMul）不动；五虎 + 刘备仍走 levelMul × 15/18（已确认方案）。
var HERO_CD = {
  chui:  [20, 15, 11, 8, 6],     // 锤（5 级锤将）
  long45: [15, 12, 9, 7, 5],     // 4–5 级将：枪 / 剑 / 戟 / 刀 / 矛
  bow45: [18, 14, 10, 8, 6],     // 4–5 级将：弓
  long3: [15, 12, 10],           // 3 级将：枪 / 剑 / 戟 / 刀 / 矛
  bow3:  [18, 14, 11]            // 3 级将：弓
};
// 武将 id → 间隔表（按默认武器的类别和等级上限选表；换装只在同类里换，所以表不变）
var HERO_CD_TABLE = {};
(function () {
  var i, id, cls, maxLv;
  for (i = 0; i < V3_HEROES.length; i++) {
    id = V3_HEROES[i];
    cls = WEAPONS[HEROES[id].weapon].cls;
    maxLv = { gold: 5, purple: 4, blue: 3 }[HEROES[id].quality];
    HERO_CD_TABLE[id] = cls === 'chui' ? HERO_CD.chui
      : cls === 'gong' ? (maxLv === 3 ? HERO_CD.bow3 : HERO_CD.bow45)
      : (maxLv === 3 ? HERO_CD.long3 : HERO_CD.long45);
  }
})();

function heroBase(id) {
  var h = HEROES[id], w = WEAPONS[h.weapon];
  // 2026-12-23：剑/刀/锤统一近战 1 格（1000），枪/矛 2 格（2000），弓 3 格（3000）
  var range = w.cls === 'gong' ? 3000 : (w.cls === 'jian' || w.cls === 'dao' || w.cls === 'chui') ? 1000 : 2000;
  var atk = (w.cls === 'gong' || w.cls === 'jian' || w.cls === 'dao' || w.cls === 'chui') ? 'single' : 'line';
  // 2026-12-22 v0.6.19：允许个别武将覆盖默认攻击方式/射程/攻速（张飞与关平关兴 ring 范围、黄祖 2400 射程短板）
  // 2026-12-26：13 位新设计武将的间隔来自按档位的表（第 1 级），其余武将仍是 15 / 弓 18
  var cd = HERO_CD_TABLE[id] ? HERO_CD_TABLE[id][0] : (w.cls === 'gong' ? 18 : 15);
  return { attack: h.attack || atk, range: h.range || range, cd: h.cd || cd };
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

// 某武将某等级的攻击间隔（帧）。只有 13 位新设计武将查表；返回 0 表示不走表（仍用 def.cd ÷ levelMul）。
function heroCdOf(id, level) {
  var t = HERO_CD_TABLE[id];
  if (!t) return 0;
  if (level < 1) level = 1;
  if (level > t.length) level = t.length;
  return t[level - 1];
}

// 这把武器在"这个单位"手里的武器技能：专属武将拿自己的武器时，把 bonus 合进去（原版"专属：X"那一行）。
// 不是专属武将、或是小兵，返回原样。返回 null 表示这把武器没有技能。
function weaponSkillFor(w, unit) {
  var s = w && w.skill, out, k;
  if (!s) return null;
  if (!unit || unit.kind !== 'hero' || !w.owner || unit.hero !== w.owner || !w.bonus) return s;
  out = {};
  for (k in s) out[k] = s[k];
  for (k in w.bonus) out[k] = w.bonus[k];
  return out;
}

// 每升一级的攻击/攻速倍率（千分比）——小兵用；五虎 + 刘备的攻速也用它（已确认方案）
// 2026-12-28 审查 C1：按原版每级累乘 1.5 / 1.4 / 1.3 / 1.2 →
//   Lv1 1.000、Lv2 1.500、Lv3 2.100、Lv4 2.730、Lv5 3.276（旧值是 1.0/1.4/1.9/2.4/3.0，满级差约 9%）。
var LEVEL_MUL = [1000, 1500, 2100, 2730, 3276];
// 武将每升一级的攻击倍率（千分比）——所有武将通用
var HERO_MUL = [1000, 1300, 1650, 2000, 2400];

// 2026-12-21 WD-98：矛「距离越远伤害越高」（用户设计）。
// 曼哈顿距离（毫格）每满 1 格 +50% 伤害，最多计 4 格（+200%），贴脸不加。
// 用千分比与整数运算，core 不碰平方根/随机数，任何设备结果一致。
var MAO_RANGE_DMG = { perCell: 500, maxCells: 4, cellMilli: 1000 };
// 命中目标相对射手的伤害倍率（千分比）；仅矛兵直线穿刺调用。
function maoRangeMul(attackerX, attackerY, targetX, targetY) {
  var d = Math.abs(targetX - attackerX) + Math.abs(targetY - attackerY);
  var cells = Math.floor(d / MAO_RANGE_DMG.cellMilli);
  if (cells < 1) cells = 1;
  if (cells > MAO_RANGE_DMG.maxCells) cells = MAO_RANGE_DMG.maxCells;
  return 1000 + (cells - 1) * MAO_RANGE_DMG.perCell;
}

// 基础兵种可装备的武器类别（2026-12-19 工作默认）：近战步卒可持刀/剑，枪兵可持枪/矛，弓兵持弓，锤兵持锤，矛兵持矛。
// 这样六类武器都至少有基础兵种可装（独孤九剑属剑，可拖给刀兵），不再出现「无合适目标」的死武器。
var TROOP_WEAPON_CLASSES = {
  dao: { dao: true, jian: true },
  gong: { gong: true },
  qiang: { qiang: true, mao: true },
  chui: { chui: true },
  mao: { mao: true },
  // 骑兵靠冲锋，不开放武器装备（六类武器里没有骑类，强配会破坏平衡）
  qi: {},
  // 2026-12-27 用户裁决：弩兵只收带 nuKind 标签的武器（诸葛连弩＝轻弩、弩车＝重弩），
  // 普通过弓类武器（霸王弓/射雕弓等）不能装给弩兵。第三参 weaponId / 第二参传武器定义对象时做细判。
  nu: { nu: true }
};
// 2026-12-27：弓兵不得装备带弩标签的武器（诸葛连弩归弩兵使用）；弩兵只认带 nuKind 标签的武器。
// 兼容旧调用：只传类别字符串时按旧表判断（旧测试/外部工具用 troopAcceptsWeapon('gong','gong') 仍为 true）。
function troopAcceptsWeapon(type, cls, weaponId) {
  var w = weaponId ? WEAPONS[weaponId] : (cls && typeof cls === 'object' ? cls : null);
  if (w) {
    if (type === 'nu') return !!w.nuKind;
    if (w.nuKind) return false;
    return !!(TROOP_WEAPON_CLASSES[type] && TROOP_WEAPON_CLASSES[type][w.cls]);
  }
  if (type === 'nu') return cls === 'nu';
  return !!(TROOP_WEAPON_CLASSES[type] && TROOP_WEAPON_CLASSES[type][cls]);
}
function weaponClassList(type) {
  var out = [], k, m = TROOP_WEAPON_CLASSES[type] || {};
  for (k in m) if (m[k]) out.push(k);
  return out;
}

// 武将能不能换装某把武器（局外"武将配置"用）。2026-12-26 工作默认：
//   3 级将没有专属武器 → 同类（枪/剑/弓）里的任何武器都能换；
//   有专属武器的武将（含已确认 6 位）维持旧规则，只能用自己那一件，免得改动已确认方案。
function heroAcceptsWeapon(heroId, weaponId) {
  var h = HEROES[heroId], w = WEAPONS[weaponId], own = h && WEAPONS[h.weapon];
  if (!h || !w || !own) return false;
  if (w === own) return true;
  // 2026-12-28 审查 B2：3 级紫将（quality==='blue'）没有专属武器；即使默认武器是别人的专属
  // （张郃默认梨花枪 owner=李典、关平默认钩镰枪 owner=张辽），也允许换同类的任何武器，
  // 否则这两位的可换装数只有 1，和注释/文档“3 级将可换同类”矛盾。
  if (h.quality === 'blue') return w.cls === own.cls;
  return !own.owner && w.cls === own.cls;
}

// 2026-12-27 用户反馈：张郃默认拿梨花枪（李典专属武器），武将详情里却出现“李典专属”，
// 要求详情按实机视频风格做到整洁、有序、紧凑明了。这里为 19 位武将各写一份“只用这把武器时
// 这名武将实际生效的武器效果”短描述（不含别人的专属加成，也不含原版原文/工作默认等注释）。
// 注意：已确认 6 位（刘备/关羽/张飞/马超/赵云/黄忠）拿专属武器时武器技能不触发（wproc:false），
// 只生效专属被动；所以他们的描述只写真正生效的那部分（例如马超只写每 8 次命中召枪阵）。
var HERO_WEAPON_DESC = {
  liubei: '无额外武器效果（由主动技能「仁德」代替）',
  guanyu: '每击杀 1 名敌人进入「单骑」：攻击与攻速 +15%，持续 5 秒；每多杀 1 名 +5 秒，最长 15 秒',
  zhangfei: '攻击伤害 +50%；满 5 级后阿斗危急时召唤雷蛇清场，每局 1 次',
  machao: '每 8 次命中召唤枪阵阻拦敌人 5 秒',
  huangzhong: '目标越远伤害越高：每远 1 格 +5%，最高 +50%；每 6 次命中充能 1 支贯日箭（200% 攻击力，宽 1 格、射程 3 格）',
  zhaoyun: '每击杀 6 名敌人触发「枪出如龙」：路径上敌人受 200% 攻击力，并每秒灼烧 5% 最大生命，持续 5 秒',
  lvbu: '攻击时 35% 概率挑摔敌人：共 5 倍伤害，落点 1 格内敌人与目标砸倒 0.5 秒',
  dianwei: '攻击时 20% 概率狼嚎：周围 1.5 格友军（含自己）攻速与攻击力各 +20%，持续 10 秒',
  zhangliao: '首次攻击某敌人时 40% 概率钩倒并往回拖 0.5 格；眩晕 1 秒（将/Boss 0.5 秒）',
  lvmeng: '每 10 次攻击同时触发君子剑与小人剑：周围 1 格内各 100% 攻击力，主目标再受 200% 并减速 30%，持续 2 秒',
  lidian: '每击杀 1 名敌人飞出 8 朵梨花，追踪最靠前的 8 名敌人，每朵 80% 攻击力',
  huanggai: '每 10 次攻击必定触发小人剑：主目标受 400% 攻击力并减速 30%，持续 2 秒',
  zhangbao: '每击杀 1 名敌人攻速 +50%，持续 2 秒（不叠加）',
  zhanghe: '每击杀 1 名敌人飞出 8 朵梨花，随机打击 8 个敌人，每朵 50% 攻击力',
  guanping: '首次攻击某敌人时 20% 概率钩倒：眩晕 1 秒（将/Boss 0.5 秒）',
  guanxing: '每击杀 1 名敌人攻速 +50%，持续 2 秒（不叠加）',
  masu: '每 10 次攻击随机触发君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30%，持续 2 秒）',
  zhangyi: '每 10 次攻击随机触发君子剑（目标及周围 1 格各 100% 攻击力）或小人剑（目标 200% 攻击力并减速 30%，持续 2 秒）',
  huangzu: '每次攻击 50% 概率弹射：对 1.5 格内最靠前的另一名敌人造成 70% 攻击力',
  mazhong: '每 10 次射击连射 10 支火箭：优先分给最靠前的敌人（每名最多 3 支），每支 60% 攻击力并灼烧 2 秒'
};

// 当前武器在某位武将/小兵手里的效果文字（武将详情、战斗说明卡共用）：
//   · 武将拿着自己的默认武器 → 取 HERO_WEAPON_DESC 的精简短句；
//   · 其他情况（3 级将拿默认武器如张郃拿梨花枪、关平拿钩镰枪，或换装到别人的专属武器、小兵装武器）
//     → 取武器自带的 short，并去掉“；XX专属：…”这一段，避免出现不属于该单位的专属加成。
function weaponEffectText(w, heroId) {
  var s, own, ownerName, mark, p;
  if (!w) return '';
  own = heroId && HEROES[heroId] ? WEAPONS[HEROES[heroId].weapon] : null;
  if (own && w === own && HERO_WEAPON_DESC[heroId]) return HERO_WEAPON_DESC[heroId];
  s = w.short || w.desc || '';
  if (w.owner && w.owner !== heroId) {
    ownerName = HEROES[w.owner] ? HEROES[w.owner].name : '';
    if (ownerName) {
      mark = '；' + ownerName + '专属：';
      p = s.indexOf(mark);
      if (p >= 0) s = s.slice(0, p);
    }
  }
  return s;
}

module.exports = {
  TROOP_ORDER: TROOP_ORDER,
  TROOP_WEAPON_CLASSES: TROOP_WEAPON_CLASSES,
  troopAcceptsWeapon: troopAcceptsWeapon,
  weaponClassList: weaponClassList,
  TROOPS: TROOPS,
  WEAPONS: WEAPONS,
  WEAPON_ORDER: WEAPON_ORDER,
  LEGACY_WEAPONS: LEGACY_WEAPONS,
  HERO_ORDER: HERO_ORDER,
  HEROES: HEROES,
  HERO_SKILLS: HERO_SKILLS,
  HERO_SKILL_NAMES: HERO_SKILL_NAMES,
  HERO_SKILL_DESC: HERO_SKILL_DESC,
  HERO_WEAPON_DESC: HERO_WEAPON_DESC,
  weaponEffectText: weaponEffectText,
  V3_HEROES: V3_HEROES,
  CHARS: CHARS,
  NAMES: NAMES,
  levelMul: LEVEL_MUL,
  heroMul: HERO_MUL,
  heroCd: HERO_CD_TABLE,
  heroCdOf: heroCdOf,
  weaponSkillFor: weaponSkillFor,
  heroAcceptsWeapon: heroAcceptsWeapon,
  maoRangeDmg: MAO_RANGE_DMG,
  maoRangeMul: maoRangeMul,
  heroMaxLevel: { gold: 5, purple: 4, blue: 3 },
  // 2026-12-23 武将品阶展示色（与武器/掉落品质色分开）：
  //   5 星金将（gold）= 金；4 星（purple 档位）= 青/菁色；3 星（blue 档位）= 紫色（原版 3 星是紫色）。
  // 键名沿用 gold/purple/blue 以兼容存档与升级上限，只改展示色。
  HERO_TIER_COLORS: {
    gold:   { name: '金', main: '#d9a63c', dark: '#b8862a', ink: '#6e3a0c', glow: '#f2c23e', ring: 'rgba(255,214,74,0.95)', spark: 'rgba(255,236,150,0.95)' },
    purple: { name: '青', main: '#2f9a94', dark: '#1f7f7a', ink: '#0e4f4b', glow: '#55cfc5', ring: 'rgba(85,207,197,0.95)', spark: 'rgba(190,245,238,0.95)' },
    blue:   { name: '紫', main: '#8a5ac2', dark: '#7b4bb0', ink: '#3d2468', glow: '#ad84e0', ring: 'rgba(173,132,224,0.95)', spark: 'rgba(230,210,255,0.95)' }
  },
  // 2026-12-26 用户裁决第 1 条：升级经验按原版口径 10×N 击杀（3 级 30 杀 / 4 级 60 杀 / 5 级 100 杀）；旧值 8 是引擎历史工作默认
  heroExpStep: 10,
  burnEvery: 10,
  burnDmg: 1
};
