'use strict';
// 敌人与波次。数值是工作默认（原版没有公开），用 tools/sim.js 调出来的。
// 2026-12-27 按 docs/02-需求/81-波次难度与守关武将出场设计/00-波次难度与敌将出场设计总览.html 落地：
//   - 普通敌兵四种：贼 / 卒 / 兵 / 其他（每图特色字，见 maps.js 的 otherChar）。
//   - 兵种配比按 3 波一档逐档切换，1–20 波难度严格递增，20 波后无尽循环。
//   - 12 张图各 3 名守关将（地图 bosses 顺序对应第 5 / 10 / 15 波，之后每 5 波循环），
//     每名守关将带 14 个技能池里的 1 个，技能参数按地图档位 Ⅰ–Ⅳ 缩放。
// 等级：敌人头上的小数字；hpPerLevel 每级生命；speed 每帧前进的毫格（1000 = 1 格）；
// hearts 走到阿斗面前扣几颗心；reward 击杀得到的馒头。
var ENEMY_TYPES = {
  zei:   { key: 'zei',   name: '贼', char: '贼', hpPct: 100, speed: 26, hearts: 1, reward: 1, fromWave: 1 },
  zu:    { key: 'zu',    name: '卒', char: '卒', hpPct: 75,  speed: 34, hearts: 1, reward: 1, fromWave: 3 },
  bing:  { key: 'bing',  name: '兵', char: '兵', hpPct: 175, speed: 21, hearts: 1, reward: 1, fromWave: 6 },
  // 其他：每图特色精英，字随地图换（maps.js 的 otherChar），规则先统一（不做额外特技）。
  other: { key: 'other', name: '其他', char: '', hpPct: 240, speed: 20, hearts: 1, reward: 1, fromWave: 9 },
  // 2026-12-28 82 号方案 + 用户补充：华雄「铁骑号令」召唤的西凉骑兵（实际先由定军山·夏侯渊持技能）。
  // 不进 ENEMY_TYPE_ORDER / ENEMY_MIXES，只由技能生成；比所有普通兵都快（44 毫格/帧，卒是 34）。
  qibing: { key: 'qibing', name: '西凉骑兵', char: '骑', hpPct: 70, speed: 44, hearts: 1, reward: 1, fromWave: 9999 }
};
var ENEMY_TYPE_ORDER = ['zei', 'zu', 'bing', 'other'];
// 兵种配比表：w 与 ENEMY_TYPE_ORDER 一一对应，权重之和 100。
// 第 20 波起沿用 18–20 波配比，血量继续每波 ×1.2。
var ENEMY_MIXES = [
  { from: 1,  to: 2,    w: [100, 0,  0,  0] },
  { from: 3,  to: 5,    w: [70,  30, 0,  0] },
  { from: 6,  to: 8,    w: [45,  30, 25, 0] },
  { from: 9,  to: 11,   w: [30,  25, 25, 20] },
  { from: 12, to: 14,   w: [25,  25, 30, 20] },
  { from: 15, to: 17,   w: [20,  25, 30, 25] },
  { from: 18, to: 9999, w: [15,  25, 30, 30] }
];

// 15 个敌方技能（Ⅰ 档初值）。通用成长（每升一档 Ⅰ→Ⅱ→Ⅲ→Ⅳ）：
//   CD −1 秒（最低 6 秒）、持续 +1 秒、幅度 +3%；多目标技能在 Ⅲ/Ⅳ 档目标 +1（不超过 maxTargets）。
// warn = 预警帧数（20 帧 = 1 秒；魅惑桃花预警 2 秒 = 40 帧）。
// 2026-12-28 82 号方案 + 用户补充：
//   - 张宝「招魂」复活的小兵变成“尸”字：速度更快、血量更厚（不再是 30% 血的原兵）。
//   - 新增「铁骑号令」召唤西凉骑兵：1–5 只随波次递增（第 5 波 1 只、10 波 2 只、15 波 3 只、20 波 4 只、25 波起 5 只），
//     骑兵等级/血量随当波成长，速度 44（全场最快）。
// 2026-12-28 WD-174 守关将技能间隔重排（用户提出「平均 5 秒一次怎么样」）：
//   原版一手计时证据只到第 1~6 波（没有守关将出场），原版间隔记为 [未核实]；82 号旧稿把 140–280 帧错按 60 帧/秒
//   换算成「2.3–4.7 秒」，按本游戏 20 帧/秒实际是 7–14 秒，特此更正。新表按「一次循环 = 预警 warn + 冷却 cd」设计：
//   15 个技能平均循环 = 1515 / 15 = 101 帧 ≈ 5.05 秒；轻技能约 4 秒（噬兵/招魂），
//   常规约 5~5.5 秒，重型约 6~6.25 秒（魅惑/封印/铁骑）。地图档位每高 1 档再减 2 帧（0.1 秒），
//   所以 Ⅰ~Ⅳ 档整体平均约 5.0 / 4.9 / 4.8 / 4.7 秒，整体约 4.9 秒 ≈ 用户要的「平均 5 秒一次」。
// 2026-12-28 WD-175 降级变形：被命中的小兵变成「另一个兵种」并降 1 级。
//   确定性对照（不用随机数、不抽 RNG）：刀⇄弓、枪⇄矛，锤→刀、骑→枪、弩→弓；保证变形后一定不是原兵种。
var BOSS_MORPH = { dao: 'gong', gong: 'dao', qiang: 'mao', mao: 'qiang', chui: 'dao', qi: 'qiang', nu: 'gong' };
// 2026-12-28 WD-175：技能真正命中时间对齐飞行轨迹——带弹道的技能用 lag（帧）表示飞行时间，
//   飞行结束后才结算并触发命中效果；冷却从落地开始扣（executeBossCast 里 cd 减 lag），总循环仍≈5.05 秒。
//   meihuo 参考九尾妖狐 E（粉色桃心慢速飞行）；xuanyun 改名「击晕」并参考剑魔第三段 Q 跳斩；
//   yaji 改名「降级变形」（变兵种 + 降 1 级）；huoqong 按要求固定「攻速 -50% 持续 3 秒」（不随地图档位放大）。
// 2026-12-28 WD-176：每个技能加 hint（守关将登场提示里的一句话效果说明，玩家没点名细节，按当前有效规则写成工作默认）；
//   BOSS_CAST.hintMs=3000：提示出现后 3 秒自动关闭（只读展示，不改规则）。
// 2026-12-28 WD-179（用户原话）：魅惑命中后原地变成带粉心的敌兵，穿越格子径直走向貂蝉身后再沿路径进攻；
//   joinBehind = 落点距貂蝉身后的毫格（1000 = 1 格）；crossSpeed = 跨格飞行速度（毫格/帧，20 帧/秒，80 = 每秒 1.6 格，工作默认待确认）。
var BOSS_SKILLS = {
  meihuo:    { name: '魅惑',     cd: 80,  warn: 40, lag: 16, targets: 1, maxTargets: 1, speed: 20, hpPct: 200, maxTargetLevel: 2,
               joinBehind: 1000, crossSpeed: 80,
               hint: '桃心命中一名最弱小的我方小兵，原地变成带粉心的敌兵，穿过棋盘到貂蝉身后再沿路径进攻' },
  shibing:   { name: '噬兵回血', cd: 60,  warn: 20, lag: 13, targets: 1, maxTargets: 1, healPct: 8,
               hint: '卷走并吞掉一名我方小兵，同时回复敌将自身生命' },
  hunluan:   { name: '混乱',     cd: 70,  warn: 20, lag: 12, dur: 60,  targets: 1, maxTargets: 2,
               hint: '紫色漩涡命中我方小兵，数秒内无法出手' },
  xuanyun:   { name: '击晕',     cd: 75,  warn: 20, lag: 13, dur: 80,  targets: 1, maxTargets: 2,
               hint: '巨剑跃起砸落，命中我方小兵并使其数秒内无法出手' },
  fengyin:   { name: '封印',     cd: 105, warn: 20, lag: 15, targets: 1, maxTargets: 1, maxSealed: 1,
               hint: '符纸永久封住一名我方小兵，使其无法出手（拖回兵营才解除）' },
  suoge:     { name: '锁格',     cd: 80,  warn: 20, lag: 14, dur: 120, targets: 1, maxTargets: 3, capLow: 2,
               hint: '把我方空白格直接变成不可用格数秒，期间不能在那些格子放兵或合成' },
  fuhuo:     { name: '招魂',     cd: 60,  warn: 20, lag: 13, targets: 1, maxTargets: 1, hpPct: 150, speedPct: 150, char: '尸', perWave: 2,
               hint: '把本波阵亡的小兵从原地复活成「尸」字，血量更厚、移动更快' },
  huangtian: { name: '黄天',     cd: 80,  warn: 20, dur: 100, speedPct: 12, regenPct: 0.8,
               hint: '数秒内敌方小兵移速加快，敌将每秒回复生命' },
  jiangyu:   { name: '降雨',     cd: 85,  warn: 20, dur: 120, spdPct: 12,
               hint: '降雨数秒，我方全体小兵攻速下降（字牌上会有水光雨滴）' },
  yaji:      { name: '降级变形', cd: 75,  warn: 20, lag: 13, targets: 1, maxTargets: 1, levelCut: 1, morphMap: BOSS_MORPH,
               hint: '红紫法阵把一名我方小兵变成另一个兵种，并降 1 级' },
  duanliang: { name: '断粮',     cd: 85,  warn: 20, dur: 100,
               hint: '断粮数秒，期间击杀敌人不会掉落馒头' },
  jushou:    { name: '据守',     cd: 85,  warn: 20, dur: 160, shieldPct: 10,
               hint: '敌将获得按最大生命计算的护盾，期间更耐打' },
  qixi:      { name: '奇袭',     cd: 80,  warn: 20, lag: 13, count: 2, spawnPct: 50, type: 'zu',
               hint: '在路径中点召出 2 个「卒」继续进攻' },
  huoqong:   { name: '火攻',     cd: 70,  warn: 20, lag: 11, dur: 60,  atkSpdPct: 50, flatDur: true, flatMag: true, targets: 1, maxTargets: 2,
               hint: '火球命中我方小兵，攻速降低 50%，持续 3 秒' },
  tieji:     { name: '铁骑号令', cd: 95,  warn: 30, perWaveCount: 1, maxCount: 5, maxAlive: 8, spawnBack: 70, spawnGap: 40, type: 'qibing',
               hint: '按波次召出 1～5 只西凉骑兵，从敌将身后冲出进攻' }
};
// 档位缩放（tierIndex = 地图档位 1..4 减 1）：新间隔下每档只减 2 帧（0.1 秒），最低 40 帧
var BOSS_TIER = { cdCut: 2, cdMin: 40, durAdd: 20, magPct: 3, multiFrom: 2, multiAdd: 1 };
var BOSS_CAST = { firstDelay: 30, flashTicks: 24, travelMs: 620, impactMs: 500, hintMs: 3000 };   // 出场后 1.5 秒首次施放；施放动作残留 1.2 秒；技能飞行轨迹约 0.62 秒、命中爆开约 0.5 秒（只影响画面）；守关将登场提示 3 秒自动关闭

// 2026-12-28 82 号设计（用户批准）：守关将四档速度 + 走路步态。
// 逻辑帧 20 帧/秒，1000 毫格 = 1 格；speed 36 = 0.72 格/秒，比最快小兵卒（34 → 0.68 格/秒）快。
// 摇摆只做表现：核心 e.x/e.y 仍沿路线中线，e.ox/e.oy 只是绘制偏移；16 格整数表，核心不用三角函数。
var BOSS_SPEED_TIERS = {
  fast:  { key: 'fast',  name: '快',   speed: 36, gait: 'fast' },
  mid:   { key: 'mid',   name: '中',   speed: 24, gait: 'mid' },
  slow:  { key: 'slow',  name: '慢',   speed: 16, gait: 'slow' },
  heavy: { key: 'heavy', name: '极慢', speed: 12, gait: 'heavy' }
};
var BOSS_GAIT = {
  // 2026-12-28 按 20 帧/秒校准周期：periodTicks 取 16 的倍数，实际一个完整来回 = 16×floor(periodTicks/16) 帧
  // 快 16 帧(0.8s) / 中 32 帧(1.6s) / 慢 48 帧(2.4s) / 极慢 64 帧(3.2s)，避免沿用 60 帧/秒假设导致摇摆过慢
  fast:  { ampMilli: 110, tilt: 0.10, bob: 0.05, periodTicks: 16 },
  mid:   { ampMilli: 150, tilt: 0.13, bob: 0.06, periodTicks: 32 },
  slow:  { ampMilli: 190, tilt: 0.16, bob: 0.08, periodTicks: 48 },
  heavy: { ampMilli: 240, tilt: 0.20, bob: 0.10, periodTicks: 64 }
};
var BOSS_GAIT_TABLE = [0, 16, 30, 42, 50, 54, 50, 42, 30, 16, 0, -16, -30, -42, -50, -54];
var BOSS_GAIT_PEAK = 54;

// 2026-12-28 WD-173 技能节奏与控场红线（用户确认版）：
//   技能要“命中攒满 + 冷却到点 + 本波次数没用完”三道门；越往后敌方坚持越久，输出技能冷却逐段缩短（24s→18s→14s），
//   硬控类始终 30 秒且每波最多 1 次；第 1~12 波每将每波最多 1 次技能（第10波黄忠最多 1 次），
//   第 13~17 波最多 2 次，第 18 波起黄忠/输出将每波至少能放 2 次（冷却14秒＜一波约22秒）。
//   控制类技能绝不滚雪球，配合控制免疫与击退递减保证敌人始终缓步推进。
var HERO_PACE = {
  midFrom: 13,
  lateFrom: 18,
  cdEarlyTicks: 480,     // 24 秒（1~12 波）
  cdMidTicks: 360,       // 18 秒（13~17 波）
  cdLateTicks: 280,      // 14 秒（18 波起）
  ctrlCdTicks: 600,      // 30 秒（全场硬控/减速类）
  outCapEarly: 1,        // 1~12 波每个武将每波最多 1 次输出技能
  outCapMid: 2,
  outCapLate: 2,         // 18 波起每波最多 2 次（至少 2 次的保底由 14 秒冷却 + 波次时长保证）
  ctrlCap: 1,            // 硬控类每波最多 1 次
  ctrlKinds: ['slowAll', 'warlordKill', 'feiRoar', 'skySpears']
};

// 2026-12-28 审查 F2：合并旧的两套敌人表——普通兵/骑兵只看 ENEMY_TYPES，守关将看 BOSS_CFG，
// 血量每级系数写进 WAVES.hpPerLevel，不再保留无人使用的 ENEMIES.zei 旧壳。
var BOSS_CFG = {
  char: '将', hpMult: 10, speed: 16, hearts: 3,
  // 2026-12-28 审查 C3：按原版转述，击杀守关将 +10 馒头（普通兵仍是 +1）。
  reward: 10
};

module.exports = {
  BOSS_CFG: BOSS_CFG,
  ENEMY_TYPES: ENEMY_TYPES,
  ENEMY_TYPE_ORDER: ENEMY_TYPE_ORDER,
  ENEMY_MIXES: ENEMY_MIXES,
  BOSS_SKILLS: BOSS_SKILLS,
  BOSS_MORPH: BOSS_MORPH,
  BOSS_TIER: BOSS_TIER,
  BOSS_CAST: BOSS_CAST,
  BOSS_NAME_FROM_WAVE: 15,   // 2026-12-28：第 15 波起守关将直接显示上下排列的姓名；第 5/10 波前期将领不显示名字也不显示“将”
  // 2026-12-28 WD-174：用户要求「孙尚香就不要立着了，横着走吧」——只把孙尚香改成横排姓名（不再竖排），其余守关将仍竖排
  BOSS_HORIZONTAL_NAMES: ['孙尚香'],
  BOSS_SPEED_TIERS: BOSS_SPEED_TIERS,
  BOSS_GAIT: BOSS_GAIT,
  BOSS_GAIT_TABLE: BOSS_GAIT_TABLE,
  BOSS_GAIT_PEAK: BOSS_GAIT_PEAK,
  HERO_PACE: HERO_PACE,
  // 2026-12-28 用户要求逐帧拆解 `.example/20261228实机/实战.mp4`（WD-171）：
  //   巨鹿实机第1~6波全部是「贼」，整波同字；波次开始约 t=14/45/68/90/116/142 秒（每波 22~31 秒，约 25 秒一轮）；
  //   视频可见每波约 4~7 只（第1波4~5、第3/4波5~6、第5/6波6~7），不像旧配置那样第10波就堆到12只；
  //   同波相邻约隔 1 格（速度 26 → 约1.5~1.9秒/只），最后一只出来后到下一波约 14~16 秒。
  //   歼灭难度：实机第6波时玩家已有 5 名 Lv2~3 武将，仍不能瞬间清完 6 只贼，但可守住；hpStepPct 20%/波保持不变。
  WAVES: {
    firstDelayTicks: 100,   // 开局准备 5 秒，先看清棋盘
    spawnGapBase: 32,       // 同波两只出生间隔基准：32 − 波数 帧（还会被下面的队列间距下限抬高）
    spawnGapStep: 1,
    spawnGapMin: 8,
    // 2026-12-28 WD-178：用户反馈「一排兵相当紧凑，原版会留队列空间」。
    // 同波相邻两只至少隔约 0.95 格：按本波兵种速度换算最少间隔帧 = ceil(950 / speed)。
    // 例如贼26→37帧(1.85秒)、卒34→28帧(1.4秒)、兵21→46帧(2.3秒)、其他20→48帧(2.4秒)。
    spawnSpacingMilli: 950,
    bossSpawnSpacingMilli: 1300,   // 守关将登场前与上一只普通兵留约 1.3 格，别和大字叠在一起
    // 2026-12-31 第二次调参（用户裁决：搭档偏置最多 10%~20%，不能靠强制裁决分胜负，天劫裁决选 B「后段成长拉陡、自然分胜负」）：
    //   偏置从 95% 降到 20% 后武将成型变慢、一局只剩 1~2 将，原曲线（前段 +8%、第 12 波起 +15%）下 20 局有 8 局不到 150 秒就输。
    //   重定曲线：前期放缓给运气差的一方留时间（每波 +4%、每波兵数 4→3、每级血量系数 3→2、敌方升 1 级所需波数 4→6），
    //   第 16 波起每波血量 +40% 收尾，让胜负在 21~28 波之间自然打出来（心被打光），不靠第 30 波裁决。
    //   实测（新档 AI 对 AI，minLevel=2，seed 1 起）：无技能 20 局均 8.4 分钟 / 最长 13.1 / 均 21.9 波 / 裁决 0；
    //   3 被动技能 16 局均 10.0 分钟 / 最长 11.9 / 均 24.7 波 / 裁决 0；
    //   5 星 5 技能 16 局均 11.3 分钟 / 最长 13.2 / 均 27.3 波 / 裁决 0。52 局里 2 局不到 150 秒（96 秒、119 秒，都是运气一边倒）。
    waveGapTicks: 180,      // 上一波最后一只出完后到下一波开始：9 秒（配合数量约 18~22 秒一轮）
    countBase: 3,
    countStep: 1,
    countStepWaves: 2,      // 每 2 波数量 +1：第1波3~4、第3波4~5、第5波5~6、第10波7~8、第15波10~11、第20波封顶12
    countCap: 12,
    countJitter: 1,
    levelBase: 2,           // 新存档的敌方波次最小等级（v0.6.26 起胜负会改存档 minLevel，范围 1..levelMax）
    levelStepWaves: 6,      // 每 6 波才升 1 级（2026-12-31 由 4 改 6：前 12 波保持 2~3 级，弱阵容也能撑过中段）
    levelMax: 6,
    levelJitterPct: 35,
    hpPerLevel: 2,          // 普通敌兵每级基础生命系数（2026-12-31 由 3 改 2，配合低偏置调低整体血量）
    hpStepPct: 4,           // 前 15 波每波生命复利增长 4%（2026-12-31 由 8% 再下调）
    // 2026-12-30 T4 的后段破局成长（第 10 波起 +150%/波）已于 2026-12-31 撤销——太猛，对局 11~12 波就结束，
    // 13 波以后的技能节奏、15 波起守关将显示名字、30 波天劫裁决都看不到。
    // 2026-12-31 第二轮（用户选「天劫裁决 B」）：后段成长拉陡，但拐点从第 12 波挪到第 16 波、幅度改 +40%/波，
    // 只负责在 21~28 波把强弱双方自然打穿；实测三场景 52 局没有一局走到第 30 波强制裁决。
    // 把 hpRampFromWave / hpRampPct 置 0 即关闭，全程沿用 hpStepPct。
    hpRampFromWave: 16,
    hpRampPct: 40,
    bossEvery: 5,
    knockGuardTicks: 160,   // 2026-12-28 WD-173：防连退 5→8 秒，敌人不能被推得走不动
    // 硬控（眩晕/冻结）：控制结束后的免疫期 + 波次抗性，第 30 波完全免疫
    ccImmTicks: 160,        // 1~20 波：控制结束后 8 秒免疫
    ccImmMidTicks: 200,     // 21~25 波：10 秒
    ccImmHighTicks: 240,    // 26~29 波：12 秒
    bossCcPct: 50,          // Boss 控制时长再减半
    bossImmuneWave: 21,     // 第 21 波起 Boss 免疫硬控
    ccImmuneWave: 30,       // 第 30 波所有敌人免疫硬控
    knockDiminish: [100, 50, 25],   // 同一敌人连续被击退：100%→50%→25%→0，12 秒不挨推后重置
    knockResetTicks: 240,
    // 推进保底：连续 8 秒没有向前推进就获得 6 秒“破军”（免疫控制/击退并加速 30%），保证始终缓步推进
    stallAfterTicks: 160,
    stallRushTicks: 120,
    stallSpeedPct: 130,
    finalWave: 30,          // 2026-12-28 WD-173：最多打到第 30 波，不再开第 31 波
    finalJudgeDelayTicks: 500,  // 第 30 波最后一只出完后最多再等 25 秒强制裁决
    maxTicks: 18000         // 2026-12-31：整局硬上限 15 分钟（18000 帧 = 900 秒）；到点无论打到第几波都按同一套裁决规则分胜负
  }
};
