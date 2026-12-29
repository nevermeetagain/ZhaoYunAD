'use strict';
// 战斗表现层的动画参数（2026-12-21 v0.6.12「文字笔画幻化武器」；2026-12-22 v0.6.16 按一手 24fps 抽帧重做）。
// 只影响画面：时长、阶段划分、并发上限、落点同步都在这里调，不改任何规则/数值。
// 依据：原版体验视频抽帧（见 docs/02-需求/47 逐帧表与 48 越界优化方案；实施记录见 52）。

module.exports = {
  // 同时在播的笔画动画上限（超出丢最旧，防止低端机堆积）
  maxAnims: 32,
  // 多目标技能：每目标 1 支、最多 8 支、默认间隔 70ms（马超虎头湛金枪技能按一手帧成对齐射，见 game.js）
  staggerMs: 70,
  maxMulti: 8,
  // 命中反馈（墨溅/金爆）在飞笔抵达时才播；伤害数字仍按规则事件即时产生
  hitSync: true,
  // 兵种字骨架在棋盘格内的占位：box 为格子边长的比例
  glyphBox: 0.62,
  // v0.6.17 缺笔裁切比例（始终用同一张系统行楷字图裁切，不换字体、不用骨架重画字身）：
  // 枪：木字旁约在字图左侧 38%，离格后只显示右侧的「仓」，回格时木旁从左侧长回；
  // 锤：钅旁约在字图左侧 30%，摇锤/抛出期只显示右侧的「垂」，砸地后恢复整字。
  crop: { qiangWood: 0.38, chuiJin: 0.30, maoPie: 0.30, nuGong: 0.60 },
  // 2026-12-22 v0.6.16 格宽归一化硬约束（WD-99；单位：毫格，1 格 = 1000）
  // 目的：起手/蓄力阶段 100% 留在源格；离格只允许细线/短弧；实体兵器有明确上限，不再跨 4~5 格压屏。
  bounds: {
    sourceCell: [0, 1000],
    weaponMax: 850,       // 小兵实体兵器/箭长度上限（0.85 格）
    lineMaxW: 60,         // 离格细线/箭杆最大视觉宽度（0.06 格）
    heroMax: 1000,        // 武将实体兵器（金枪）基础长度上限（1.00 格）
    bigScale: 1.10,       // 仅武将/技能放大；小兵不随 big 放大（原 1.25 → 1.10）
    hitClamp: true,       // 命中淡出期尖端不超过目标格中心
    // 锤（47 §6 用户自设计，保留动作语义只收敛尺寸，WD-101）
    // 2026-12-26 v3「出手必达」（77 号文档 3.2，用户评测清单「长武器都能触碰到敌军」）：13 将近战兵器出手时的本体上限，
    // 本体不够长的部分由细杆补到敌人字前（细杆最宽 0.045 格）。已确认 6 位仍用各自的专项上限。
    // 2026-12-27：枪系出手延伸到「射程 2 格 + 半格出手」= 2500 毫格（持大戟/长戟类 2700），不再无限伸向远处敌人
    //   典韦锤系是近战 1 格 + 半格，本体上限 900；剑系 1 格 + 半格，上限 1500
    v3Body: { jian: 1500, qiang: 2500, mao: 2700, chui: 900, dao: 1900 },
    v3ShaftW: 45,         // 细杆最大视觉宽度（0.045 格）
    hammerMax: 600,       // 锤总长上限（0.60 格）
    hammerHeadMax: 320,   // 锤头高上限（0.32 格）
    // 矛（47 §6 用户自设计，保留后弯蓄力+直线穿刺与距离伤害，只收敛尺寸）
    thrustMin: 550,       // 刺出长度下限（0.55 格）
    thrustMax: 900,       // 刺出长度上限（0.90 格）
    thrustMaxW: 48        // 刺出笔总宽上限（0.048 格 ≤ 0.05 格）
  },
  // 六个兵种 → 出手模型（WD-100；锤/矛保留 47 §6 用户自设计）
  //   morphSlash   刀：按原版一手帧复刻——同字图拆出「撇」，绕上端旋转拉长向上甩；横折钩锚定微倾；
  //                先长蓄力 280ms → 50ms 瞬间弹回 → 回弹同帧扫出两条细金月牙+细黑斩线；无飞行物
  //   bowWarp      弓：整字拉弯成 W/双弧弓 + 下拉细线 → 射小号细线墨箭 → 回正
  //   muArrow      枪：木字旁整组化作黑毛笔箭 → 脱离后原格只剩「仓」→ 穿格命中 → 木旁从左侧长回
  //   attachedLine 骑：整字不动，从右上「一」横画末端附着伸出极细墨线（小箭头+短羽）→ 命中收回
  //   hammer       锤：金字旁（钅）竖钩长出铁锤 → 脑后摇锤蓄力 → 抛出 → 砸地冲击环+碎土
  //   thrust       矛：字身整体后弯蓄力 → 撇笔直线穿刺（距离越远刺得越长）→ 命中长回
  troopKind: {
    dao: 'morphSlash',
    gong: 'bowWarp',
    qiang: 'muArrow',
    chui: 'hammer',
    mao: 'thrust',
    qi: 'attachedLine',
    // 2026-12-27 用户裁决：弩兵默认轻弩；装备弩车（nuKind:'heavy'）时由 battle/game 动态改用 nuHeavy。
    nu: 'nuLight'
  },
  // 2026-12-23 v0.6.23 方案 A：逻辑层结算命中用的延时表（毫秒）。
  // core/battle.js 只读这里决定「哪一逻辑帧扣血/眩晕/击退」，保证和 animation 命中同帧；
  // 数值必须与 stroke-geom.timelineOf(kind) 的 hitAt/total 完全一致（test/anim.js 会逐项校验）。
  hitMs: {
    morphSlash:   { hitAt: 330, total: 460 },
    bowWarp:      { hitAt: 400, total: 640 },
    muArrow:      { hitAt: 320, total: 710 },
    attachedLine: { hitAt: 600, total: 720 },
    hammer:       { hitAt: 560, total: 720 },
    thrust:       { hitAt: 610, total: 1020 },
    // 2026-12-27 弩兵（80 号设计 HTML，严格对齐）：轻弩 580ms 命中/总 900；重弩首段 560ms 命中（之后每 50ms 一段）/总 1200
    nuLight:      { hitAt: 580, total: 900 },
    nuHeavy:      { hitAt: 560, total: 1200 },
    seed:         { hitAt: 540, total: 740 },
    guanjian:     { hitAt: 620, total: 900 }
  },
  // 每种出手方式的时间线（毫秒）；hitAt 是飞笔/月牙/落点抵达目标的时刻（见 stroke-geom.timelineOf）
  timeline: {
    // 刀：一手 83.836–84.252s（约 450ms）：蓄力甩撇 280ms → 50ms 弹回（同帧出月牙）→ 余波 130ms
    morphSlash: { warp: 280, snap: 50, settle: 50, fade: 80 },
    // 弓（定稿 640ms）：待机 50 → 拉弯成弓 160 → 撒放 40 → 叶形头墨箭飞 150 → 命中 80 → 回正 160
    bowWarp: { idle: 50, pull: 160, release: 40, fly: 150, hit: 80, settle: 160 },
    // 枪（定稿 710ms）：完整枪待机 80 → 后坐蓄势 120 → 仓前冲木旁化直矛戳 120 → 顶住 90 → 拔回 100 → 木旁长回 120 → 归位 80
    muArrow: { idle: 80, coil: 120, thrust: 120, hold: 90, retract: 100, regrow: 120, settle: 80 },
    // 骑（定稿 720ms）：待机 80 → 字格内马旁上抬/奇上马背 130 → 马旁落地 70 → 路径上马+骑兵+长矛冲锋 320 → 回位 80 → 收尾 40
    attachedLine: { idle: 80, lift: 130, land: 70, charge: 320, settle: 80, fade: 40 },
    // 锤：脑后摇锤蓄力（windup 340，含左右各一次摆动）→ 抛出（throw 220）→ 砸地冲击（impact 160）
    hammer: { windup: 340, throw: 220, impact: 160 },
    // 矛（定稿 1020ms）：待机 60 → 整字长蓄力后仰 380 → 蓄满微颤 60 → 整字猛前倾抛出 110 → 直线穿透命中 120 → 收势 120 → 撇笔长回 130 → 归位 40
    thrust: { idle: 60, coil: 380, hold: 60, throw: 110, hit: 120, recover: 120, regrow: 130, settle: 40 },
    // 2026-12-27 弩兵（80 号设计 HTML）：轻弩 待机 80 → 上弦 300 → 撒放+飞行 200 → 命中 90 → 归位；重弩 待机 80 → 绞盘上弦 360 → 撒放后坐 40 → 木桩穿刺 260 → 归位
    nuLight: { total: 900, hitAt: 580, idle: 80, load: 300, fly: 200, hit: 90 },
    nuHeavy: { total: 1200, hitAt: 560, idle: 80, load: 360, release: 40, fly: 260, stagger: 50, knock: 2000 },
    // 武将神兵：贴卡右缘竖直长出 → 停顿 → 向左上倾 20~35° → 离卡飞 → 命中淡出
    seed: { grow: 200, hold: 60, tilt: 80, fly: 200, hit: 200 },
    // 2026-12-22 原版 12 将独立分镜（见 60 号 §5.4；格宽硬约束同 bounds，辨识靠动作语义不靠体量）
    qiji:      { total: 900, hitAt: 140 },     // 赵云·七进七出：幻象来回突进 14 次（每段分镜 900ms，整段约 2 秒）
    qiangchurulong: { total: 920, hitAt: 600 }, // 赵云专武·枪出如龙：形态变化→赵字/火龙→600ms 路径龙焰命中，灼烧由敌方状态延续
    roar:      { total: 620, hitAt: 120 },     // 张飞/关平·大喝：字身前震 + 三道同心震圈
    leapslash: { total: 680, hitAt: 300 },     // 关羽/张翼·跳斩：跃起重劈 + 扇形刀气
    rocket:    { total: 520, hitAt: 340 },     // 黄忠·火箭烈：多波火箭自上方落下
    holy:      { total: 760, hitAt: 320 },     // 刘备·圣剑：天降金剑 + 十字光裂
    swordrain: { total: 480, hitAt: 280 },     // 黄祖·箭雨：密集细箭，无火无击退
    // 2026-12-23 v0.6.21 新设计 16 将的 8 个专属技能分镜（只改画面，不碰规则数值）
    slowAll:      { total: 1100, hitAt: 300 }, // 刘备·仁德：蓝色仁德波扩散全场 + 目标减速环
    // 2026-12-24 关羽：小兵僵直波 → 「关」字出鞘穿兵 → 回马偃月斩（命中 620ms）→ 斩印
    warlordKill:  { total: 1260, hitAt: 620 },
    // 2026-12-24 张飞：卡面蓄力 → 金红三环 + 卡顶「吼」（命中 260ms）
    feiRoar:      { total: 920,  hitAt: 260 },
    // 2026-12-24 张飞 Lv5 雷蛇：落雷劈向路径入口 → 雷蛇沿路径横扫 → 斗前爆闪（每局一次）
    thunderSnake: { total: 1740, hitAt: 520 },
    whirlLine:    { total: 720,  hitAt: 280 }, // 旧版张飞旋风穿刺（保留分镜，配置已改用 feiRoar）
    skySpears:    { total: 900,  hitAt: 420 }, // 马超·漫天长矛：成群金枪从空中右侧斜插敌军
    skyScatter:   { total: 900,  hitAt: 360 }, // 黄忠·对天散射：对天抛射后抛物线箭群落点
    // 2026-12-25 用户确认 74 号方案：黄忠专武「贯日箭」0-450ms 蓄力 → 450-620ms 巨箭贯穿 → 620-900ms 金线淡出
    guanjian:     { total: 900,  hitAt: 620 },
    executeCombo: { total: 980,  hitAt: 420 }, // 吕布·旧版连招（2026-12-26 起改用 wushuang，保留分镜给旧回放/测试）
    // 2026-12-26 13 将 v3 主动技能（77 号文档 4.2 分镜：1 帧 = 50ms）。规则层的命中时刻写在 core/battle.js castSkill，
    // 这里的 hitAt 必须和它一致（test/v3.js 校验）；total 是整段画面时长。
    wushuang:     { total: 1400, hitAt: 320 }, // 吕布·无双连招：三道戟月（320/520/720ms）+ 760ms 斩杀
    cavalry:      { total: 1500, hitAt: 270 }, // 张辽·铁骑冲锋：骑兵虚影逆着敌军来路冲锋，270ms 撞到第一个
    hammerRain:   { total: 1500, hitAt: 420 }, // 典韦·天降铁锤：每柄锤 420ms 起每 70ms 一柄
    baiyi:        { total: 1300, hitAt: 300 }, // 吕蒙·白衣渡江：白衣蒙字掠过三站（300/360/420ms）
    changqu:      { total: 1500, hitAt: 460 }, // 李典·长驱直入：460ms 主目标，490/530ms 两道枪影
    kurou:        { total: 1700, hitAt: 620 }, // 黄盖·苦肉火计：620ms 火沿路径烧起
    yanren:       { total: 1300, hitAt: 260 }, // 张苞·燕人三连刺：260/420/580ms
    qiaobian:     { total: 1400, hitAt: 360 }, // 张郃·巧变回马枪：360ms 去程、540ms 回程、620ms 再中主目标
    pojun:        { total: 1300, hitAt: 420 }, // 关平·破军震地：420ms 主目标、440ms 周围
    huxiao:       { total: 1300, hitAt: 380 }, // 关兴·虎啸锁喉：380ms 一记极快的直刺
    gongxin:      { total: 1600, hitAt: 360 }, // 马谡·攻心：360ms 起敌人转身倒退 1 格（16 帧走完）
    jianyu:       { total: 1400, hitAt: 380 }, // 黄祖·箭雨：380ms 起每 60ms 一支
    lianzhu:      { total: 1500, hitAt: 300 }, // 马忠·连珠箭：300/400/500/600ms 四箭
    // 2026-12-26 武器技能（规则层在普攻命中后 540ms 落下，和神兵位出手的飞行时间一致；多段的见各条）
    tiaoshuai:    { total: 1400, hitAt: 540 }, // 方天画戟·挑摔：540ms 5 倍伤害，710ms 落地砸倒一片
    langhao:      { total: 1500, hitAt: 200 }, // 狼牙棒·狼嚎 / 虎啸战刀·虎啸：200ms 声波扩开，友军格子闪金边
    swordart:     { total: 1500, hitAt: 540 }, // 剑类·君子剑 / 小人剑
    lihua:        { total: 1600, hitAt: 660 }, // 梨花枪：660ms 起每 55ms 一朵
    dugu:         { total: 1400, hitAt: 200 }, // 独孤九剑：200ms 起每 60ms 一个
    firevolley:   { total: 1500, hitAt: 540 }, // 诸葛连弩：10 支火箭每 45ms 一支
    feiqiang:     { total: 1400, hitAt: 400 }, // 龙胆亮银枪：飞枪 400ms 起每 60ms 一支
    eagle:        { total: 2000, hitAt: 560 }, // 射雕弓：老鹰 560ms 起每 230ms 撞到一个
    firedragon:   { total: 1500, hitAt: 300 }, // 铁胎弓：火龙点燃路径
    ricochet:     { total: 1400, hitAt: 720 }, // 霸王弓：弹射
    meteor:       { total: 1300, hitAt: 540 }, // 七星刀·流星雨
    hutou:        { total: 1400, hitAt: 540 }, // 虎头湛金枪：3 个枪阵
    gouliao:      { total: 1400, hitAt: 540 }, // 钩镰枪：钩倒
    heavy:        { total: 1200, hitAt: 540 }, // 绿装重击
    pierceBack:   { total: 1300, hitAt: 620 }, // 长枪：刺穿身后敌人
    bladeWave:    { total: 1300, hitAt: 540 }, // 三尖刀·刀气
    goldHit:      { total: 600,  hitAt: 0   }  // 古锭刀：首击得馒头
  },
  // 2026-12-23 v0.6.21 新设计 16 将逐将普攻分镜（只影响表现层；规则与数值仍在 config/units.js / core）。
  // shape = 专属兵器轮廓（stroke-draw.drawWeapon）；motion = 纯几何动作族（stroke-geom.evalHeroAttack）。
  // 每位武将独立 kind = 'ha_' + id，时长/命中点各自独立，不再共用 seed 740ms 模板。
  heroAtk: {
    liubei:     { shape: 'xuanyuan',     motion: 'zySlash',     total: 560, hitAt: 300 }, // 同原版张翼一手帧：剑固定在卡片左侧，剑柄靠卡边（握在手上），剑身向左外方上举→斜劈 + 金色龙形剑气；字卡不跃起
    // 2026-12-24 关羽：绕卡整圈旋转横扫 + 柔边墨烟环（无黑色波浪条纹），命中 300ms
    guanyu:     { shape: 'qinglong',     motion: 'spinSweep',   total: 660, hitAt: 300 },
    // 2026-12-24 张飞：「张」「飞」字一起跃起放大 1.28 → 落地压小 0.92 → 刺出回弹 1.10（落地震慑）；
    // 「张」字握矛柄 → 丈八蛇矛变长直刺首个敌人（伸长 165-310、停顿到 500、收回 500-620、淡出 680）
    zhangfei:   { shape: 'shemo',        motion: 'zhanbaThrust', total: 680, hitAt: 245 },
    // 2026-12-24 马超二次设计：沿用最初版赵云普攻方案（绕卡旋转 + 巨型贯穿光束），并按纠错朝当前目标方向出手
    // 2026-12-25 用户确认设计图落地：光束命中提前到 480ms（绕卡金环 0-30ms 起势、30-480ms 扫完），总时长仍 900ms
    machao:     { shape: 'goldSpear',    motion: 'spinBeam',    total: 900, hitAt: 480 },
    huangzhong: { shape: 'luoriBow',     motion: 'bow',         total: 640, hitAt: 470 }, // 同原版黄忠：拉弓射落日箭
    zhaoyun:    { shape: 'silverSpear',  motion: 'rapidThrust', total: 660, hitAt: 525, stabs: [75, 225, 375, 525] }, // 同原版赵云：朝目标频繁 4 连刺，每刺直线贯穿；射程同枪兵
    lvbu:       { shape: 'halberd',      motion: 'v3Reach',     total: 1100, hitAt: 150, stagger: 150 }, // 2026-12-26 v3「出手必达」：横扫左侧一列，最近的敌人 150ms 先中，之后每 150ms 一个（最近→最远）
    dianwei:    { shape: 'chui',         motion: 'v3Reach',     total: 700, hitAt: 500 }, // 2026-12-26 v3「出手必达」：举过脑后 → 加速抡下，500ms（帧 10）命中
    zhangliao:  { shape: 'hookSpear',    motion: 'v3Reach',     total: 700, hitAt: 340 }, // 2026-12-26 v3「出手必达」：后坐 → 伸到目标，340ms（帧 7）命中
    lvmeng:     { shape: 'jian',         motion: 'v3Reach',      total: 600, hitAt: 250 }, // 2026-12-26 v3「出手必达」：双剑交叉，250ms（帧 5）命中（外观按装备双股剑的 look）
    lidian:     { shape: 'pearSpear',    motion: 'v3Reach',     total: 700, hitAt: 340 }, // 2026-12-26 v3「出手必达」：直刺，340ms（帧 7）命中
    huanggai:   { shape: 'jian',         motion: 'v3Reach',      total: 550, hitAt: 250 }, // 2026-12-26 v3「出手必达」：斜劈，250ms（帧 5）命中（外观按装备青釭剑的 look）
    zhangbao:   { shape: 'ironSpear',    motion: 'v3Reach',     total: 700, hitAt: 340 }, // 2026-12-26 v3「出手必达」：直刺，340ms（帧 7）命中
    zhanghe:    { shape: 'pearSpear',    motion: 'v3Reach',     total: 700, hitAt: 340 }, // 2026-12-26 v3「出手必达」：默认梨花枪，直刺 340ms 命中
    guanping:   { shape: 'hookSpear',    motion: 'v3Reach',     total: 700, hitAt: 340 }, // 2026-12-26 v3「出手必达」：默认钩镰枪，范围直刺 340ms 命中（主目标 + 周围半格）
    guanxing:   { shape: 'ironSpear',    motion: 'v3Reach',     total: 700, hitAt: 340 }, // 2026-12-26 v3「出手必达」：默认点钢枪，直刺 340ms 命中
    masu:       { shape: 'kuojian',      motion: 'v3Reach',     total: 700, hitAt: 400 }, // 2026-12-26 v3「出手必达」：回卷直刺，400ms（帧 8）命中（外观按装备龙渊剑的 look）
    huangzu:    { shape: 'bawangBow',    motion: 'bow',         total: 650, hitAt: 480 }, // 2026-12-26 v3：拉弓射箭，480ms（帧 10）命中
    mazhong:    { shape: 'gong',          motion: 'bow',         total: 650, hitAt: 480 }, // 2026-12-26 v3：马忠（默认诸葛连弩），射箭时序同黄祖
    // 2026-12-29 D1 A：张翼回归 20 将，普攻复用原版剑系 zySlash（实际外观按装备武器 look 覆盖，默认龙渊剑=阔剑）
    zhangyi:    { shape: 'kuojian',       motion: 'zySlash',     total: 560, hitAt: 300 }
  },
  // 笔画/武器配色
  colors: {
    ink: '#241c15',
    inkSoft: 'rgba(36,28,21,0.55)',
    shaft: '#2b2858',       // 马超金枪：深蓝紫杆（WD-102；原 #26385c 偏蓝）
    shaftHi: '#4a4680',
    collarBlue: '#3c6ea8',  // 金蓝枪箍里的蓝箍
    gold: '#f2c23e',
    goldHi: '#ffd24a',
    goldSoft: '#e0b04a',    // 月牙斩痕的淡金起色
    goldDeep: '#8a621a',
    wood: '#5a3e22',
    iron: '#2f2a26',
    ironHi: '#6a6258',
    chain: '#3a322a',
    silver: '#dfe6f2',
    silverDeep: '#8f9bb3',
    jade: '#3f8f6d',
    crimson: '#c9302c',
    slowBlue: '#4a7fb5',
    azure: '#5d9fd6'
  },
  // 武将神兵位/锚点（WD-102）：卡片右缘中部，贴边竖直向上长出（一手 87.6–88.9s）
  seed: { anchorX: 1.00, anchorY: 0.45, growFrom: 140, length: 960, tiltDeg: 28 }
};

// 2026-12-26 v3「出手必达」：每位武将默认兵器的类别（v3Reach 按类别取本体上限；运行时先用实际装备武器的类别），
// 以及 13 将近战普攻的出手姿势（pose）——已确认 6 位的 motion 不变，这里只补 cls。
(function () {
  var cls = { liubei: 'jian', guanyu: 'dao', zhangfei: 'mao', machao: 'qiang', huangzhong: 'gong', zhaoyun: 'qiang', lvbu: 'mao', dianwei: 'chui',
    zhangliao: 'qiang', lvmeng: 'jian', lidian: 'qiang', huanggai: 'jian', zhangbao: 'qiang', zhanghe: 'qiang', guanping: 'qiang',
    guanxing: 'qiang', masu: 'jian', zhangyi: 'jian', huangzu: 'gong', mazhong: 'gong' };
  var pose = { lvbu: 'sweep', dianwei: 'smash', zhangliao: 'thrust', lvmeng: 'slash', lidian: 'thrust', huanggai: 'slash', zhangbao: 'thrust',
    zhanghe: 'thrust', guanping: 'thrust', guanxing: 'thrust', masu: 'coil' };
  var ha = module.exports.heroAtk, id;
  for (id in cls) if (ha[id]) ha[id].cls = cls[id];
  for (id in pose) if (ha[id]) ha[id].pose = pose[id];
  // 吕蒙·双股剑：出手时第二把剑反向上撩，与第一把交叉成 X
  if (ha.lvmeng) ha.lvmeng.dual = true;
})();

