'use strict';
// 游戏外壳：界面切换、触屏操作、固定节拍推进、把对局事件变成画面效果。
// 规则都在 core 里；这里只负责"什么时候推一帧"和"把命令递进去"。
// 我方是 boards[0]（棋盘下半），对手是 boards[1]（棋盘上半）。
var cfg = require('./config/index.js');
var metaCfg = require('./config/meta.js');
var animCfg = require('./config/anim.js');
var Battle = require('./core/battle.js').Battle;
var normalizeSkillLoadRaw = require('./core/battle.js').normalizeSkillLoad;
// D4 B：玩家对局所有技能固定 Lv.1。在 game 层入口统一压级，core/battle 引擎本身保留按传入等级模拟的能力（供规则单测/平衡模拟/旧回放使用）。
function normalizeSkillLoad(raw, cfg, admin) {
  var l = normalizeSkillLoadRaw(raw, cfg, admin), keys = ['active', 'passive'], k, i, a;
  for (k = 0; k < keys.length; k++) {
    a = l[keys[k]];
    for (i = 0; i < a.length; i++) if (a[i]) a[i].level = 1;
  }
  return l;
}
var layout = require('./render/layout.js');
var Draw = require('./render/draw.js').Draw;
var rigs = require('./render/stroke-rigs.js');
var strokeGeom = require('./render/stroke-geom.js');
var strokeV3 = require('./render/v3-skills.js');
var hints = require('./hints.js');
var save = require('./save.js');
var meta = require('./meta.js');
var adminMod = require('./admin.js');

var MAX_FX = 80;
// v0.6.23 方案 A：技能独立分镜（与 draw.js 的 HERO_SKILL_KINDS 保持一致），命中事件按它还原落点特效。
var HERO_SKILL_KINDS = {
  qiji: 1, roar: 1, leapslash: 1, rocket: 1, holy: 1, swordrain: 1,
  slowAll: 1, warlordKill: 1, whirlLine: 1, skySpears: 1, skyScatter: 1, executeCombo: 1, cavalry: 1,
  hammerRain: 1, feiRoar: 1, thunderSnake: 1, qiangchurulong: 1, guanjian: 1,
  // 2026-12-26 v3 新技能（画法在 render/v3-skills.js）
  wushuang: 1, baiyi: 1, changqu: 1, kurou: 1, yanren: 1, qiaobian: 1, pojun: 1, huxiao: 1, gongxin: 1, jianyu: 1, lianzhu: 1,
  tiaoshuai: 1, langhao: 1, swordart: 1, lihua: 1, dugu: 1, firevolley: 1, feiqiang: 1, eagle: 1, firedragon: 1,
  ricochet: 1, meteor: 1, hutou: 1, gouliao: 1, goldHit: 1, heavy: 1, pierceBack: 1, bladeWave: 1
};
// 2026-12-26 v3 新技能：每个目标一笔，按节奏错开（毫秒）；最大笔数（避免全场几十个敌人时刷屏）
var V3_DELAY = { baiyi: 60, changqu: 30, jianyu: 60, feiqiang: 60, dugu: 60, firevolley: 45, lihua: 55, eagle: 230, ricochet: 180, meteor: 40 };
var V3_MAX = { wushuang: 12, feiqiang: 12, dugu: 12, lihua: 8, eagle: 6, firevolley: 6 };
var MATCH_MS = metaCfg.META_MATCH.revealMs;   // 与队列超时、外部回调统一使用同一过渡时长（工作默认 3000ms）

// 开局前置阵容净化（不修改玩家存档 p.roster）：剔除实战未解锁或后台停用项，补足到 4 兵种 / 12~15 武将。
// board.charPool()/troopPool() 直接以 battle 收到的 roster 为发牌池，净化后传进去可保证本局池子合法且回放同源。
function sanitizeRosterForBattle(roster, d, admin) {
  var U = cfg.units, i, id, id2;
  var srcT = (roster && roster.troops) || [], srcH = (roster && roster.heroes) || [];
  var troops = [], heroes = [];
  for (i = 0; i < srcT.length && troops.length < 4; i++) {
    id = srcT[i];
    if (U.TROOPS[id] && troops.indexOf(id) < 0 && adminMod.troopOn(admin, id) && meta.canUseTroop(d, id, admin)) troops.push(id);
  }
  for (i = 0; i < U.TROOP_ORDER.length && troops.length < 4; i++) {
    id = U.TROOP_ORDER[i];
    if (troops.indexOf(id) < 0 && adminMod.troopOn(admin, id) && meta.canUseTroop(d, id, admin)) troops.push(id);
  }
  for (i = 0; i < U.TROOP_ORDER.length && troops.length < 4; i++) {
    id = U.TROOP_ORDER[i];
    if (troops.indexOf(id) < 0) troops.push(id);
  }
  for (i = 0; i < srcH.length && heroes.length < 15; i++) {
    id = srcH[i];
    if (U.HEROES[id] && heroes.indexOf(id) < 0 && adminMod.heroOn(admin, id) && meta.canUseHero(d, id, admin)) heroes.push(id);
  }
  // 只在不足 12 时才补候补，绝不把玩家自定的 12 人池撑大
  var prio = meta.rosterPriority || U.HERO_ORDER, pass;
  for (pass = 0; pass < 2 && heroes.length < 12; pass++) {
    for (i = 0; i < prio.length && heroes.length < 12; i++) {
      id2 = prio[i];
      if (!U.HEROES[id2] || heroes.indexOf(id2) >= 0) continue;
      if (pass === 0) { if (!adminMod.heroOn(admin, id2) || !meta.canUseHero(d, id2, admin)) continue; }
      else if (!meta.canUseHero(d, id2, admin)) continue;
      heroes.push(id2);
    }
  }
  if (heroes.length < 12) {
    var fb = meta.defaultRoster({ stars: d.stars, heroShardUnlock: d.heroShardUnlock });
    for (i = 0; i < fb.heroes.length && heroes.length < 12; i++) {
      if (heroes.indexOf(fb.heroes[i]) < 0) heroes.push(fb.heroes[i]);
    }
  }
  return { troops: troops.slice(0, 4), heroes: heroes.slice(0, 15) };
}
var INTRO_MS = 2600; // 开局横幅要停得住（VS 横幅滑入 600ms + 停留 + 滑出 500ms）

function Game(platform) {
  this.p = platform;
  this.data = meta.normalize(save.load(platform), platform.now());
  // 2026-12-29 WD-183：后台管理配置（不存则全部启用）；由 syncAdmin 定期从平台存储同步
  this.admin = adminMod.normalize(null);
  this.adminKey = null;
  this.adminAt = 0;
  this.hasAdminConfig = false;
  this.canvas = platform.createCanvas();
  this.ctx = this.canvas.getContext('2d');
  this.draw = new Draw(platform);
  this.k = 1;
  this.sx = 1;
  this.L = null;
  this.screen = 'home';
  this.overlay = null;
  this.homeAt = 0;          // 进入首页的时间点，驱动首页入场动画
  this.buttons = [];
  this.battle = null;
  this.match = null;
  this.matchAt = 0;
  this.matchToken = 0;
  this.duelInvite = null;       // 好友分享链接带进来的约战码（解析后）
  this.launch = platform.getLaunchQuery ? platform.getLaunchQuery() : {};
  this.skillReplace = null;     // 满槽选槽预览：{ source, idx, id, type, freeByAd }（未成交不扣币，取消保留机会）
  this.skillViewMode = this.data.skillDrawResult ? 'drawResult' : 'shop';   // 'shop' | 'draw' | 'drawResult'
  this.skillBagSlot = null;     // 技能页选中的槽位 { type, index }（配合背包技能装槽/对调/卸下）
  this.bagSel = null;           // 技能页选中的背包技能 id
  this.bagPage = 0;             // 背包分页（0 起）
  this.unlockTab = 'heroes';    // 解锁总表当前分组：heroes / troops / skills / maps
  this.overlayFrom = null;      // 一级来源 overlay（兼容测试与关闭判断；多级返回看 overlayStack）
  this.overlayStack = [];       // 弹窗来源栈 [{screen, overlay}]：支持 战报→阵容→解锁表 逐层原路返回
  this.duelLast = null;         // 本局是好友约战时的结果
  this.duelResultPayload = '';
  this.result = null;
  this.merchantOffer = null;    // 本次结算神秘商人的 3 张候选快照（买完画“已售完”）
  this.wheelSpin = null;        // 随机抽奖转盘动画（只影响画面，奖励已到账）
  this.drawnSkill = null;       // 本局随机抽到的技能（弹窗里的大卡展示）
  this.resultAt = 0;
  this.resultShown = false;
  this.acc = 0;
  this.time = 0;
  this.last = platform.now();
  this.hidden = false;
  this.quiet = false;
  this.touchId = null;
  this.drag = null;
  this.metaDrag = null;      // 局外武器页的拖放状态，和战斗页的 this.drag 完全独立
  this.selected = null;
  this.pickCur = null;
  this.hintCache = { key: '', val: null };
  this.pre = [{}, {}];
  this.poses = [{}, {}];
  this.fx = [];
  this.lockTrans = {};   // 2026-12-28 WD-180：锁格命中过渡起点（key = '半场:格子'，value = 命中时刻 ms）
  this.casts = [];       // 2026-12-26 v3 名字施法：主动技能出手时名字卡上的反馈计时（{b,c,heroId,tier,t,dur}）
  this.anims = [];         // v0.6.12：笔画幻化武器动画记录（字身变形/飞笔层），与 fx（次要特效）分开
  this.toastMsg = null;
  this.toastAt = 0;
  this.banner = null;
  this.bannerAt = 0;
  this.bannerDur = 0;
  this.waveHudAt = 0;      // 2026-12-28：顶部波次名牌换波脉冲结束时间
  this.bossHint = null;    // 2026-12-28 WD-176：守关将登场提示（谁 + 技能 + 效果），3 秒自动关闭
  this.waveBoss = null;    // 2026-12-29 WD-181：守关将波次横幅详情（第X波 / 主将 / 技能名 / 技能描述），分行展示
  this.introT = 0;
  this.benchReveal = null;  // 2026-12-27 征兵刷新：新补的牌按 slots 顺序逐个出现（{ at, slots }）
  this.metaPage = 0;
  this.metaShardPage = 0;
  this.metaSel = 0;
  this.pickupTap = false;    // 本次按下已经点中碎片：抬手时不再触发棋盘点击
  this.rankTab = 'total';
  this.talentTab = 'dao';
  this.talentSel = null;
  this.metaHero = null;
  this.resetAsk = false;
  this.farmerMode = false;
  var self = this;
  platform.onTouchStart(function (pts) { self.touchStart(pts && pts[0]); });
  platform.onTouchMove(function (pts) { self.touchMove(pts && pts[0]); });
  platform.onTouchEnd(function (pts) { self.touchEnd(pts && pts[0]); });
  platform.onTouchCancel(function () { self.drag = null; self.metaDrag = null; self.touchId = null; self.farmerMode = false; });
  platform.onShow(function () {
    self.hidden = false;
    self.last = platform.now();
    self.syncAdmin();
    self.pullAdminConfig(true);
    if (self._audioStarted) self.syncMusic();
  });
  platform.onHide(function () {
    self.hidden = true;
    if (self.p.music) self.p.music(0);
    if (self.screen === 'battle' && self.overlay === null) self.overlay = 'pause';
  });
  platform.onResize(function () { self.resize(); });
  this.resize();
}

// 2026-12-29 WD-183：同步后台管理配置（最多 1 秒轮询一次；后台改完保存后游戏无需重启即生效）
Game.prototype.syncAdmin = function () {
  var raw = this.p && this.p.getAdminConfig ? this.p.getAdminConfig() : null, key;
  this.hasAdminConfig = !!raw;
  key = typeof raw === 'string' ? raw : (raw ? JSON.stringify(raw) : '');
  if (key !== this.adminKey) {
    this.adminKey = key;
    this.admin = adminMod.normalize(raw);
    this.hintCache = { key: '', val: null };
  }
};
Game.prototype.adminRefresh = function () {
  this.syncAdmin();
  return this.admin;
};
// 2026-12-29 WD-184：向服务端拉取后台配置。拉取结果由平台层写入本地存储，
// syncAdmin 每秒轮询自动生效；拉取失败时保留本地缓存，不影响离线开局。
Game.prototype.pullAdminConfig = function (force) {
  var self = this, now = this.p ? this.p.now() : Date.now();
  if (!this.p || !this.p.pullAdminConfig) return;
  if (this._pulling) return;
  if (!force && now - (this._pullAt || 0) < 60000) return;
  this._pulling = true;
  this._pullAt = now;
  this.p.pullAdminConfig(function (ok) {
    self._pulling = false;
    if (ok) self.syncAdmin();
  });
};
Game.prototype.adFree = function () {
  // 免广告：后台白名单内的 uid 或开了“全体免广告”，可直接领广告奖励（如 +2 铲子）
  return adminMod.adFreeFor(this.admin, this.data && this.data.uid);
};
Game.prototype.activeActivities = function () {
  return adminMod.activeActivities(this.admin, this.p ? this.p.now() : 0);
};

Game.prototype.start = function () {
  var self = this;
  this.syncAdmin();
  this.pullAdminConfig(true);
  if (this.p.setupShare) this.p.setupShare('赵云与阿斗（本地复刻）：文字合成守城，来比比谁守得久');
  if (this.p.expose) this.p.expose(this);
  this.handleLaunch();
  // 调试：网页版地址里加 play=1 就直接开一局，方便截图和复现（微信里没有这个开关）
  var dbg = this.p.debugOptions ? this.p.debugOptions() : null;
  if (dbg && dbg.play) this.startMatch();
  function frame() { self.p.requestFrame(frame); self.frame(); }
  this.p.requestFrame(frame);
};

// 好友从分享卡片进来：duel=约战码（弹窗让我应战）/ duelres=好友应战结果（记一条记录）
function safeDecode(text) {
  if (typeof text !== 'string') return '';
  try { return decodeURIComponent(text); } catch (e) { return text; }
}
Game.prototype.handleLaunch = function () {
  var q = this.launch || {}, d, rr;
  if (q.duel) {
    d = meta.parseDuelPayload(safeDecode(q.duel));
    if (d) { this.duelInvite = d; this.overlay = 'duelInvite'; }
    else this.toast('约战链接已失效', 1800);
  }
  if (q.duelres) {
    rr = meta.parseDuelResult(safeDecode(q.duelres));
    if (rr) {
      meta.addDuelRecord(this.data, rr, this.p.now());
      this.persist();
      this.toast('好友应战结果：' + (rr.win ? '好友获胜' : '好友落败') + '（第 ' + rr.wave + ' 波）', 2400);
    }
  }
};

// 声音：第一次点屏幕时再初始化，绕开浏览器的自动播放限制
Game.prototype.audioReady = function () {
  if (this.p.audioInit) this.p.audioInit();
};
Game.prototype.playSound = function (name) {
  var v = this.data.settings.sound / 100;
  if (v <= 0 || !this.p.sound) return;
  this.audioReady();
  this.p.sound(name, v);
};
Game.prototype.syncMusic = function () {
  if (!this.p.music) return;
  if (this.data.settings.music > 0) this.audioReady();
  this.p.music(this.data.settings.music / 100);
};

Game.prototype.resize = function () {
  var st = this.p.stage(), s = layout.W / st.width;
  // 2026-12-28 WD-178：流畅模式（低配手机）压低内部渲染分辨率：
  // 设计宽固定 750，画布内部宽超过 750 后继续加像素肉眼看不出差别，却会让绘制耗时翻倍；
  // 开启流畅模式时把内部宽封顶在 750（390 宽手机约 1.92 倍物理像素，仍清晰），关闭时按设备原始像素比。
  var pr = st.pixelRatio || 1;
  var smooth = !!(this.data && this.data.settings && this.data.settings.smooth);
  if (smooth && st.width * pr > layout.W) pr = layout.W / st.width;
  this.canvas.width = Math.round(st.width * pr);
  this.canvas.height = Math.round(st.height * pr);
  if (this.p.fit) this.p.fit(this.canvas, st);
  this.k = this.canvas.width / layout.W;
  this.sx = s;
  this.L = layout.compute(this.canvas.height / this.k, st.safeTop * s, st.safeBottom * s);
  this.draw.setK(this.k);
};

// ---------- 主循环 ----------
Game.prototype.frame = function () {
  var now = this.p.now(), dt = now - this.last, n = 0, ltk;
  this.last = now;
  if (dt < 0) dt = 0;
  if (dt > 250) dt = 250;
  this.time += dt;
  // 2026-12-29 WD-189：道具仅当天有效——在线跨过本地 0 点时清空技能并落盘
  if (!this.skillsDayAt || now - this.skillsDayAt >= 1000) {
    this.skillsDayAt = now;
    if (meta.ensureSkillsDay(this.data, now)) {
      this.merchantOffer = null;
      this.wheelSpin = null;
      this.skillReplace = null;
      this.bagSel = null;
      this.skillBagSlot = null;
      this.bagPage = 0;
      this.skillViewMode = 'shop';
      this.persist();
      if (this.screen !== 'battle') this.toast('新的一天：今日技能与补给机会已重置', 2200);
    }
  }
  // 2026-12-29 WD-183：每秒同步一次后台管理配置（换页/刷新后生效）
  if (now - this.adminAt >= 1000) { this.adminAt = now; this.syncAdmin(); }
  // 2026-12-29 WD-184：在线期间每 60 秒向服务端拉取一次后台配置
  this.pullAdminConfig(false);
  // 每次回到首页都重放入场动画（覆盖所有返回路径）
  if (this.screen === 'home' && this._lastScreen !== 'home') this.homeAt = this.time;
  this._lastScreen = this.screen;
  if (this.screen === 'match' && this.match) {
    if (this.match.state === 'queue') {
      // 匹配等待超时仍没有外部对手：本地按实力相近区间生成对手（D6：所有玩家可见文案写「匹配实力相近的对手」）
      if (now >= this.match.until) {
        this.matchToken++;
        this.setupMirrorOpp();
        this.match.state = 'reveal';
        this.match.readyAt = now + metaCfg.META_MATCH.revealMs;
      }
    } else if (this.match.state === 'reveal' && now >= this.match.readyAt) {
      this.match.state = 'battle';
      this.beginBattle();
    }
  }
  if (this.overlay === 'intro') {
    this.introT += dt;
    if (this.introT >= INTRO_MS) this.overlay = null;
  }
  // 征兵逐个出现的动画约 0.43 秒，结束后清掉记录，避免一直做无用的判定
  if (this.benchReveal && this.time - this.benchReveal.at > 600) this.benchReveal = null;
  // 2026-12-28 WD-180：锁格过渡记录只保留 0.6 秒，过期清理
  if (this.lockTrans) {
    for (ltk in this.lockTrans) if (this.time - this.lockTrans[ltk] > 600) delete this.lockTrans[ltk];
  }
  // 2026-12-28 WD-176：守关将登场提示到点自动关闭（3 秒）；离开战斗也清掉
  if (this.bossHint && (this.screen !== 'battle' || this.time >= this.bossHint.until)) this.bossHint = null;
  if (this.waveBoss && (this.screen !== 'battle' || this.time >= this.waveBoss.until)) this.waveBoss = null;
  if (this.screen === 'battle' && this.overlay === null && !this.hidden && this.battle && !this.battle.ended) {
    this.acc += dt;
    while (this.acc >= cfg.eco.tickMs && n < 5) { this.acc -= cfg.eco.tickMs; this.step(); n++; }
    if (n >= 5) this.acc = 0;
  }
  this.updateFx(dt);
  // 抽奖转盘：转完后再停留一会儿展示结果，然后自动收起（奖励在开始时就已经到账）
  if (this.wheelSpin && this.time - this.wheelSpin.startAt >= (this.wheelSpin.spinMs || 2200) + (this.wheelSpin.holdMs || 1200)) this.wheelSpin = null;
  if (this.result && !this.resultShown && now >= this.resultAt) { this.resultShown = true; this.overlay = 'result'; }
  this.pickCur = this.drag && this.drag.moved ? this.drag : this.selected;
  this.render(this.acc / cfg.eco.tickMs);
};

Game.prototype.step = function () {
  var bt = this.battle, evs, i, b, e, es;
  for (b = 0; b < 2; b++) {
    es = bt.boards[b].enemies;
    for (i = 0; i < es.length; i++) { e = es[i]; this.pre[b][e.id] = [e.x, e.y]; }
  }
  bt.step();
  if (bt.ended) this.finish();
  if (this.quiet) return;
  evs = bt.events;
  for (i = 0; i < evs.length; i++) this.onEvent(evs[i]);
};

Game.prototype.prevOf = function (b, id) {
  var p = this.pre[b][id];
  return p ? { x: p[0], y: p[1] } : null;
};
Game.prototype.poseOf = function (b, c) { return this.poses[b][c] || null; };

Game.prototype.render = function (alpha) {
  // 弹窗栈按 screen 归属隔离（closeSubOverlay 只弹当前 screen 的项）；不要在 render 里清栈，
  // 否则「同一次点击里切屏 + 连开两层弹窗」会在首帧渲染时把刚压入的栈抹掉。
  this._lastRenderScreen = this.screen;
  var ctx = this.ctx;
  this.draw.overlayPanel = null;
  // 2026-12-28 WD-178：流畅模式真正接入画面层（之前设置里的勾选只存了值、没有生效）
  this.draw.smooth = !!(this.data && this.data.settings && this.data.settings.smooth);
  ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
  this.draw.background(ctx, this.L, this.screen === 'home' ? 'home' : this.screen === 'weapons' ? 'green' : this.screen === 'match' ? 'blue' : 'paper', (this.time - (this.homeAt || 0)) / 1000);
  this.draw.capture = [];
  if (this.screen === 'home') this.buttons = this.draw.home(ctx, this.L, this);
  else if (this.screen === 'match') this.buttons = this.draw.match(ctx, this.L, this);
  else if (this.screen === 'battle') this.buttons = this.draw.battle(ctx, this.L, this, alpha);
  else if (this.screen === 'weapons') this.buttons = this.draw.weapons(ctx, this.L, this);
  else if (this.screen === 'rank') this.buttons = this.draw.rank(ctx, this.L, this);
  else if (this.screen === 'settings') this.buttons = this.draw.settings(ctx, this.L, this);
  else if (this.screen === 'notice') this.buttons = this.draw.notice(ctx, this.L, this);
  else if (this.screen === 'stamina') this.buttons = this.draw.stamina(ctx, this.L, this);
  else if (this.screen === 'taoyuan') this.buttons = this.draw.taoyuan(ctx, this.L, this);
  else if (this.screen === 'skills') this.buttons = this.draw.skills(ctx, this.L, this);
  else if (this.screen === 'talents') this.buttons = this.draw.talents(ctx, this.L, this);
  // 全局二级弹窗出口：阵容 / 签到 / 解锁总表 / 武将详情可从首页、排行榜、战报、武器页任意来源打开。
  // overlayStart 指向本次弹窗按钮起点，tap 只扫弹窗层；overlayPanel 用于点击面板外关闭。
  if (!this.wheelSpin && this.overlay) {
    var ovl = this.overlay, baseLen = this.buttons.length;
    if (ovl === 'roster') {
      this.buttons.overlayStart = baseLen;
      this.draw.roster(ctx, this.L, this, this.buttons);
    } else if (ovl === 'signin') {
      this.buttons.overlayStart = baseLen;
      this.draw.signinPanel(ctx, this.L, this, this.buttons);
    } else if (ovl === 'unlocksBook') {
      this.buttons.overlayStart = baseLen;
      this.draw.unlocksBook(ctx, this.L, this, this.buttons);
    } else if (ovl === 'heroDetail' && this.screen !== 'weapons') {
      this.buttons.overlayStart = baseLen;
      this.draw.heroDetail(ctx, this.L, this, this.buttons);
    }
  }
  // 随机抽奖转盘盖在神秘商人/技能页上面；转动期间隐藏下层按钮，点任意位置可跳过
  if (this.wheelSpin) {
    this.buttons = [];
    this.draw.wheelOverlay(ctx, this.L, this, this.buttons);
  }
  this.visibleText = this.draw.capture.join('|');
  if (this.screen === 'home') this.homeText = this.visibleText;
};

// ---------- 画面效果 ----------
Game.prototype.addFx = function (f) {
  // v0.6.20：支持 delay（多目标错开生效）；负数 t 时绘制跳过，由 updateFx 逐帧推进
  f.t = -(f.delay || 0);
  var q = this.data && this.data.settings ? this.data.settings.quality : 'auto';
  var cap = q === 'low' ? 26 : q === 'medium' ? 48 : MAX_FX;
  // 流畅模式同步收紧同屏特效数量上限，低配手机不会被满屏飞射/飘字拖慢
  if (this.data && this.data.settings && this.data.settings.smooth && cap > 32) cap = 32;
  if (this.fx.length >= cap) this.fx.shift();
  this.fx.push(f);
};
// 2026-12-21 v0.6.11：普通攻击与武器技能共用的"飞射武器"特效工厂（只决定画什么，不改规则）。
// 依据原版视频 74.5–115.7s 抽帧：弓=黑色毛笔箭；枪=金色叶形枪头 + 深蓝枪杆；刀=墨色弯月刃；
// 剑=飞剑（金色为武将）；锤/矛/骑原版未抽到出手帧，按类别区分（推断，见 45 号文档）。
function weaponFx(cls, x1, y1, x2, y2, o) {
  o = o || {};
  if (!cls) cls = 'dao';   // 与 attackStyle 的默认一致：缺武器信息按刀系墨刃兜底
  var f = { x1: x1, y1: y1, x2: x2, y2: y2, dur: o.dur || 300, big: !!o.big, gold: !!o.gold, delay: o.delay || 0 };
  if (cls === 'gong') f.k = 'proj';
  else if (cls === 'jian') { f.k = 'swordfly'; f.gold = o.gold !== undefined ? !!o.gold : true; }
  else if (cls === 'dao') f.k = 'slash';
  else if (cls === 'chui') { f.k = 'smash'; f.dur = o.dur || 360; }
  else if (cls === 'qi') { f.k = 'charge'; f.dur = o.dur || 360; }
  else if (cls === 'mao') { f.k = 'thrust'; f.heavy = true; }
  else { f.k = 'thrust'; f.spear = true; }
  return f;
}
Game.prototype.addWeaponFx = function (cls, x1, y1, x2, y2, o) {
  var f = weaponFx(cls, x1, y1, x2, y2, o);
  this.addFx(f);
  if (f.delay) f.t = -f.delay;   // 多支飞射物错开出手（t 为负时绘制先跳过）
  return f;
};
// 2026-12-23 v0.6.21：把事件解析成武将 id。顺序：武将名 → 事件自带 heroId → 专属武器 id。
// 武将名优先，是因为历史测试/旧事件里武器字段可能与武将本人不一致（如测试故意给黄盖轩辕剑），
// 但「谁在出手」必须由武将本人决定，否则会套错动画分镜。
function heroIdOfEvent(ev) {
  var i, id, h;
  if (ev.hero) {
    for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
      id = cfg.units.HERO_ORDER[i];
      h = cfg.units.HEROES[id];
      if (h && h.name === ev.hero) return id;
    }
  }
  if (ev.heroId && cfg.units.HEROES[ev.heroId]) return ev.heroId;
  if (ev.weapon) {
    for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
      id = cfg.units.HERO_ORDER[i];
      if (cfg.units.HEROES[id].weapon === ev.weapon) return id;
    }
  }
  return '';
}
// 2026-12-21 v0.6.12：攻击来源 → 笔画骨架与兵器轮廓模板。
// 规则只给事件（谁打谁、什么武器、目标在哪），这里决定「从哪一笔/哪个神兵位出来、变成什么形状」。
// 2026-12-23 v0.6.21：武将普攻改用逐将 kind='ha_<id>'（16 将各自分镜）；技能仍走 seed/独立分镜。
function tierOfEvent(ev, hid) {
  var id = hid || (ev && ev.heroId) || '', h, i;
  if (!id && ev && ev.hero) {
    for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
      h = cfg.units.HEROES[cfg.units.HERO_ORDER[i]];
      if (h && h.name === ev.hero) { id = cfg.units.HERO_ORDER[i]; break; }
    }
  }
  h = id && cfg.units.HEROES ? cfg.units.HEROES[id] : null;
  return h && h.quality ? h.quality : '';
}
function sourceInfo(ev) {
  var isHero = ev.unitKind === 'hero' || (!!ev.hero && ev.unitKind !== 'troop');
  var style = attackStyle(ev), hid, ha, tier = '';
  if (isHero) {
    if (ev.t === 'shoot') {
      hid = heroIdOfEvent(ev);
      ha = hid ? animCfg.heroAtk[hid] : null;
      tier = tierOfEvent(ev, hid);
      if (ha) {
        // 2026-12-23 v0.6.22：动作分镜仍用该武将自己的 motion（ha_<id> 不变）；
        // 兵器外观 shape 改由玩家实际装备的武器 look 决定（缺省再退回专属武器/分镜默认）。
        var wlook = '';
        if (ev.weapon && cfg.units.WEAPONS[ev.weapon]) wlook = cfg.units.WEAPONS[ev.weapon].look || '';
        if (!wlook && hid && cfg.units.HEROES[hid]) {
          var dw = cfg.units.WEAPONS[cfg.units.HEROES[hid].weapon];
          wlook = (dw && dw.look) || '';
        }
        return { isHero: true, rig: 'hero', kind: 'ha_' + hid, cls: style, heroId: hid, shape: wlook || ha.shape, tier: tier };
      }
    }
    return { isHero: true, rig: 'hero', kind: 'seed', cls: style, tier: tierOfEvent(ev, '') };
  }
  if (ev.unitType && rigs.hasRig(ev.unitType)) {
    var tkind = animCfg.troopKind[ev.unitType];
    // 2026-12-27 弩兵：形态由装备决定——带弩车（nuKind:'heavy'）走 nuHeavy，其余（含无装备/诸葛连弩）走 nuLight
    if (ev.unitType === 'nu') {
      var wnu = ev.weapon && cfg.units.WEAPONS[ev.weapon];
      tkind = (wnu && wnu.nuKind === 'heavy') ? 'nuHeavy' : 'nuLight';
    }
    return { isHero: false, rig: ev.unitType, kind: tkind, cls: style };
  }
  return null;
}
// 兵种字：发射源锚点 = 字骨架里的 anchor（例如枪的木字旁竖画、刀的撇、骑右上「一」）
function rigAnchor(rig, cx, cy) {
  var a = rigs.anchorOf(rig), box = animCfg.glyphBox * 1000;
  return { x: cx + (a[0] - 50) / 100 * box, y: cy + (a[1] - 50) / 100 * box };
}
// 武将：发射源锚点 = 卡片右上角神兵位（原版 97.6–103.4s 抽帧：金枪从马超卡片右上长出，不是从邻格枪字）
function heroAnchor(bt, b, c, fx, fy) {
  var B = bt && bt.boards ? bt.boards[b] : null, u = (B && c !== undefined && B.cellUnit) ? B.cellUnit[c] : null;
  var cols = bt && bt.map ? bt.map.cols : 8, col, row, ext = 1, dir = 0;
  if (c === undefined || c < 0) return { x: fx, y: fy };
  col = c % cols; row = Math.floor(c / cols);
  if (u) { ext = u.ext || 1; dir = u.dir || 0; }
  if (dir === 1) return { x: col * 1000 + animCfg.seed.anchorX * 1000, y: row * 1000 + ext * 1000 * animCfg.seed.anchorY };
  return { x: col * 1000 + ext * 1000 * animCfg.seed.anchorX, y: row * 1000 + animCfg.seed.anchorY * 1000 };
}
// 武将整组牌面的几何中心（毫格）：逐将普攻的弓弦/字身受力方向以牌面中心为基准，比卡片右缘锚点更自然。
function heroCellCenter(bt, b, c, fx, fy) {
  var B = bt && bt.boards ? bt.boards[b] : null, u = (B && c !== undefined && B.cellUnit) ? B.cellUnit[c] : null;
  var cols = bt && bt.map ? bt.map.cols : 8, col, row, ext = 1, dir = 0;
  if (c === undefined || c < 0) return { x: fx, y: fy };
  col = c % cols; row = Math.floor(c / cols);
  if (u) { ext = u.ext || 1; dir = u.dir || 0; }
  if (dir === 1) return { x: col * 1000 + 500, y: row * 1000 + ext * 500 };
  return { x: col * 1000 + ext * 500, y: row * 1000 + 500 };
}
// 2026-12-26 v3「出手必达」：武将牌占几格、横放还是竖放（v3Reach 据此算牌左下角的握点）
function heroCardShape(bt, b, c) {
  var B = bt && bt.boards ? bt.boards[b] : null, u = (B && c !== undefined && B.cellUnit) ? B.cellUnit[c] : null;
  return u ? { ext: u.ext || 1, dir: u.dir || 0 } : { ext: 1, dir: 0 };
}
Game.prototype.spawnStroke = function (o) {
  var tl = strokeGeom.timelineOf(o.kind), an;
  if (!tl) return null;
  // 2026-12-23 v0.6.22：未显式指定 shape 时，按本次装备武器 look 决定外观
  var shp = o.shape || '';
  if (!shp && o.weapon && cfg.units.WEAPONS[o.weapon]) shp = cfg.units.WEAPONS[o.weapon].look || '';
  // v0.6.23 方案 A：动画总时长超过攻击间隔时按比例加速播放（只影响播放速度，不改规则数值）
  var rate = o.rate || 1;
  if (o.interval && tl.total > o.interval) rate = tl.total / o.interval;
  an = {
    k: 'stroke', kind: o.kind, rig: o.rig, cls: o.cls, b: o.b || 0, c: o.c, t: 0,
    delay: o.delay || 0, dur: tl.total, hitAt: (o.delay || 0) + tl.hitAt, hit: false, rate: rate,
    x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2,
    cx: o.cx, cy: o.cy,
    targets: o.targets || null,
    // 2026-12-24 新技能只读字段：雷蛇路径（毫格折线）/敌人落点快照（供绘制层画沿路雷蛇与爆闪）
    path: o.path || null, pts: o.pts || null,
    mode: o.mode || '', heroId: o.heroId || '', shape: shp, tier: o.tier || '',
    gold: !!o.gold, big: !!o.big, hitBig: !!o.hitBig, skill: !!o.skill, hero: !!o.hero, weapon: o.weapon || '',
    // v0.6.23 方案 A：同步动画由核心命中事件触发反馈；eids 让飞行物在命中前跟随目标当前位置
    fx: o.fx || 0, eids: o.eids || null, seg: o.seg === undefined ? -1 : o.seg,
    synced: !!o.synced,
    // 2026-12-25 马超·漫天长矛设计图落点/时序（只读表现层字段，由 stroke-geom.skySpearLayout 预排）
    spAng: o.spAng, spDelay: o.spDelay, spBack: o.spBack, spLen: o.spLen, spMain: !!o.spMain, spTier: o.spTier,
    // 2026-12-26 v3「出手必达」只读字段：牌宽 / 方向 / 横扫命中顺序
    ext: o.ext || 1, dir: o.dir || 0, order: o.order || null,
    // 2026-12-27 弩兵：发射瞬间锁定射线角（重弩木桩直线贯穿、弩身朝向不随目标移动/被击退而摆动）
    dirAng: typeof o.dirAng === 'number' ? o.dirAng : undefined
  };
  if (this.anims.length >= animCfg.maxAnims) this.anims.shift();
  this.anims.push(an);
  return an;
};
// 核心事件生成的同步动画：带 fx 编号与目标 id，命中反馈由 impact 事件在命中帧统一触发。
Game.prototype.spawnEventStroke = function (ev, o) {
  o.fx = ev.fx || 0;
  // 雷蛇不走逐目标命中事件（毁灭在触发帧一次结算），但同样不能触发通用落点墨溅
  o.synced = !!(ev.fx !== undefined && ((ev.ids && ev.ids.length) || ev.k === 'thunderSnake'));
  return this.spawnStroke(o);
};
// 给带 id 的响特效绑定目标，使其落点跟随目标当前坐标（目标已死则停在最后位置）。
Game.prototype.addFxEvent = function (ev, idx, f) {
  if (ev && ev.ids && ev.ids[idx] !== undefined) { f.b = ev.b || 0; f.eid = ev.ids[idx]; }
  this.addFx(f);
};
Game.prototype.livePos = function (b, eid) {
  var B = this.battle && this.battle.boards ? this.battle.boards[b] : null, i, e;
  if (!B || !B.enemies) return null;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.id === eid && e.hp > 0 && !e.gone) return e;
  }
  return null;
};
// 2026-12-22 v0.6.16：飞笔/月牙/神兵抵达时的命中反馈（墨溅/金爆/锤冲击环/马超技能插地烟星）。
Game.prototype.animHit = function (an) {
  var i;
  // 2026-12-25 用户确认设计图落地：马超普攻/漫天长矛的命中反馈由设计图专用画法自己画（放射金环 / 地面椭圆地波），
  // 这里不再叠通用墨溅/金爆/品阶环，避免和设计图不同步或叠两层。
  if (an.kind === 'skySpears' || an.kind === 'ha_machao') return;
  var tier = an.tier && cfg.units.HERO_TIER_COLORS ? cfg.units.HERO_TIER_COLORS[an.tier] : null;
  this.addFx({ k: 'ink', x2: an.x2, y2: an.y2, dur: 340, small: an.kind !== 'hammer' });
  // 2026-12-27 弩兵命中（80 号设计 HTML）：轻弩＝小墨溅+少量暖星芒；重弩＝木屑飞散+小墨溅
  if (an.kind === 'nuLight') this.addFx({ k: 'nuWarm', x2: an.x2, y2: an.y2, dur: 280 });
  if (an.kind === 'nuHeavy') this.addFx({ k: 'nuWood', x2: an.x2, y2: an.y2, dur: 420, seed: (an.eids && an.eids[0]) || 0 });
  if (an.gold || an.big || an.skill || an.hitBig) {
    this.addFx({ k: 'hitburst', x2: an.x2, y2: an.y2, big: !!(an.big || an.hitBig), dur: 340 });
  }
  // 2026-12-23：普攻命中环按武将品阶色（5★金 / 4★青菁 / 3★紫），只有 5★ 主将出金色
  if (tier && an.kind && an.kind.indexOf('ha_') === 0 && an.kind !== 'ha_liubei') {
    this.addFx({ k: 'ring', x2: an.x2, y2: an.y2, color: tier.ring, dur: 360 });
  }
  if (an.kind === 'hammer') this.addFx({ k: 'ring', x2: an.x2, y2: an.y2, color: 'rgba(90,72,50,0.8)', dur: 320 });
  if (an.kind === 'ha_liubei') {
    // 2026-12-23 刘备专项：剑击落点环 + 碎光（按品阶色：5★金色；换 4★/3★ 剑将走各自品阶色）
    var lbRing = tier ? tier.ring : 'rgba(255,214,74,0.95)';
    var lbSpark = tier ? tier.spark : 'rgba(255,236,150,0.95)';
    this.addFx({ k: 'ring', x2: an.x2, y2: an.y2, color: lbRing, dur: 380 });
    this.addFx({ k: 'spark', x2: an.x2, y2: an.y2, color: lbSpark, dur: 300 });
    // 范围普攻：主目标以外的溅射目标也补一圈淡环，动画上能看出「打到一片」。
    if (an.targets) {
      for (i = 0; i < an.targets.length; i++) {
        if (an.targets[i][0] === an.x2 && an.targets[i][1] === an.y2) continue;
        this.addFx({ k: 'ring', x2: an.targets[i][0], y2: an.targets[i][1], color: lbRing, dur: 320 });
      }
    }
  }
  if (an.kind === 'seed' && an.skill) {
    // 马超虎头湛金枪技能一手帧：枪尖插地后白烟团 + 黄星（碎土/尘点由 strokeShots 的 drawImpact 画）
    this.addFx({ k: 'smoke', x2: an.x2, y2: an.y2, dur: 380 });
    this.addFx({ k: 'star', x2: an.x2, y2: an.y2, dur: 440 });
  }
};
// 某格单位当前有没有正在播放的笔画动画（v0.6.17：供字身层读取 bodyState/glyphState，做整字动作/缺笔裁切）
Game.prototype.glyphAnim = function (b, cell) {
  var list = this.anims, i, an;
  for (i = list.length - 1; i >= 0; i--) {
    an = list[i];
    if (an.b === b && an.c === cell && an.delay === 0 && an.t >= 0 && an.t < an.dur) return an;
  }
  return null;
};
Game.prototype.updateFx = function (dt) {
  var fx = this.fx, keep = [], i, b, c, pose, anims = this.anims, keepA = [], an, fp;
  for (i = 0; i < fx.length; i++) {
    // v0.6.23 方案 A：带目标的延迟特效跟随目标当前坐标，不再停在开火瞬间的旧位置
    if (fx[i].eid !== undefined) {
      fp = this.livePos(fx[i].b || 0, fx[i].eid);
      if (fp) { fx[i].x2 = fp.x; fx[i].y2 = fp.y; }
    }
    fx[i].t += dt;
    if (fx[i].t < fx[i].dur) keep.push(fx[i]);
  }
  this.fx = keep;
  // 2026-12-26 v3 名字施法计时（只给 13 位 v3 武将；播完 640ms 自动移除）
  if (this.casts && this.casts.length) {
    var castKeep = [], ci;
    for (ci = 0; ci < this.casts.length; ci++) {
      this.casts[ci].t += dt;
      if (this.casts[ci].t < this.casts[ci].dur) castKeep.push(this.casts[ci]);
    }
    this.casts = castKeep;
  }
  for (i = 0; i < anims.length; i++) {
    an = anims[i];
    // 飞行中的笔画跟随锁定目标；目标已死则停在最后位置
    if (an.eids) this.syncAnimTarget(an);
    an.t += dt * (an.rate || 1);
    if (!an.hit && an.t >= an.hitAt) {
      an.hit = true;
      // 同步动画的命中反馈由核心 impact 事件触发，避免和伤害结算错帧/重复
      if (!an.synced) this.animHit(an);
    }
    if (an.t < an.delay + an.dur) keepA.push(an);
  }
  this.anims = keepA;
  for (b = 0; b < 2; b++) {
    for (c in this.poses[b]) {
      pose = this.poses[b][c];
      pose.t += dt;
      if (pose.t >= pose.dur) delete this.poses[b][c];
    }
  }
};
// 2026-12-26 v3 名字施法：记录 / 查询某一格武将的施法反馈（同一格重复施法从头计时）
Game.prototype.addCast = function (b, c, heroId, tier) {
  var i, list = this.casts || (this.casts = []);
  for (i = 0; i < list.length; i++) if (list[i].b === b && list[i].c === c) { list.splice(i, 1); break; }
  list.push({ b: b || 0, c: c, heroId: heroId, tier: tier || '', t: 0, dur: 640 });
};
Game.prototype.castFxOf = function (b, c) {
  var i, list = this.casts;
  if (!list) return null;
  for (i = 0; i < list.length; i++) if (list[i].b === b && list[i].c === c && list[i].t < list[i].dur) return list[i];
  return null;
};
Game.prototype.syncAnimTarget = function (an) {
  var i, p;
  if (!an.eids) return;
  for (i = 0; i < an.eids.length; i++) {
    p = this.livePos(an.b, an.eids[i]);
    if (!p) continue;
    if (i === 0) { an.x2 = p.x; an.y2 = p.y; }
    if (an.targets && an.targets[i]) { an.targets[i][0] = p.x; an.targets[i][1] = p.y; }
  }
};
// v0.6.23 方案 A：核心在命中帧发 impact，画面在这一帧按目标当前坐标播命中反馈并推进对应动画到命中相位。
Game.prototype.impactFx = function (ev) {
  var i, an, list = this.anims, found = null, seg = ev.seg === undefined ? -1 : ev.seg;
  for (i = list.length - 1; i >= 0; i--) {
    an = list[i];
    if (!an.synced || an.fx !== ev.fx || an.b !== ev.b) continue;
    if (seg >= 0) { if (an.seg !== seg) continue; }
    else if (an.seg >= 0 || !an.eids || an.eids.indexOf(ev.eid) < 0) continue;
    if (!found) found = an;
    if (!an.hit) { found = an; break; }
  }
  if (found) {
    found.x2 = ev.x; found.y2 = ev.y;
    if (found.targets && ev.idx !== undefined && found.targets[ev.idx]) {
      found.targets[ev.idx][0] = ev.x; found.targets[ev.idx][1] = ev.y;
    }
    if (!found.hit) {
      found.hit = true;
      if (found.t < found.hitAt) found.t = found.hitAt;
    }
  }
  // 按事件来源还原落点反馈（墨溅/金爆/品阶环/武将特效），保证每个被命中的目标都在自己身上炸
  var isHero = ev.unitKind === 'hero' || (!!ev.hero && ev.unitKind !== 'troop');
  var tier = tierOfEvent(ev, ev.heroId), kind = '', skKind;
  if (ev.src === 'shoot') {
    if (isHero && ev.heroId) kind = 'ha_' + ev.heroId;
    else if (!isHero && ev.unitType) {
      kind = animCfg.troopKind[ev.unitType] || '';
      if (ev.unitType === 'nu') {
        var wnuI = ev.weapon && cfg.units.WEAPONS[ev.weapon];
        kind = (wnuI && wnuI.nuKind === 'heavy') ? 'nuHeavy' : 'nuLight';
      }
    }
  } else if (isHero) {
    skKind = ev.sk === 'roarLine' ? 'whirlLine' : (ev.sk || '');
    kind = HERO_SKILL_KINDS[skKind] ? skKind : 'seed';
  } else {
    kind = (ev.unitType && animCfg.troopKind[ev.unitType]) || 'seed';
  }
  var fake = {
    kind: kind, tier: tier, gold: isHero, big: !!ev.big, hitBig: !!ev.big,
    skill: ev.src === 'skill', x2: ev.x, y2: ev.y, weapon: ev.weapon || '', heroId: ev.heroId || ''
  };
  this.animHit(fake);
};

function attackStyle(ev) {
  var w = ev.weapon && cfg.units.WEAPONS[ev.weapon];
  if (w) return w.cls;
  if (ev.unitType === 'qiang') return 'qiang';
  if (ev.unitType === 'chui') return 'chui';
  // 矛兵无武器时用撇笔直线穿刺轮廓（maopie）；武将/装武器仍按 w.cls 走（丈八蛇矛=mao）
  if (ev.unitType === 'mao') return 'maopie';
  if (ev.unitType === 'gong') return 'gong';
  if (ev.unitType === 'qi') return 'qi';
  if (ev.unitType === 'nu') return 'nu';
  return 'dao';
}

// 2026-12-22 原版 12 将独立分镜（见 60 号 §5.4）：按技能语义而非武器类别发射笔画动画。
// 返回 true 表示已由本方法处理，跳过通用武器模板；所有尺寸遵守 config/anim.js bounds。
Game.prototype.heroSkillFx = function (ev, anc, pts, src) {
  var k = ev.k, first = pts.length ? pts[0] : [ev.x, ev.y], i, n, p;
  if (strokeV3.KINDS[k]) {
    // 2026-12-26 v3 新技能（13 将主动 + 武器技能）：分镜画法在 render/v3-skills.js（按 s.clock 毫秒分阶段）。
    // 每个目标一笔、按技能节奏错开（V3_DELAY 毫秒）；落点锁定目标（eids），目标被打退 / 倒退 / 击飞时武器跟着走。
    if (k === 'firedragon') {
      // 铁胎弓·火龙：路径上的火由 firezone 事件 → draw.fx 的 firepath 画，这里只在卡面闪一圈淡红环
      this.addFx({ k: 'ring', x2: anc.x, y2: anc.y, color: '#e8503a', dur: 380 });
      return true;
    }
    n = Math.min(pts.length, V3_MAX[k] || 8);
    var vdMs = V3_DELAY[k] || 0;
    for (i = 0; i < n; i++) {
      this.spawnEventStroke(ev, { kind: k, rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
        x1: anc.x, y1: anc.y, x2: pts[i][0], y2: pts[i][1], delay: i * vdMs,
        gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, mode: ev.mode || '',
        eids: ev.ids && ev.ids[i] !== undefined ? [ev.ids[i]] : null, seg: i });
    }
    if (!n) this.spawnEventStroke(ev, { kind: k, rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: ev.x, y2: ev.y, gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, mode: ev.mode || '' });
    // 狼嚎 / 虎啸：200ms 起周围友军格子各闪一圈金边（自己的持续攻速加成由 draw.unitTile 按 buffTicks 画淡边）
    if (k === 'langhao' && ev.ally && ev.ally.length) {
      for (i = 0; i < ev.ally.length && i < 12; i++) {
        this.addFx({ k: 'ring', x2: ev.ally[i][0], y2: ev.ally[i][1], color: GOLD, dur: 620, delay: 200 });
      }
    }
    return true;
  }

  if (k === 'qiji') {
    // 赵云·七进七出（2026-12-23 新设计）：2 秒内 14 段幻象突进交替往返，每段延迟 120ms
    // 去程跟随主目标移动；回落源格的那几段不绑目标，保持回位位置
    for (i = 0; i < 14; i++) {
      p = (i % 2 === 0) ? first : [anc.x, anc.y];
      this.spawnEventStroke(ev, { kind: 'qiji', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
        x1: anc.x, y1: anc.y, x2: p[0], y2: p[1], delay: i * 120,
        gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon,
        eids: (i % 2 === 0 && ev.ids) ? [ev.ids[0]] : null, seg: i });
    }
    return true;
  }
  if (k === 'slowAll') {
    // 刘备·仁德：蓝色仁德波从源格扩散（新分镜 slowAll）+ 全场地面染色 + 目标减速环
    var slDelay = strokeGeom.hitAt('slowAll');
    this.spawnEventStroke(ev, { kind: 'slowAll', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, eids: ev.ids || null });
    this.addFx({ k: 'ring', x2: anc.x, y2: anc.y, color: '#4a7fb5', dur: 620 });
    this.addFx({ k: 'area', x2: anc.x, y2: anc.y, color: 'rgba(74,127,181,0.16)', dur: 620 });
    // 2026-12-23 刘备专项：真正的全场蓝色地面波纹（棋盘矩形内低透明度蓝染 + 从源格扩散到全场的波纹），
    // 让「所有敌方移速 -80%」在画面上看得出是全场效果，而不是源格旁边一个小圆。
    this.addFx({ k: 'slowField', x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], dur: 1250 });
    for (i = 0; i < pts.length && i < 12; i++) this.addFxEvent(ev, i, { k: 'ring', x2: pts[i][0], y2: pts[i][1], color: '#4a7fb5', dur: 520, delay: slDelay + i * 30 });
    return true;
  }
  if (k === 'warlordKill') {
    // 2026-12-24 关羽「单骑」技能：特效从关羽卡面（不是屏幕正中）发出——
    // 寒光/僵直波 + 关字出鞘 → 关字带刀直取武将 → 回马偃月斩 + 斩印（分镜见 stroke-draw.drawHeroSkill）
    var wkDelay = strokeGeom.hitAt('warlordKill');
    var wkCtr = heroCellCenter(this.battle, ev.b, ev.c, ev.x, ev.y);
    this.spawnEventStroke(ev, { kind: 'warlordKill', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: wkCtr.x, y1: wkCtr.y, x2: first[0], y2: first[1], cx: wkCtr.x, cy: wkCtr.y,
      gold: true, hero: true, skill: true, tier: src.tier, big: true, weapon: ev.weapon, eids: ev.ids || null });
    this.addFxEvent(ev, 0, { k: 'ring', x2: first[0], y2: first[1], color: '#5fd38a', dur: 460, delay: wkDelay });
    this.addFxEvent(ev, 0, { k: 'hitburst', x2: first[0], y2: first[1], big: true, dur: 440, delay: wkDelay });
    return true;
  }
  if (k === 'qiangchurulong') {
    // 2026-12-24 赵云专武·枪出如龙：形态短暂变化 + 枪尖变红 + 赵字刺出 + 枪身变大 + 火龙环绕，
    // 600ms 路径龙焰命中；所有几何由 draw.js 的 drawQiangchuLong 按真实敌军点位绘制（从赵云卡面发出）。
    var qcCtr = heroCellCenter(this.battle, ev.b, ev.c, ev.x, ev.y);
    this.spawnEventStroke(ev, { kind: 'qiangchurulong', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: qcCtr.x, y1: qcCtr.y, x2: first[0], y2: first[1], pts: ev.pts || null,
      gold: true, hero: true, skill: true, tier: src.tier, big: true, weapon: ev.weapon, eids: ev.ids || null });
    return true;
  }
  if (k === 'feiRoar') {
    // 2026-12-24 张飞·怒吼：声波环与「吼」字都从张飞卡面发出（分镜见 stroke-draw.drawHeroSkill）；
    // 命中后目标头顶只留满天星（由 draw.enemies 按 e.stun 画），不再有「晕」字/倒计时徽章
    var frCtr = heroCellCenter(this.battle, ev.b, ev.c, ev.x, ev.y);
    this.spawnEventStroke(ev, { kind: 'feiRoar', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: frCtr.x, y1: frCtr.y, x2: first[0], y2: first[1], cx: frCtr.x, cy: frCtr.y,
      gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, eids: ev.ids || null });
    return true;
  }
  if (k === 'thunderSnake') {
    // 2026-12-24 张飞 Lv5 雷蛇：从张飞卡面/蛇矛劈向路径入口，沿路径扫过毁灭所有敌人（draw.js drawThunderSnake）
    var tsCtr = heroCellCenter(this.battle, ev.b, ev.c, ev.x, ev.y);
    var tsPath = ev.path || [], tsEnd = tsPath.length ? tsPath[tsPath.length - 1] : [first[0], first[1]];
    this.spawnEventStroke(ev, { kind: 'thunderSnake', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: tsCtr.x, y1: tsCtr.y, x2: tsEnd[0], y2: tsEnd[1], cx: tsCtr.x, cy: tsCtr.y,
      gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon,
      path: tsPath, pts: ev.pts || null });
    return true;
  }
  if (k === 'roarLine') {
    // 张飞·怒吼 + 直线旋风穿刺：三环震波 + 旋风枪刃分镜 whirlLine + 目标眩晕星（命中帧出现）
    var rlDelay = strokeGeom.hitAt('whirlLine');
    this.spawnEventStroke(ev, { kind: 'whirlLine', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, eids: ev.ids || null });
    for (i = 0; i < 3; i++) this.addFx({ k: 'ring', x2: anc.x, y2: anc.y, color: i === 1 ? GOLD : '#241c15', dur: 320 + i * 110, delay: i * 60 });
    for (i = 0; i < pts.length; i++) this.addFxEvent(ev, i, { k: 'dizzy', x2: pts[i][0], y2: pts[i][1], dur: 640, delay: rlDelay });
    return true;
  }
  if (k === 'skySpears') {
    // 2026-12-25 用户确认设计图落地（规则不变：显示数量仍 = 事件 count，前 topN 名大金枪，命中帧 420ms）：
    //   用 stroke-geom.skySpearLayout 预排落点：主矛 1 支/敌军精确锁格心；其余伴飞枪按垂直投影错开 0.29 格平行斜插。
    //   命中后的金色椭圆地波 + 放射金环由 drawHeroSkill 自己画；这里只保留命中帧的 3 颗小星星（低调眩晕，无文字徽章）。
    var spN = pts.length;
    var spTotal = ev.count || Math.min(12, Math.max(spN, 8));
    if (spTotal < 1) spTotal = 1;
    var spTopN = ev.topN || 3;
    var spHitAt = strokeGeom.hitAt('skySpears');
    var spList = strokeGeom.skySpearLayout(pts, spTotal, spTopN);
    for (i = 0; i < spList.length; i++) {
      var spl = spList[i];
      var spx = spN ? spl.x : first[0], spy = spN ? spl.y : first[1];
      this.spawnEventStroke(ev, { kind: 'skySpears', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
        x1: anc.x, y1: anc.y, x2: spx, y2: spy, delay: 0, seg: i,
        gold: true, hero: true, skill: true, tier: src.tier, big: spl.big, weapon: ev.weapon,
        spAng: spl.ang, spDelay: spl.delay, spBack: spl.backDist, spLen: spl.len, spMain: spl.main, spTier: spl.tier,
        eids: spN && spl.main && ev.ids && ev.ids[i] !== undefined ? [ev.ids[i]] : null });
    }
    for (i = 0; i < spN && i < 16; i++) {
      this.addFxEvent(ev, i, { k: 'dizzy', x2: pts[i][0], y2: pts[i][1], dur: 640, delay: spHitAt });
    }
    if (!spN) this.addFx({ k: 'ring', x2: anc.x, y2: anc.y, color: GOLD, dur: 420 });
    return true;
  }
  if (k === 'skyScatter') {
    // 2026-12-25 用户确认 74 号方案 / 设计图：每个敌人 3 支火箭（同批 45ms 递进一组，共 18 支），
    // 卡左缘金弓上举引金箭气上天，再自上方右斜落至真实路径敌军（橙焰爆 + 低调小火苗，不刷屏）。
    n = Math.min(pts.length, 12);
    for (i = 0; i < n; i++) {
      var scD = strokeGeom.hitAt('skyScatter') + i * 45;
      for (var sj = 0; sj < 3; sj++) {
        this.spawnEventStroke(ev, { kind: 'skyScatter', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
          x1: anc.x, y1: anc.y, x2: pts[i][0], y2: pts[i][1], delay: i * 45,
          gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon,
          eids: ev.ids && ev.ids[i] !== undefined ? [ev.ids[i]] : null, seg: i * 3 + sj });
      }
      this.addFxEvent(ev, i, { k: 'hitburst', x2: pts[i][0], y2: pts[i][1], dur: 360, delay: scD });
    }
    if (!n) this.addFx({ k: 'ring', x2: anc.x, y2: anc.y, color: GOLD, dur: 420 });
    return true;
  }
  if (k === 'guanjian') {
    // 2026-12-25 用户确认 74 号方案 / 设计图：0-450ms 拉满蓄力（仅弓身外沿淡金光晕），
    // 450-620ms 粗大金色巨箭沿主方向贯穿至射程末端 3000，620-900ms 金线淡出 + 各命中点橙爆。
    var gjDirX = ev.dirX || -1, gjDirY = ev.dirY || 0, gjRange = ev.range || 3000;
    var gjCx = ev.x, gjCy = ev.y; // castSkill 的 x/y 即黄忠两字卡中心，与 74 号设计图一致
    var gjHit = strokeGeom.hitAt('guanjian');
    this.spawnEventStroke(ev, { kind: 'guanjian', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: gjCx, y1: gjCy, x2: gjCx + gjDirX * gjRange, y2: gjCy + gjDirY * gjRange,
      delay: 0, gold: true, hero: true, skill: true, big: true, tier: src.tier, weapon: ev.weapon,
      pts: ev.pts || null, eids: ev.ids || null });
    for (var gi = 0; gi < pts.length && gi < 12; gi++) {
      this.addFxEvent(ev, gi, { k: 'hitburst', x2: pts[gi][0], y2: pts[gi][1], big: true, dur: 380, delay: gjHit });
    }
    return true;
  }
  if (k === 'executeCombo') {
    // 吕布·连招：多段戟击突进（新分镜 executeCombo）+ 命中帧红色斩杀环与命中爆点
    var ecD = strokeGeom.hitAt('executeCombo');
    this.spawnEventStroke(ev, { kind: 'executeCombo', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, big: true, weapon: ev.weapon, eids: ev.ids || null });
    for (i = 0; i < pts.length && i < 8; i++) {
      this.addFxEvent(ev, i, { k: 'ring', x2: pts[i][0], y2: pts[i][1], color: '#c9302c', dur: 420, delay: ecD + i * 35 });
      this.addFxEvent(ev, i, { k: 'hitburst', x2: pts[i][0], y2: pts[i][1], big: true, dur: 380, delay: ecD + i * 35 + 60 });
    }
    return true;
  }
  if (k === 'cavalry') {
    // 张辽·骑兵虚影冲锋：冲锋分镜 cavalry + 命中帧直线目标钩线击退 + 眩晕
    var cvD = strokeGeom.hitAt('cavalry');
    this.spawnEventStroke(ev, { kind: 'cavalry', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, big: true, weapon: ev.weapon, eids: ev.ids || null });
    for (i = 0; i < pts.length; i++) {
      this.addFxEvent(ev, i, { k: 'hook', x1: anc.x, y1: anc.y, x2: pts[i][0], y2: pts[i][1], dur: 320, delay: cvD });
      this.addFxEvent(ev, i, { k: 'dizzy', x2: pts[i][0], y2: pts[i][1], dur: 560, delay: cvD });
    }
    return true;
  }
  if (k === 'hammerRain') {
    // 典韦·大铁锤从天而降：范围内每个目标一柄放大铁锤自上方砸落（新分镜 hammerRain）+ 命中帧冲击环/尘烟
    var hrTier = (cfg.units.HERO_TIER_COLORS && cfg.units.HERO_TIER_COLORS[src.tier]) || null;
    var hrColor = hrTier ? hrTier.ring : GOLD;
    n = Math.min(pts.length, 8);
    for (i = 0; i < n; i++) {
      var hrD = strokeGeom.hitAt('hammerRain') + i * 70;
      this.spawnEventStroke(ev, { kind: 'hammerRain', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
        x1: anc.x, y1: anc.y, x2: pts[i][0], y2: pts[i][1], delay: i * 70,
        gold: true, hero: true, skill: true, big: true, tier: src.tier, weapon: ev.weapon,
        eids: ev.ids && ev.ids[i] !== undefined ? [ev.ids[i]] : null, seg: i });
      this.addFxEvent(ev, i, { k: 'hitburst', x2: pts[i][0], y2: pts[i][1], big: true, dur: 420, delay: hrD });
      this.addFxEvent(ev, i, { k: 'ring', x2: pts[i][0], y2: pts[i][1], color: hrColor, dur: 460, delay: hrD });
      this.addFxEvent(ev, i, { k: 'smoke', x2: pts[i][0], y2: pts[i][1], dur: 460, delay: hrD + 50 });
    }
    if (!n) this.addFx({ k: 'ring', x2: anc.x, y2: anc.y, color: hrColor, dur: 420 });
    return true;
  }
  if (k === 'roar') {
    // 张飞/关平·大喝：字身前震 + 三道同心震圈 + 命中帧目标晕星（不附带攻击特效）
    var roD = strokeGeom.hitAt('roar');
    this.spawnEventStroke(ev, { kind: 'roar', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, eids: ev.ids || null });
    for (i = 0; i < 3; i++) {
      this.addFx({ k: 'ring', x2: anc.x, y2: anc.y, color: i === 1 ? GOLD : '#241c15', dur: 320 + i * 110, delay: i * 60 });
    }
    for (i = 0; i < pts.length; i++) this.addFxEvent(ev, i, { k: 'dizzy', x2: pts[i][0], y2: pts[i][1], dur: 640, delay: roD });
    return true;
  }
  if (k === 'leapslash') {
    // 关羽/张翼·跳斩：跃起→重劈→扇形刀气 + 命中帧击退视觉
    var lpD = strokeGeom.hitAt('leapslash');
    this.spawnEventStroke(ev, { kind: 'leapslash', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, eids: ev.ids || null });
    // 击退钩线从“朝目标一侧”的卡边起画：目标在左侧时用卡左缘，避免线穿过整张字卡
    var hkX = anc.x, hkY = anc.y;
    if (ev.c !== undefined && first[0] < anc.x) {
      var hkB = this.battle && this.battle.boards ? this.battle.boards[ev.b] : null;
      var hkU = hkB && hkB.cellUnit ? hkB.cellUnit[ev.c] : null;
      hkX -= (hkU && hkU.ext ? hkU.ext : 1) * 1000;
      hkY -= 30;
    }
    for (i = 0; i < pts.length; i++) this.addFxEvent(ev, i, { k: 'hook', x1: hkX, y1: hkY, x2: pts[i][0], y2: pts[i][1], dur: 300, delay: lpD });
    return true;
  }
  if (k === 'rocket') {
    // 黄忠·火箭烈：多波火箭自上方落下 + 命中帧火焰 + 击退
    n = Math.min(pts.length, 6);
    for (i = 0; i < n; i++) {
      var rkD = strokeGeom.hitAt('rocket') + i * 80;
      this.spawnEventStroke(ev, { kind: 'rocket', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
        x1: anc.x, y1: anc.y, x2: pts[i][0], y2: pts[i][1], delay: i * 80,
        gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon,
        eids: ev.ids && ev.ids[i] !== undefined ? [ev.ids[i]] : null, seg: i });
      this.addFxEvent(ev, i, { k: 'flame', x2: pts[i][0], y2: pts[i][1], dur: 620, delay: rkD });
    }
    if (!n) this.spawnEventStroke(ev, { kind: 'rocket', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, eids: ev.ids || null });
    return true;
  }
  if (k === 'holy') {
    // 刘备·圣剑：天降金剑 + 命中帧十字光裂 + 击倒晕星
    var hoD = strokeGeom.hitAt('holy');
    this.spawnEventStroke(ev, { kind: 'holy', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, eids: ev.ids || null });
    this.addFxEvent(ev, 0, { k: 'ring', x2: first[0], y2: first[1], color: GOLD, dur: 460, delay: hoD });
    for (i = 0; i < pts.length; i++) this.addFxEvent(ev, i, { k: 'dizzy', x2: pts[i][0], y2: pts[i][1], dur: 620, delay: hoD });
    return true;
  }
  if (k === 'swordrain') {
    // 黄祖·箭雨：数波密集细箭，无火无击退
    n = Math.min(pts.length, 5);
    for (i = 0; i < n; i++) {
      this.spawnEventStroke(ev, { kind: 'swordrain', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
        x1: anc.x, y1: anc.y, x2: pts[i][0], y2: pts[i][1], delay: i * 90,
        gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon,
        eids: ev.ids && ev.ids[i] !== undefined ? [ev.ids[i]] : null, seg: i });
    }
    if (!n) this.spawnEventStroke(ev, { kind: 'swordrain', rig: src.rig, cls: src.cls, b: ev.b, c: ev.c,
      x1: anc.x, y1: anc.y, x2: first[0], y2: first[1], gold: true, hero: true, skill: true, tier: src.tier, weapon: ev.weapon, eids: ev.ids || null });
    return true;
  }
  return false;
};

Game.prototype.onEvent = function (ev) {
  var b = ev.b, name, style, dx, dy, len, pose, i, pts, first, n;
  if (ev.t === 'shoot') {
    style = attackStyle(ev);
    dx = ev.x2 - ev.x1; dy = ev.y2 - ev.y1;
    len = Math.sqrt(dx * dx + dy * dy) || 1;
    // 2026-12-21 第 8 条：姿势时长 280~340ms，带"蓄力→前冲→回位"；远程标 ranged 走后仰。
    pose = { t: 0, dur: ev.hero ? 340 : 300, ux: dx / len, uy: dy / len, ranged: style === 'gong' || style === 'nu' || ev.unitType === 'nu' };
    this.poses[b][ev.c] = pose;
    // v0.6.12：主路径 = 文字笔画幻化武器（字身层由 draw.unitTile 读 glyphAnim；飞笔层由 draw.strokeShots 画）。
    // 旧版「独立武器贴图」只在事件没有任何兵种/武将来源信息时作兜底。
    var src0 = sourceInfo(ev), anc0 = null, ctr0 = null, hs0 = null, od0 = null, swHa0 = null, swI0 = 0;
    if (src0) {
      // v0.6.19：ring 范围普攻（张飞/关平/关兴身边一圈）在源格画扩散圈作为范围反馈
      if (ev.mode === 'ring') this.addFx({ k: 'ring', x2: ev.x1, y2: ev.y1, color: ev.hero ? GOLD : '#8a2a20', dur: 320 });
      anc0 = src0.isHero ? heroAnchor(this.battle, b, ev.c, ev.x1, ev.y1) : rigAnchor(src0.rig, ev.x1, ev.y1);
      if (src0.isHero) {
        ctr0 = heroCellCenter(this.battle, b, ev.c, ev.x1, ev.y1);
        hs0 = heroCardShape(this.battle, b, ev.c);
        // 2026-12-26 v3 吕布横扫（配置了 stagger 的武将）：按「离武将由近到远」排出命中顺序，
        // 与 core/battle.js 的 sweepOrder 同一规则（距离相同按敌人 id），只给画面层按顺序扫过去用
        swHa0 = animCfg.heroAtk[src0.heroId];
        if (swHa0 && swHa0.stagger && ev.targets && ev.targets.length > 1 && ev.ids) {
          od0 = [];
          for (swI0 = 0; swI0 < ev.targets.length; swI0++) od0.push(swI0);
          od0.sort(function (oa, ob) {
            var dax = ev.targets[oa][0] - ctr0.x, day = ev.targets[oa][1] - ctr0.y, dbx = ev.targets[ob][0] - ctr0.x, dby = ev.targets[ob][1] - ctr0.y;
            var da0 = dax * dax + day * day, db0 = dbx * dbx + dby * dby;
            return da0 === db0 ? ev.ids[oa] - ev.ids[ob] : da0 - db0;
          });
        }
      }
      // 2026-12-24 关羽普攻：绕卡旋转刀扫 + 命中一圈很淡柔边墨烟环（无黑色波浪条纹）
      if (src0.isHero && ev.heroId === 'guanyu') {
        this.addFx({ k: 'smokeRing', x2: ctr0.x, y2: ctr0.y, dur: 360, delay: 200, r0: 0.60, r1: 1.72, maxA: 0.22 });
      }
      if (!this.spawnEventStroke(ev, {
        kind: src0.kind, rig: src0.rig, cls: src0.cls, b: b, c: ev.c,
        x1: anc0.x, y1: anc0.y, x2: ev.x2, y2: ev.y2,
        cx: src0.isHero ? ctr0.x : ev.x1, cy: src0.isHero ? ctr0.y : ev.y1,
        targets: ev.targets || null, mode: ev.mode || '',
        heroId: src0.heroId || '', shape: src0.shape || '',
        gold: src0.isHero, hero: src0.isHero, weapon: ev.weapon,
        eids: ev.ids || null, interval: ev.interval || 0,
        // 2026-12-26 v3「出手必达」：握点在牌左下角，要知道这张牌占几格、横放还是竖放；横扫要知道命中顺序
        ext: hs0 ? hs0.ext : 1, dir: hs0 ? hs0.dir : 0, order: od0,
        dirAng: src0.rig === 'nu' ? Math.atan2(dy, dx) : undefined
      })) src0 = null;
    }
    if (!src0) {
      this.addWeaponFx(style, ev.x1, ev.y1, ev.x2, ev.y2, { gold: !!ev.hero, dur: style === 'chui' || style === 'qi' ? 360 : 300 });
      this.addFx({ k: 'spark', x2: ev.x2, y2: ev.y2, dur: 220 });
    }
  } else if (ev.t === 'impact') {
    // v0.6.23 方案 A：命中帧由规则层直接通知，画面在这里弹命中反馈，和扣血/死亡同一帧
    this.impactFx(ev);
  } else if (ev.t === 'damage') {
    if (this.data.settings.damage) this.addFx({ k: 'dmg', x2: ev.x, y2: ev.y, n: ev.n, seed: (ev.n + ev.x) % 3 - 1, size: ev.n >= 8 ? 24 : 18, dur: 560 });
    // v0.6.12：命中墨溅改由飞笔抵达时的 animHit 触发（避免数字先跳、武器后到的割裂）
  } else if (ev.t === 'death') {
    // 死亡：大团墨溅 + 掉馒头 +1（原版样式，32 文档事实 17）
    this.addFx({ k: 'ink', x2: ev.x, y2: ev.y, dur: 620 });
    this.addFx({ k: 'bun', x2: ev.x, y2: ev.y, n: ev.g || 1, dur: 900 });
  } else if (ev.t === 'drop') {
    // v0.6.26：敌将掉武器碎片（战场上的实体由 draw.drops 画）。只给我方掉落弹提示，对手掉落看得到但捡不了。
    var wd0 = cfg.units.WEAPONS[ev.d];
    if (b === 0) {
      this.toast('敌将掉落「' + (wd0 ? wd0.name : '武器') + '」碎片，点击拾取（不捡会消失）', 2200);
      this.playSound('coin');
    }
  } else if (ev.t === 'danqi') {
    // 2026-12-24 关羽「单骑」触发：武器/卡面红光亮起（持续状态由 draw.unitTile 按 danqiTicks 画）
    var dqCtr = heroCellCenter(this.battle, b, ev.c, 0, 0);
    this.addFx({ k: 'spark', x2: dqCtr.x, y2: dqCtr.y, color: 'rgba(240,96,60,0.95)', dur: 320 });
    if (b === 0) this.playSound('hero');
  } else if (ev.t === 'judi') {
    // 2026-12-25 用户确认设计图落地：召唤动画（阵地淡金双环 + 破土尘点 + 三枪升起）全部由 draw.spearArrays 按规则状态画，
    // 这里不再叠通用金环/火星（设计图没有），只保留音效。
    if (b === 0) this.playSound('hero');
  } else if (ev.t === 'judiStab') {
    // 2026-12-25 用户确认设计图落地：枪阵合击命中 → 每个目标处设计图同款放射金环爆点（280ms，自管透明度），
    // 不再在阵位叠通用淡金环，保持画面干净（无文字、无显眼徽章）。
    var jpts = ev.pts || [], ji;
    for (ji = 0; ji < jpts.length && ji < 8; ji++) this.addFx({ k: 'mcBurst', x2: jpts[ji][0], y2: jpts[ji][1], scale: 0.78, dur: 280 });
  } else if (ev.t === 'pickup') {
    // 点击拾取成功：立刻入账并保存；满 10 个自动合成 1 把武器（meta.addShard 负责）。
    var prw = meta.addShard(this.data, ev.d, 1), wd1 = cfg.units.WEAPONS[ev.d];
    if (prw.ok) {
      this.addFx({ k: 'text', x2: ev.x, y2: ev.y - 30, text: '+1 ' + (wd1 ? wd1.name : '') + '碎片', color: '#f0d080', dur: 900 });
      if (prw.crafted && prw.crafted.length) {
        var cw0 = prw.crafted[0], cwd0 = cfg.units.WEAPONS[cw0.d];
        var qn0 = metaCfg.QUALITIES[cw0.q] ? metaCfg.QUALITIES[cw0.q].name : '';
        this.toast('「' + (wd1 ? wd1.name : '') + '」碎片集齐，合成 ' + qn0 + '·' + (cwd0 ? cwd0.name : '') + '！', 2200);
        this.playSound('hero');
      } else {
        this.toast('拾取「' + (wd1 ? wd1.name : '') + '」碎片 ' + prw.count + '/' + metaCfg.SHARDS.perCraft, 1500);
        this.playSound('coin');
      }
      this.persist();
    }
  } else if (ev.t === 'dropExpire') {
    if (b === 0) {
      var wd2 = cfg.units.WEAPONS[ev.d];
      this.toast('没捡的「' + (wd2 ? wd2.name : '武器') + '」碎片消失了', 1400);
    }
  } else if (ev.t === 'merge') {
    // 2026-12-21 第 10 条：兵种同名同级合成升 1 级也要有清楚的升级动画（光柱 + 放射光 + 紫环）
    this.addFx({ k: 'levelup', b: b, c: ev.c, dur: 620 });
    this.addFx({ k: 'rays', b: b, c: ev.c, dur: 460 });
    this.addFx({ k: 'ring', b: b, c: ev.c, color: metaCfg.QUALITIES.purple.color, dur: 360 });
    if (b === 0) this.addFx({ k: 'text', b: b, c: ev.c, text: '升级', color: metaCfg.QUALITIES.purple.color, dur: 760 });
    this.playSound('merge');
  } else if (ev.t === 'shovel') {
    // 铲子挖荒地：扩散环 + 新增铁锹入土/土块飞溅动画（dig）
    this.addFx({ k: 'ring', b: b, c: ev.c, color: '#8a9a6a', dur: 320 });
    this.addFx({ k: 'dig', b: b, c: ev.c, dur: 760 });
  } else if (ev.t === 'summon') {
    // 2026-12-27 用户要求：征兵刷新时新补的文字按从左到右一个个出现，总时长控制在 0.5 秒内（纯画面层）
    if (b === 0) this.benchReveal = { at: this.time, slots: ev.slots || [] };
  } else if (ev.t === 'benchMerge') {
    // 征兵栏内合成：播放合成音效并提示，棋盘上没有格子动画
    if (b === 0) this.toast('兵营合成：' + (cfg.units.TROOPS[ev.kind] ? cfg.units.TROOPS[ev.kind].name : ev.kind) + ' 升到 ' + ev.level + ' 级', 1200);
    this.playSound('merge');
  } else if (ev.t === 'hero') {
    name = cfg.units.HEROES[ev.hero].name;
    // 原版合成武将动画：黄底高亮 + 深环收拢 + 金毛笔飞过 + 黄字大标（32 文档事实 11–14，33 文档事实 6）
    this.addFx({ k: 'glow', b: b, c: ev.c, dur: 420 });
    this.addFx({ k: 'heroring', b: b, c: ev.c, dur: 640 });
    this.addFx({ k: 'brush', b: b, c: ev.c, dur: 640 });
    this.addFx({ k: 'herotext', b: b, c: ev.c, text: '合成武将', dur: 900 });
    this.playSound('hero');
    if (b === 0) {
      this.toast('合成武将「' + name + '」！', 1800);
      if (this.data.settings.vibrate) this.p.vibrate();
    } else this.toast('对手合成了「' + name + '」', 1400);
  } else if (ev.t === 'skill') {
    // v0.6.12：武器技能也走「笔画幻化」引擎——
    //   武将从卡片右上角神兵位长出神兵（seed）；小兵从自己字里的兵器笔脱出（peel/extend/emit/warp/hammer）。
    //   武器轮廓按武器类别模板（qiang/mao/gong/qi/dao/jian/chui）。
    //   状态类技能（震晕/灼烧/拖拽）继续配 ring/dizzy/flame/hook 次要特效。
    // 旧版「统一金剑 + 技能字」已在 v0.6.11 废弃；这里只对完全没有来源信息的旧事件保留旧飞射物兜底。
    style = attackStyle(ev);
    pts = ev.pts || [];
    first = pts.length ? pts[0] : [ev.x, ev.y];
    var src2 = sourceInfo(ev), anc2 = null, made = false;
    // 2026-12-26 v3 名字施法（77 号文档 3.1）：13 位 v3 武将放主动技能（非武器技能）时，名字卡亮品阶色 / 框闪 / 外扩环 / 指定字动作
    if (src2 && src2.isHero && !ev.wp && ev.heroId && cfg.units.V3_HEROES && cfg.units.V3_HEROES.indexOf(ev.heroId) >= 0 && ev.c !== undefined) {
      this.addCast(b, ev.c, ev.heroId, src2.tier);
    }
    if (src2) {
      if (src2.isHero) {
        anc2 = ev.c !== undefined && ev.c !== null ? heroAnchor(this.battle, b, ev.c, ev.x, ev.y) : { x: ev.x, y: ev.y };
      } else anc2 = rigAnchor(src2.rig, ev.x, ev.y);
    }
    if (src2 && this.heroSkillFx(ev, anc2, pts, src2)) made = true;
    else if (src2) {
      var gHit = strokeGeom.hitAt(src2.kind);
      if (ev.k === 'spears') {
        // 飞枪阵 / 剑阵 / 连珠箭：每个目标 1 支、最多 8 支、间隔 70ms 依次长出/脱出
        // 马超虎头湛金枪一手帧可见 2 支齐射：枪系神兵按每 2 支一组同时出手（与目标顺序一致）
        n = Math.min(pts.length, animCfg.maxMulti);
        var pair = src2.isHero && src2.cls === 'qiang';
        for (i = 0; i < n; i++) {
          this.spawnEventStroke(ev, { kind: src2.kind, rig: src2.rig, cls: src2.cls, b: b, c: ev.c, x1: anc2.x, y1: anc2.y, x2: pts[i][0], y2: pts[i][1], delay: (pair ? Math.floor(i / 2) : i) * animCfg.staggerMs, cx: src2.isHero ? undefined : ev.x, cy: src2.isHero ? undefined : ev.y, gold: src2.isHero, hero: src2.isHero, tier: src2.tier, skill: true, hitBig: n > 1, weapon: ev.weapon, eids: ev.ids && ev.ids[i] !== undefined ? [ev.ids[i]] : null });
        }
        if (!n) this.spawnEventStroke(ev, { kind: src2.kind, rig: src2.rig, cls: src2.cls, b: b, c: ev.c, x1: anc2.x, y1: anc2.y, x2: first[0], y2: first[1], gold: src2.isHero, hero: src2.isHero, tier: src2.tier, skill: true, cx: src2.isHero ? undefined : ev.x, cy: src2.isHero ? undefined : ev.y, weapon: ev.weapon, eids: ev.ids || null });
        made = true;
      } else if (ev.k === 'burst') {
        this.spawnEventStroke(ev, { kind: src2.kind, rig: src2.rig, cls: src2.cls, b: b, c: ev.c, x1: anc2.x, y1: anc2.y, x2: first[0], y2: first[1], gold: src2.isHero, hero: src2.isHero, tier: src2.tier, big: true, skill: true, cx: src2.isHero ? undefined : ev.x, cy: src2.isHero ? undefined : ev.y, weapon: ev.weapon, eids: ev.ids || null });
        made = true;
      } else if (ev.k === 'stun' || ev.k === 'stunOne') {
        this.spawnEventStroke(ev, { kind: src2.kind, rig: src2.rig, cls: src2.cls, b: b, c: ev.c, x1: anc2.x, y1: anc2.y, x2: first[0], y2: first[1], gold: src2.isHero, hero: src2.isHero, tier: src2.tier, skill: true, cx: src2.isHero ? undefined : ev.x, cy: src2.isHero ? undefined : ev.y, weapon: ev.weapon, eids: ev.ids || null });
        this.addFxEvent(ev, 0, { k: 'ring', x2: first[0], y2: first[1], color: GOLD, dur: 380, delay: gHit });
        this.addFxEvent(ev, 0, { k: 'dizzy', x2: first[0], y2: first[1], dur: 560, delay: gHit });
        if (ev.k === 'stun') this.addFxEvent(ev, 0, { k: 'area', x2: first[0], y2: first[1], color: 'rgba(217,166,60,0.18)', dur: 420, delay: gHit });
        made = true;
      } else if (ev.k === 'burn') {
        this.spawnEventStroke(ev, { kind: src2.kind, rig: src2.rig, cls: src2.cls, b: b, c: ev.c, x1: anc2.x, y1: anc2.y, x2: first[0], y2: first[1], gold: src2.isHero, hero: src2.isHero, tier: src2.tier, skill: true, cx: src2.isHero ? undefined : ev.x, cy: src2.isHero ? undefined : ev.y, weapon: ev.weapon, eids: ev.ids || null });
        this.addFxEvent(ev, 0, { k: 'flame', x2: first[0], y2: first[1], dur: 620, delay: gHit });
        made = true;
      } else if (ev.k === 'knock') {
        this.spawnEventStroke(ev, { kind: src2.kind, rig: src2.rig, cls: src2.cls, b: b, c: ev.c, x1: anc2.x, y1: anc2.y, x2: first[0], y2: first[1], gold: src2.isHero, hero: src2.isHero, tier: src2.tier, skill: true, cx: src2.isHero ? undefined : ev.x, cy: src2.isHero ? undefined : ev.y, weapon: ev.weapon, eids: ev.ids || null });
        this.addFxEvent(ev, 0, { k: 'hook', x1: ev.x, y1: ev.y, x2: first[0], y2: first[1], dur: 360, delay: gHit });
        this.addFxEvent(ev, 0, { k: 'ring', x2: first[0], y2: first[1], color: GOLD, dur: 340, delay: gHit });
        made = true;
      } else {
        if (pts.length) {
          this.spawnEventStroke(ev, { kind: src2.kind, rig: src2.rig, cls: src2.cls, b: b, c: ev.c, x1: anc2.x, y1: anc2.y, x2: first[0], y2: first[1], gold: src2.isHero, hero: src2.isHero, tier: src2.tier, skill: true, cx: src2.isHero ? undefined : ev.x, cy: src2.isHero ? undefined : ev.y, weapon: ev.weapon, eids: ev.ids || null });
          made = true;
        }
        this.addFx({ k: 'ring', x2: ev.x, y2: ev.y, color: GOLD, dur: 340 });
      }
    }
    if (!made && !src2) {
      // 兜底（无兵种/武将来源的旧事件）：保留 v0.6.11 的独立飞射物
      if (ev.k === 'spears') {
        n = Math.min(pts.length, animCfg.maxMulti);
        for (i = 0; i < n; i++) this.addWeaponFx(style, ev.x, ev.y, pts[i][0], pts[i][1], { gold: true, delay: i * animCfg.staggerMs, dur: 300 });
        if (!n) this.addWeaponFx(style, ev.x, ev.y, first[0], first[1], { gold: true, dur: 300 });
        this.addFx({ k: 'hitburst', x2: first[0], y2: first[1], big: n > 1, dur: 340 });
      } else if (ev.k === 'burst') {
        this.addWeaponFx(style, ev.x, ev.y, first[0], first[1], { gold: true, big: true, dur: 340 });
        this.addFx({ k: 'hitburst', x2: first[0], y2: first[1], big: true, dur: 380 });
      } else if (ev.k === 'stun' || ev.k === 'stunOne') {
        this.addWeaponFx(style, ev.x, ev.y, first[0], first[1], { gold: true, dur: 300 });
        this.addFx({ k: 'ring', x2: first[0], y2: first[1], color: GOLD, dur: 380 });
        this.addFx({ k: 'dizzy', x2: first[0], y2: first[1], dur: 560 });
        if (ev.k === 'stun') this.addFx({ k: 'area', x2: first[0], y2: first[1], color: 'rgba(217,166,60,0.18)', dur: 420 });
      } else if (ev.k === 'burn') {
        this.addWeaponFx(style, ev.x, ev.y, first[0], first[1], { gold: true, dur: 300 });
        this.addFx({ k: 'flame', x2: first[0], y2: first[1], dur: 620 });
      } else if (ev.k === 'knock') {
        this.addFx({ k: 'hook', x1: ev.x, y1: ev.y, x2: first[0], y2: first[1], dur: 360 });
        this.addFx({ k: 'ring', x2: first[0], y2: first[1], color: GOLD, dur: 340 });
      } else {
        if (pts.length) this.addWeaponFx(style, ev.x, ev.y, first[0], first[1], { gold: true, dur: 300 });
        this.addFx({ k: 'ring', x2: ev.x, y2: ev.y, color: GOLD, dur: 340 });
      }
    }
  } else if (ev.t === 'firezone') {
    // 2026-12-26 v3 铁胎弓·火龙：路径上留一段火（每秒灼烧由规则层结算，画面只画低干扰火苗，不写文字）
    this.addFx({ k: 'firepath', x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, dur: ev.dur || 3000 });
  } else if (ev.t === 'moonmark') {
    // 落月弓·月光笼罩：目标头顶淡蓝月光环（低干扰）
    this.addFx({ k: 'ring', x2: ev.x, y2: ev.y, color: 'rgba(200,220,255,0.9)', dur: 460 });
  } else if (ev.t === 'moonslash') {
    // 月光到点落下：目标处一闪淡蓝光 + 细环
    this.addFx({ k: 'spark', x2: ev.x, y2: ev.y, color: 'rgba(200,220,255,0.95)', dur: 320 });
    this.addFx({ k: 'ring', x2: ev.x, y2: ev.y, color: 'rgba(200,220,255,0.85)', dur: 360 });
  } else if (ev.t === 'activeSkill') {
    this.addFx({ k: 'ring', b: b, x2: ev.x, y2: ev.y, color: GOLD, dur: 520 });
    this.addFx({ k: 'area', x2: ev.x, y2: ev.y, color: 'rgba(217,166,60,0.22)', dur: 460 });
    if (ev.pts && ev.pts.length) this.addFx({ k: 'swordfly', x1: ev.x, y1: ev.y, x2: ev.pts[0][0], y2: ev.pts[0][1], dur: 320, gold: true });
    if (b === 0) {
      this.addFx({ k: 'text', x2: ev.x, y2: ev.y - 40, text: ev.name || '技能', color: GOLD, dur: 900 });
      this.toast('释放「' + (ev.name || '技能') + '」', 1400);
    }
    this.playSound('hero');
  } else if (ev.t === 'heal') {
    if (b === 0) {
      this.addFx({ k: 'text', x2: 3500, y2: 2300, text: '回春 +' + ev.n, color: GREEN, dur: 900 });
      this.toast('回春：阿斗回复 ' + ev.n + ' 颗心', 1500);
    }
  } else if (ev.t === 'levelup') {
    // 第 10 条：升级加金色上升光柱 + 绿环，比旧版只有一环更明显
    this.addFx({ k: 'levelup', b: b, c: ev.c, dur: 620 });
    this.addFx({ k: 'ring', b: b, c: ev.c, color: GREEN, dur: 420 });
    if (b === 0) this.addFx({ k: 'text', b: b, c: ev.c, text: '升级', color: GREEN, dur: 760 });
  } else if (ev.t === 'bun') {
    if (b === 0) this.addFx({ k: 'text', b: b, c: ev.c, text: '+1', color: '#8a6a20', dur: 700 });
  } else if (ev.t === 'adou') {
    this.addFx({ k: 'adou', b: b, dur: 420 });
    this.playSound('hit');
    if (b === 0) this.toast('阿斗被打到了！补 ' + cfg.eco.hitGold + ' 个馒头', 1600);
    else this.toast('对手的阿斗被打到了', 1200);
  } else if (ev.t === 'wave') {
    // 2026-12-28：顶部波次名牌脉冲 + 中央波次横幅同时触发，持续 2 秒更醒目
    if (b === 0) this.waveHudAt = this.time + 1200;
    if (ev.n === 1) return;
    if (b === 0) {
      // 2026-12-28 WD-177：守关将波次不能只写「敌将来袭」，要写明主将名和技能名（规则层 wave 事件已带出）
      // 2026-12-29 WD-181（用户反馈）：第几波和武将挤在同一行很紧凑，且看不到技能描述——
      //   守关将波改为分行大卡片：第X波 / 守关将·名字 / 技能「名」 / 技能效果描述（hint），
      //   横幅停留 3.6 秒让玩家读得完；普通波仍是一行“第 X 波”。
      var wTxt = '第 ' + ev.n + ' 波';
      if (ev.n % cfg.enemies.WAVES.bossEvery === 0 && ev.bossName) {
        var sk = cfg.enemies.BOSS_SKILLS[ev.bossSkill] || {};
        this.waveBoss = {
          wave: ev.n, name: ev.bossName,
          skill: ev.bossSkill || '', skillName: ev.bossSkillName || sk.name || '',
          hint: sk.hint || '', at: this.time, until: this.time + 3600
        };
        this.showBanner(wTxt, 3600);
      } else {
        this.waveBoss = null;
        if (ev.n % cfg.enemies.WAVES.bossEvery === 0) wTxt += ' · 敌将来袭';
        this.showBanner(wTxt, 2000);
      }
    }
  } else if (ev.t === 'bossSpawn') {
    // 2026-12-27 守关将登场：地点红金墨环 + 我方半场提示名字与技能（不抢横幅）
    // 2026-12-28 WD-176：提示改为「第 X 波 · 敌将 + 技能 + 效果」卡片，3 秒自动关闭
    this.addFx({ k: 'enemyFx', kind: 'spawn', x2: ev.x, y2: ev.y, dur: 640 });
    if (b === 0) {
      this.showBossHint(ev, b);
      this.playSound('hit');
    }
  } else if (ev.t === 'enemySkillWarn') {
    // 2026-12-27 预警读条：敌将头顶/法阵由 draw 常驻画，这里在我方半场补一条技能名浮字
    if (b === 0) this.addFx({ k: 'text', x2: ev.x, y2: ev.y - 46, text: (ev.boss || '敌将') + ' · ' + (ev.skillName || '技能'), color: '#8a2a20', dur: Math.max(700, (ev.ticks || 20) * cfg.eco.tickMs) });
  } else if (ev.t === 'enemySkillLaunch') {
    // 2026-12-28 WD-175：预警结束、技能弹道起飞（只画飞行轨迹，规则还没结算）
    this.playEnemyLaunchFx(ev, b);
  } else if (ev.t === 'enemySkill') {
    // 2026-12-28 WD-175：弹道落地并结算——在目标处画命中特效 + 我方单位被击中后的变化
    this.playEnemySkillFx(ev, b);
  } else if (ev.t === 'enemyRegen') {
    // 黄天每秒自愈：敌将身边绿色 +N
    this.addFx({ k: 'text', x2: ev.x, y2: ev.y - 36, text: '+' + ev.n, color: '#6d9a4a', dur: 620 });
  } else if (ev.t === 'shieldHit') {
    this.addFx({ k: 'spark', x2: ev.x, y2: ev.y, color: 'rgba(240,204,110,0.95)', dur: 220 });
  } else if (ev.t === 'shieldBreak') {
    this.addFx({ k: 'ring', x2: ev.x, y2: ev.y, color: '#dcb45a', dur: 380 });
    this.addFx({ k: 'text', x2: ev.x, y2: ev.y - 30, text: '破盾', color: '#b8862a', dur: 620 });
  } else if (ev.t === 'unlock') {
    // 2026-12-28 WD-180：解锁时清掉过渡记录
    if (this.lockTrans) {
      if (ev.all) {
        for (i in this.lockTrans) if (i.indexOf((b === 1 ? 1 : 0) + ':') === 0) delete this.lockTrans[i];
      } else if (ev.c !== undefined && ev.c >= 0) {
        delete this.lockTrans[(b === 1 ? 1 : 0) + ':' + ev.c];
      }
    }
    if (ev.c !== undefined && ev.c >= 0) {
      var uc = heroCellCenter(this.battle, b, ev.c, 0, 0);
      this.addFx({ k: 'ring', x2: uc.x, y2: uc.y, color: '#8fa4b8', dur: 340 });
    }
  } else if (ev.t === 'train') {
    // 2026-12-21 第 10 条：营帐练兵的兵种升级也要有上升光柱 + 放射光 + 金字提示
    this.addFx({ k: 'levelup', b: b, c: ev.c, dur: 620 });
    this.addFx({ k: 'rays', b: b, c: ev.c, dur: 460 });
    this.addFx({ k: 'ring', b: b, c: ev.c, color: GOLD, dur: 400 });
    if (b === 0) this.addFx({ k: 'text', b: b, c: ev.c, text: '升级', color: GOLD, dur: 760 });
    this.playSound('coin');
  } else if (ev.t === 'sell') {
    this.addFx({ k: 'text', b: b, c: ev.c, text: '+' + ev.g, color: '#8a6a20', dur: 700 });
    this.playSound('coin');
  }
};
var GOLD = '#d9a63c', GREEN = '#3f9a52';

// 2026-12-28（WD-175）守关将技能拆成两段画面，与规则结算严格对齐：
//   ① enemySkillLaunch：预警结束、弹道起飞 → 只画飞行弹头（时长 = lag 帧 × 50ms）
//   ② enemySkill：弹道落地、规则生效 → 在落点画命中特效 + 我方单位的受击/变形/转化效果
//   自身/全场不飞的技能只有 ②（原地展开）。
var ENEMY_FX_PLAN = {
  meihuo: { dur: 850 }, shibing: { dur: 800 }, hunluan: { dur: 760 }, xuanyun: { dur: 820 },
  fengyin: { dur: 780 }, suoge: { dur: 760 }, fuhuo: { dur: 800 }, yaji: { dur: 850 },
  qixi: { dur: 760 }, huoqong: { dur: 780 },
  huangtian: { dur: 900 }, jiangyu: { dur: 1000 }, duanliang: { dur: 900 }, jushou: { dur: 950 }, tieji: { dur: 900 }
};
var ENEMY_SELF_FX = { huangtian: 1, jiangyu: 1, duanliang: 1, jushou: 1, tieji: 1 };
var ENEMY_FX_EXTRA = ['oldCh', 'oldLevel', 'oldType', 'corpseCh', 'corpse', 'fromCh', 'toCh', 'fromType', 'toType', 'fromLevel', 'toLevel'];
function fxExtras(ev, dst) {
  var i;
  for (i = 0; i < ENEMY_FX_EXTRA.length; i++) if (ev[ENEMY_FX_EXTRA[i]] !== undefined) dst[ENEMY_FX_EXTRA[i]] = ev[ENEMY_FX_EXTRA[i]];
  return dst;
}
Game.prototype.playEnemyLaunchFx = function (ev, b) {
  var pts = ev.pts || [], i, f, travel = Math.max(100, (ev.travelTicks || 12) * 50);
  for (i = 0; i < pts.length && i < 8; i++) {
    if (Math.abs(pts[i][0] - ev.x) < 1 && Math.abs(pts[i][1] - ev.y) < 1) continue;
    f = { k: 'enemyFx', kind: ev.skill, x1: ev.x, y1: ev.y, x2: pts[i][0], y2: pts[i][1], dur: travel, flight: 1 };
    if (ev.skill === 'qixi' && i > 0) f.delay = i * 70;
    this.addFx(f);
  }
};
Game.prototype.playEnemySkillFx = function (ev, b) {
  var plan = ENEMY_FX_PLAN[ev.skill] || { dur: 760 };
  var pts = ev.pts || [], i, added = 0, px, py, selfFx = !!ENEMY_SELF_FX[ev.skill] || !pts.length;
  // 2026-12-28 WD-180：锁格命中到位——记下每格改变起点，画面在 280ms 内把白格快速变成不可用（荒地）格
  if (ev.skill === 'suoge' && ev.cells && ev.cells.length) {
    if (!this.lockTrans) this.lockTrans = {};
    for (i = 0; i < ev.cells.length; i++) this.lockTrans[(b === 1 ? 1 : 0) + ':' + ev.cells[i]] = this.time;
  }
  if (selfFx) {
    this.addFx(fxExtras(ev, { k: 'enemyFx', kind: ev.skill, x1: ev.x, y1: ev.y, x2: ev.x, y2: ev.y, dur: plan.dur, flight: 0 }));
  }
  for (i = 0; i < pts.length && i < 8; i++) {
    px = pts[i][0]; py = pts[i][1];
    if (Math.abs(px - ev.x) < 1 && Math.abs(py - ev.y) < 1) continue;
    this.addFx(fxExtras(ev, {
      k: 'enemyFx', kind: ev.skill, x1: ev.x, y1: ev.y, x2: px, y2: py,
      dur: plan.dur, flight: 0, delay: added * 90
    }));
    added++;
  }
  if (ev.heal > 0) this.addFx({ k: 'text', x2: ev.x, y2: ev.y - 38, text: '+' + ev.heal, color: '#6d9a4a', dur: 760 });
  if (ev.interrupted) this.addFx({ k: 'text', x2: ev.x, y2: ev.y - 42, text: '被打断', color: '#8a6a3a', dur: 760 });
  if (b === 0) this.playSound('hit');
};

function heroByName(name) {
  var i;
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) if (cfg.units.HEROES[cfg.units.HERO_ORDER[i]].name === name) return cfg.units.HEROES[cfg.units.HERO_ORDER[i]];
  return null;
}

Game.prototype.tipText = function () { return ''; };
Game.prototype.toast = function (msg, ms) { this.toastMsg = msg; this.toastAt = this.time + (ms || 1600); };
// 2026-12-28 WD-176：守关将登场提示（只在 b=0 我方半场弹出）。若提示已配置技能效果则一并显示；
//   默认 3 秒自动关闭（config enemies.BOSS_CAST.hintMs，只影响展示，不写规则）。
Game.prototype.showBossHint = function (ev, b) {
  var sk = cfg.enemies.BOSS_SKILLS[ev.skill] || {}, ms = (cfg.enemies.BOSS_CAST && cfg.enemies.BOSS_CAST.hintMs) || 3000;
  var B = this.battle && this.battle.boards ? this.battle.boards[b] : null;
  var wave = ev.wave || (B && B.wave) || 0;
  this.bossHint = {
    wave: wave, name: ev.name || '敌将', skill: ev.skill || '',
    skillName: ev.skillName || sk.name || '',
    text: sk.hint || sk.name || '未知效果',
    at: this.time, until: this.time + ms
  };
};
Game.prototype.showBanner = function (msg, ms) {
  var dur = ms || 1500;
  // 2026-12-29 WD-181：非波次横幅出现时清掉守关将波次卡片，避免旧卡片残留
  if (!/^第\s*\d+\s*波/.test(String(msg))) this.waveBoss = null;
  this.banner = msg; this.bannerDur = dur; this.bannerAt = this.time + dur;
};

// ---------- 开局与结算 ----------
// 开局流程：扣体力 → 生成对手信息 → 匹配页（校尉以上先进真人匹配队列 5 秒，超时落镜像）
//          → 展示横幅 revealMs → 真正建 Battle 进入战斗。
Game.prototype.startMatch = function (opts) {
  opts = opts || {};
  this.syncAdmin();
  var now = this.p.now(), dbg = (this.p.debugOptions ? this.p.debugOptions() : null) || {};
  var duel = opts.duel || null, st = (this.admin && this.admin.freeStamina) ? { ok: true } : meta.spendStamina(this.data, now), i;
  if (!st.ok) {
    this.toast(st.error === 'time_rollback' ? '设备时间异常，暂时不能开局' : '体力不够了，每天 0 点自动回满');
    return false;
  }
  // 道具仅当天有效：跨天后开新局前先清空昨天技能，保证本局装配的是今天空槽
  meta.ensureSkillsDay(this.data, now);
  // 每日地图：同日缓存固定（同日升段不跳图），跨天或缓存失效在「后台启用 ∩ 星数解锁」池内轮换
  var adminMapCfg = this.hasAdminConfig ? adminMod.mapRotationCfg(this.admin) : (this.p.getMapRotationConfig ? this.p.getMapRotationConfig() : null);
  var mapId = meta.dailyMapForProfile(this.data, now, adminMapCfg, this.admin);
  this.persist();
  var seed = ((Math.floor(now) % 1000000007) * 31 + this.data.plays * 7 + Math.floor((now % 1) * 1000)) >>> 0;
  if (!seed) seed = 1;
  if (duel) {
    seed = duel.seed;
    mapId = duel.mapId;
  }
  if (dbg.seed) seed = dbg.seed >>> 0;
  if (dbg.map && cfg.MAPS[dbg.map]) mapId = dbg.map;
  var myRank = meta.rankOf(this.data);
  this.match = {
    seed: seed, mapId: mapId, id: String(now) + '-' + this.data.plays,
    minLevel: this.data.minLevel,
    duel: duel, state: 'reveal', readyAt: 0, until: 0,
    mySkills: meta.skillLoadOf(this.data), oppRoster: null,
    oppStars: 0, oppRate: '50.0', oppRank: '', oppRankName: '', oppSkills: null
  };
  if (duel) {
    // 好友约战：同地图、同种子，对手使用发起人快照的段位/1级技能/自定义字池兵种
    this.match.oppStars = Math.max(0, Math.min(metaCfg.MAX_STAR_VALUE, duel.stars));
    this.match.oppRankName = meta.rankLabelFor(this.match.oppStars);
    this.match.oppRank = meta.rankOf(this.match.oppStars).name;
    this.match.oppRate = (50 + (seed % 25)) + '.' + (seed % 10);
    this.match.oppSkills = normalizeSkillLoad(duel.skills, cfg, this.admin);
    this.match.oppRoster = duel.roster ? { troops: duel.roster.troops.slice(), heroes: duel.roster.heroes.slice() } : null;
    this.match.readyAt = now + MATCH_MS;
  } else if (myRank.index < metaCfg.META_MATCH.realMinRankIndex || !this.p.findRealMatch) {
    this.setupMirrorOpp();
    this.match.readyAt = now + MATCH_MS;
  } else {
    // 校尉及以上进入外部匹配队列，超时或回调空值由本地生成实力相近对手；文案统一「匹配实力相近的对手」
    this.match.state = 'queue';
    this.match.until = now + metaCfg.META_MATCH.waitMs;
    var self = this, token = ++this.matchToken;
    this.p.findRealMatch({ mapId: mapId, rankIndex: myRank.index, stars: this.data.stars, timeoutMs: metaCfg.META_MATCH.waitMs }, function (opp) {
      if (self.matchToken !== token || !self.match || self.screen !== 'match' || self.match.state !== 'queue') return;
      if (opp && typeof opp === 'object') self.applyRealOpp(opp);
      else self.setupMirrorOpp();
      self.match.state = 'reveal';
      self.match.readyAt = self.p.now() + metaCfg.META_MATCH.revealMs;
    });
  }
  this.screen = 'match';
  this.overlay = null;
  this.overlayFrom = null;
  this.overlayStack = [];
  this.matchAt = this.match.readyAt;
  this.acc = 0;
  this.result = null;
  this.merchantOffer = null;
  this.wheelSpin = null;
  this.drawnSkill = null;
  this.resultShown = false;
  this.fx.length = 0;
  this.lockTrans = {};
  this.pre = [{}, {}];
  this.poses = [{}, {}];
  this.hintCache = { key: '', val: null };
  this.drag = null;
  this.selected = null;
  this.farmerMode = false;
  this.skillReplace = null;
  this.bagSel = null;
  this.skillBagSlot = null;
  this.skillViewMode = this.data.skillDrawResult ? 'drawResult' : 'shop';
  this.merchantOffer = this.data.skillShopOffer || null;
  this.rosterSel = null;
  this.rosterHeroSel = null;
  this.toastMsg = null;
  this.banner = null;
  this.bannerDur = 0;
  this.waveHudAt = 0;
  this.bossHint = null;
  this.waveBoss = null;
  return true;
};

// 本地生成实力相近对手：星级在同段位区间内按种子取一个（>179 星时在玩家星数附近取值，不压回 179）。
Game.prototype.setupMirrorOpp = function () {
  var m = this.match, myRank = meta.rankOf(this.data), span = metaCfg.STARS_PER_RANK;
  var oppStars;
  if (this.data.stars > metaCfg.MAX_STARS) oppStars = Math.max(0, this.data.stars - 3 + (m.seed % 7));
  else oppStars = myRank.minStars + (m.seed % span);
  m.oppStars = oppStars;
  m.oppRankName = meta.rankLabelFor(oppStars);
  m.oppRank = meta.rankOf(oppStars).name;
  m.oppRate = (48 + (m.seed % 25)) + '.' + (m.seed % 10);
  m.oppSkills = normalizeSkillLoad(m.mySkills, cfg, this.admin);
  m.oppRoster = null;
};
// 外部匹配钩子拿到对手数据时的接入点（以后接服务端用）
Game.prototype.applyRealOpp = function (opp) {
  var m = this.match, stars = typeof opp.stars === 'number' ? opp.stars : this.data.stars;
  stars = Math.max(0, Math.min(metaCfg.MAX_STAR_VALUE, Math.floor(stars)));
  m.oppStars = stars;
  m.oppRankName = meta.rankLabelFor(stars);
  m.oppRank = meta.rankOf(stars).name;
  m.oppRate = typeof opp.rate === 'string' && opp.rate ? opp.rate : (50 + (m.seed % 20)) + '.0';
  m.oppSkills = opp.skills ? normalizeSkillLoad(opp.skills, cfg, this.admin) : normalizeSkillLoad(m.mySkills, cfg, this.admin);
  m.oppRoster = opp.roster && opp.roster.heroes ? { troops: (opp.roster.troops || []).slice(), heroes: opp.roster.heroes.slice() } : null;
};

Game.prototype.beginBattle = function () {
  this.syncAdmin();
  var m = this.match, dbg = (this.p.debugOptions ? this.p.debugOptions() : null) || {}, i, heroId;
  // 玩家阵容前置净化（不改存档）：过滤实战未解锁与后台停用项并补足 4 兵种 / 12~15 将
  var myRoster = sanitizeRosterForBattle(meta.rosterCfg(this.data), this.data, this.admin);
  var oppRoster;
  if (m.duel && m.duel.roster && m.duel.roster.heroes) {
    // 约战：严格使用发起人快照阵容
    oppRoster = { troops: m.duel.roster.troops.slice(0, 4), heroes: m.duel.roster.heroes.slice(0, 15) };
  } else if (m.oppRoster && m.oppRoster.heroes && m.oppRoster.heroes.length) {
    oppRoster = { troops: (m.oppRoster.troops || []).slice(0, 4), heroes: m.oppRoster.heroes.slice(0, 15) };
    if (oppRoster.troops.length !== 4) oppRoster.troops = meta.defaultRosterFor(m.oppStars, this.admin).troops;
  } else {
    oppRoster = meta.defaultRosterFor(m.oppStars, this.admin);
    // 非约战对手兵种镜像玩家上阵 4 兵种（与对手镜像玩家技能对称，避免对手星级不够带不上兵）
    oppRoster.troops = myRoster.troops.slice();
  }
  var enemyWeapons = {}, mine = dbg.auto ? { difficulty: 'normal' } : null;
  for (i = 0; i < oppRoster.heroes.length; i++) {
    heroId = oppRoster.heroes[i];
    if (!cfg.units.HEROES[heroId]) continue;
    enemyWeapons[heroId] = { d: cfg.units.HEROES[heroId].weapon, q: 'white' };
  }
  this.battle = new Battle(cfg, {
    seed: m.seed, mapId: m.mapId, minLevel: this.data.minLevel,
    // 2026-12-29 WD-183：后台启用/禁用配置带进对局（武将/兵种/技能/武器/守关将/进攻方兵种）
    admin: this.admin,
    roster: [myRoster, oppRoster],
    controllers: [mine, { difficulty: 'normal' }],
    loadouts: [this.makeLoadout(myRoster), { weapons: enemyWeapons, unlocked: oppRoster.heroes.slice() }],
    skills: [m.mySkills, m.oppSkills],
    // 天赋树暂不开放（2026-12-20 需求第 9 条）：未开放时开局不带任何存档天赋，避免旧档偷跑
    talents: [cfg.talents.OPEN ? this.data.talents : {}, null]
  });
  var self = this;
  this.battle.onCommandResult = function (bi, cmd, ok, reason) {
    if (bi === 0 && !ok && !self.quiet) self.toast(self.reasonText(reason));
  };
  this.screen = 'battle';
  this.overlay = 'intro';
  this.introT = 0;
  this.waveHudAt = this.time + 1400;   // 开局第 1 波名牌也做一次入场脉冲
  this.bossHint = null;
  this.waveBoss = null;
  this.acc = 0;
  this.data.seenHelp = true;
  this.data.plays++;
  this.persist();
  if (dbg.fast) {
    this.quiet = true;
    for (i = 0; i < dbg.fast && !this.battle.ended; i++) this.battle.step();
    this.quiet = false;
    this.battle.events.length = 0;
  }
  if (this.battle.ended) this.finish();
};

Game.prototype.makeLoadout = function (myRoster) {
  var weapons = {}, unlocked = [], heroId, inst;
  for (heroId in this.data.equipped) {
    inst = this.data.weapons[this.data.equipped[heroId]];
    if (inst) weapons[heroId] = { d: inst.d, q: inst.q };
  }
  var pool = (myRoster && myRoster.heroes) || (this.data.roster && this.data.roster.heroes) || [];
  for (heroId = 0; heroId < pool.length; heroId++) unlocked.push(pool[heroId]);
  return { weapons: weapons, unlocked: unlocked };
};

Game.prototype.finish = function () {
  if (this.result) return;
  var bt = this.battle, r = bt.result, B = bt.boards[0], heroes = [], i, now = this.p.now();
  for (i = 0; i < B.units.length; i++) if (B.units[i].kind === 'hero') heroes.push(B.units[i].hero);
  r.heroes = heroes;
  r.metaReward = meta.settleMatch(this.data, {
    matchId: this.match.id, started: true, win: r.winner === 0, draw: r.winner === -1, tick: r.tick,
    wave: B.wave, heroes: heroes, kills: B.kills, summons: B.summons
  }, now, this.admin);
  this.result = r;
  r.unlocks = (r.metaReward && r.metaReward.unlocks) || null;
  var notes = [], uStr = this.unlockText();
  r.unlocksText = uStr;
  if (uStr) notes.push('新解锁：' + uStr);
  if (r.metaReward && r.metaReward.skillCarryOver) notes.push('上局未用的补给机会已保留（最多存 1 次）');
  if (notes.length) this.toast(notes.join('；'), 3600);

  // D5：上局机会未用则保留旧机会与双仓候选；没有候选仓才预生成商店 3 候选（方便战报商店页直接买）。
  this.skillReplace = null;
  this.drawnSkill = null;
  if (this.data.skillReward && this.data.skillReward.open) {
    if (!this.data.skillShopOffer && !this.data.skillDrawResult) meta.openSkillShop(this.data, now, this.admin);
    this.merchantOffer = this.data.skillShopOffer || null;
  } else this.merchantOffer = null;
  this.skillViewMode = this.data.skillDrawResult ? 'drawResult' : 'shop';

  if (this.match && this.match.duel) {
    var d = this.match.duel, winDuel = r.winner === 0;
    meta.addDuelRecord(this.data, {
      kind: 'result', uid: d.uid, stars: d.stars, mapId: this.match.mapId, seed: this.match.seed,
      win: winDuel ? 1 : 0, wave: B.wave
    }, now);
    this.duelLast = { uid: d.uid, win: winDuel, wave: B.wave };
    this.duelResultPayload = meta.makeDuelResultPayload(d.uid, d.stars, this.match.mapId, this.match.seed, winDuel, B.wave);
  }
  this.wheelSpin = null;
  this.resultAt = now + 1400;
  this.playSound(r.winner === 0 ? 'win' : 'lose');
  this.drag = null;
  this.selected = null;
  this.persist();
};

Game.prototype.goHome = function () {
  this.persist();
  this.screen = 'home';
  this.overlay = null;
  this.overlayStack = [];
  this.battle = null;
  this.match = null;
  this.result = null;
  this.merchantOffer = null;
  this.wheelSpin = null;
  this.drawnSkill = null;
  this.duelLast = null;
  this.skillReplace = null;
  this.bagSel = null;
  this.skillBagSlot = null;
  this.overlayFrom = null;
  this.rosterSel = null;
  this.rosterHeroSel = null;
  this.talentSel = null;
  this.fx.length = 0;
  this.lockTrans = {};
  this.drag = null;
  this.selected = null;
  this.farmerMode = false;
};

Game.prototype.persist = function () {
  this.data.lastAt = this.p.now();
  this.data = meta.normalize(this.data, this.p.now());
  save.save(this.p, this.data);
};

// ---------- 查询（给绘制用） ----------
Game.prototype.staminaInfo = function () { return meta.staminaInfo(this.data, this.p.now()); };
Game.prototype.rank = function () { return meta.rankOf(this.data); };
Game.prototype.partners = function (ch) { return require('./hints.js').partnersOf(ch, this.admin, (this.data.roster && this.data.roster.heroes) || null); };
Game.prototype.weaponList = function () {
  var out = [], id, inst, equipped = {}, heroId;
  for (heroId in this.data.equipped) equipped[this.data.equipped[heroId]] = heroId;
  for (id in this.data.weapons) {
    inst = this.data.weapons[id];
    out.push({ id: id, d: inst.d, q: inst.q, equippedTo: equipped[id] || '' });
  }
  out.sort(function (a, b) {
    var qa = metaCfg.QUALITY_ORDER.indexOf(a.q), qb = metaCfg.QUALITY_ORDER.indexOf(b.q);
    if (qa !== qb) return qb - qa;
    return a.d < b.d ? -1 : a.d > b.d ? 1 : 0;
  });
  return out;
};
// 原版武器页按「武器名 + 品质」聚合成一张标签，右上角写数量；这里把逐实例列表折成栈。
// 顺序沿用 weaponList 的排序（品质从高到低，再按武器 ID），所以分页索引稳定。
Game.prototype.weaponStacks = function () {
  var list = this.weaponList(), map = {}, order = [], out = [], i, one, key, st;
  for (i = 0; i < list.length; i++) {
    one = list[i];
    key = one.d + '|' + one.q;
    st = map[key];
    if (!st) {
      st = { key: key, d: one.d, q: one.q, count: 0, ids: [], equippedTo: '' };
      map[key] = st;
      order.push(st);
    }
    st.ids.push(one.id);
    st.count++;
    if (one.equippedTo) st.equippedTo = one.equippedTo;
  }
  for (i = 0; i < order.length; i++) out.push(order[i]);
  return out;
};
// v0.6.26：未合成的武器碎片列表（按武器表顺序），给武器页“武器碎片”区展示每种碎片数量。
Game.prototype.shardList = function () {
  var raw = this.data.shards || {}, out = [], order = cfg.units.WEAPON_ORDER, i, id, n;
  for (i = 0; i < order.length; i++) {
    id = order[i];
    n = raw[id] || 0;
    if (n > 0 && cfg.units.WEAPONS[id]) out.push({ d: id, count: n, max: metaCfg.SHARDS.perCraft });
  }
  return out;
};
Game.prototype.weaponEquippedTo = function (instId) {
  var heroId;
  for (heroId in this.data.equipped) if (this.data.equipped[heroId] === instId) return heroId;
  return '';
};
Game.prototype.leaderRows = function (tab) {
  return meta.leaderboardRows(this.data, tab === 'province' ? 'province' : 'total', '北京');
};
Game.prototype.myRankRow = function (tab) {
  var rows = this.leaderRows(tab), i;
  for (i = 0; i < rows.length; i++) if (rows[i].me) return rows[i];
  return null;
};
Game.prototype.salaryInfo = function () { return meta.salaryInfo(this.data, this.p.now()); };
Game.prototype.skillState = function () { return meta.skillState(this.data, this.p.now(), this.admin); };
Game.prototype.staminaAdInfo = function () { return meta.staminaAdInfo(this.data, this.p.now()); };
Game.prototype.signinInfo = function () { return meta.signinInfo(this.data, this.p.now()); };
// 生效解锁星数（后台 unlockOverrides 覆盖优先于默认表），供阵容/解锁总表显示「后台调整」门槛
Game.prototype.unlockStarsAt = function (group, id) {
  var o = adminMod.unlockStarsFor(this.admin, group, id, null);
  return o !== undefined ? o : meta.unlockAt(group, id);
};
Game.prototype.oppRankName = function () { return this.match && this.match.oppRankName ? this.match.oppRankName : meta.rankLabelFor(this.data.stars); };
// 2026-12-29 WD-185：战报「新解锁」一行文字（给绘制层用；没解锁就返回空串）
Game.prototype.unlockText = function () {
  var u = this.result && this.result.unlocks;
  if (!u) return '';
  var parts = [], i, name;
  for (i = 0; i < u.heroes.length; i++) {
    name = cfg.units.HEROES[u.heroes[i]];
    parts.push(name ? name.name : u.heroes[i]);
  }
  for (i = 0; i < u.skills.length; i++) {
    var d = cfg.skills.ACTIVE[u.skills[i]] || cfg.skills.PASSIVE[u.skills[i]];
    parts.push(d ? d.name : u.skills[i]);
  }
  for (i = 0; i < u.troops.length; i++) {
    var t = cfg.units.TROOPS[u.troops[i]];
    parts.push(t ? t.name : u.troops[i]);
  }
  for (i = 0; i < u.maps.length; i++) {
    var mp = cfg.MAPS[u.maps[i]];
    parts.push(mp ? mp.name : u.maps[i]);
  }
  return parts.join('、');
};
// 2026-12-29 WD-185：阵容页数据（兵种上阵 4 / 武将池 12..15，含每项解锁星数与上阵状态；给绘制层用）。
Game.prototype.rosterState = function () {
  var d = this.data, pool = (d.roster && d.roster.heroes) || [], troops = (d.roster && d.roster.troops) || [];
  var out = { troops: troops.slice(), pool: pool.slice(), troopSel: this.rosterSel, heroSel: this.rosterHeroSel,
    shardsHave: d.heroShard || 0, allTroops: [], allHeroes: [] }, i, id, t, at, shardCost, locked;
  for (i = 0; i < cfg.units.TROOP_ORDER.length; i++) {
    id = cfg.units.TROOP_ORDER[i];
    t = cfg.units.TROOPS[id];
    at = this.unlockStarsAt('troops', id);
    locked = !meta.canUseTroop(d, id, this.admin);
    out.allTroops.push({
      id: id, name: t ? t.name : id, at: at,
      atOverride: adminMod.unlockStarsFor(this.admin, 'troops', id, null) !== undefined,
      locked: locked, on: troops.indexOf(id) >= 0,
      adminOff: !adminMod.troopOn(this.admin, id)
    });
  }
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
    id = cfg.units.HERO_ORDER[i];
    t = cfg.units.HEROES[id];
    at = this.unlockStarsAt('heroes', id);
    locked = !meta.canUseHero(d, id, this.admin);
    shardCost = meta.shardCostAt(id);
    out.allHeroes.push({
      id: id, name: t ? t.name : id, at: at,
      atOverride: adminMod.unlockStarsFor(this.admin, 'heroes', id, null) !== undefined,
      locked: locked, on: pool.indexOf(id) >= 0,
      codex: !!d.heroUnlocked[id], shardCost: shardCost,
      canShardUnlock: locked && shardCost > 0 && (d.heroShard || 0) >= shardCost,
      shardUnlockable: shardCost > 0,
      adminOff: !adminMod.heroOn(this.admin, id)
    });
  }
  return out;
};
// 阵容页操作：选兵种槽位 / 兵种换上 / 武将入池或替换。
Game.prototype.doRosterTroop = function (type) {
  var st = this.rosterState(), i, id;
  if (this.rosterSel === null || this.rosterSel === undefined) { this.toast('先点一个要替换的上阵兵种槽位', 1500); return; }
  var cur = st.troops[this.rosterSel];
  if (!cur) { this.toast('这个槽位没有兵种，点兵种列表加入', 1400); return; }
  if (cur === type) { this.rosterSel = null; this.toast('已取消选择', 1200); return; }
  var next = st.troops.slice();
  next[this.rosterSel] = type;
  var r = meta.setRosterTroops(this.data, next);
  this.rosterSel = null;
  if (!r.ok) { this.toast(this.rosterErrText(r.error), 1500); return; }
  this.toast('上阵兵种换成「' + (cfg.units.TROOPS[type] ? cfg.units.TROOPS[type].name : type) + '」', 1600);
  this.persist();
};
Game.prototype.doRosterHero = function (id) {
  var d = this.data, pool = (d.roster && d.roster.heroes) || [], r, hid = String(id);
  if (!cfg.units.HEROES[hid]) return;
  if (!meta.canUseHero(d, hid, this.admin)) {
    var sc = meta.shardCostAt(hid);
    this.toast('「' + cfg.units.HEROES[hid].name + '」需 ' + this.unlockStarsAt('heroes', hid) + ' 星解锁' +
      (sc > 0 ? '，或 ' + sc + ' 武将碎片兑换（当前 ' + (d.heroShard || 0) + '）' : ''), 2000);
    return;
  }
  if (pool.indexOf(hid) >= 0) {
    this.rosterHeroSel = (this.rosterHeroSel === hid) ? null : hid;
    this.toast(this.rosterHeroSel ? '已选中字池「' + cfg.units.HEROES[hid].name + '」：点候补将替换，或点「撤出字池」' : '已取消选择', 1600);
    return;
  }
  if (this.rosterHeroSel) {
    var oldId = this.rosterHeroSel, oldName = cfg.units.HEROES[oldId] ? cfg.units.HEROES[oldId].name : oldId;
    r = meta.rosterReplaceHero(this.data, oldId, hid, this.admin);
    this.rosterHeroSel = null;
    if (!r.ok) { this.toast(this.rosterErrText(r.error), 1600); return; }
    this.toast('「' + cfg.units.HEROES[hid].name + '」替换「' + oldName + '」入字池', 1700);
    this.persist();
    return;
  }
  if (pool.length >= meta.limits.rosterHeroesMax) { this.toast('字池已满（' + meta.limits.rosterHeroesMax + '）：先点一个池内武将再点它替换', 1900); return; }
  r = meta.rosterAddHero(this.data, hid, this.admin);
  if (!r.ok) { this.toast(this.rosterErrText(r.error), 1500); return; }
  this.toast('「' + cfg.units.HEROES[hid].name + '」已加入字池（现 ' + this.data.roster.heroes.length + ' 人）', 1600);
  this.persist();
};
Game.prototype.rosterErrText = function (err) {
  if (err === 'locked_troop') return '这个兵种还没解锁（或当前星数不达标）';
  if (err === 'locked_hero') return '这个武将还没解锁实战资格';
  if (err === 'pool_full') return '字池已满（15）：先选中池内将替换，或撤出到候补';
  if (err === 'min_pool') return '字池最少保留 12 人，不能再撤出到候补';
  if (err === 'not_in_pool') return '这个武将不在字池里';
  if (err === 'already_in_pool') return '这个武将已经在字池里了';
  if (err === 'bad_count') return '上阵兵种必须正好 4 种';
  return '阵容调整失败';
};
Game.prototype.duelRecords = function () { return this.data.duels || []; };
Game.prototype.myRate = function () {
  var plays = this.data.plays, wins = this.data.wins;
  if (!plays) return '0.0';
  return (wins / plays * 100).toFixed(1);
};

Game.prototype.mySkillInfo = function (id) { return meta.skillInfo(id, 1); };
Game.prototype.skillName = function (id) { var s = meta.skillInfo(id, 1); return s ? s.name : id; };
Game.prototype.applySkillOffer = function (r, msg) {
  if (!r || !r.ok) { this.toast(this.drawErrText(r && r.error), 1600); return false; }
  this.skillReplace = null;
  this.merchantOffer = this.data.skillShopOffer || null;
  if (msg) this.toast(msg, 1800);
  this.playSound('coin');
  this.persist();
  return true;
};
Game.prototype.drawErrText = function (err) {
  if (err === 'coins') return '刀币不够，买不了这张（可看看有没有「看广告免费」名额）';
  if (err === 'no_reward') return '本次补给机会已用完，下一局结算再获得 1 次';
  if (err === 'offer_pending') return '已有待处理的候选，请先确认或取消';
  if (err === 'draw_pending') return '已有一张待确认的抽中技能，请先装备或「取消不替换」';
  if (err === 'already_owned') return '这个技能今天已经获得过了（技能固定 1 级，当日不重复）';
  if (err === 'no_offer') return '现在没有待处理的商店或抽中候选';
  if (err === 'no_ad_free') return '这个技能没有广告免费名额';
  if (err === 'pool_empty') return '当前段位已解锁的技能都进今日背包了，没有新技能可抽';
  if (err === 'bad_slot') return '这个槽位无效';
  if (err === 'wrong_slot_type') return '主动技能只能放主动槽，被动技能只能放被动槽';
  if (err === 'not_in_bag') return '这个技能不在今日背包里';
  if (err === 'slot_empty') return '这个槽位已经是空的';
  if (err === 'slots_full') return '槽位已满，请选择要替换的槽位';
  if (err === 'not_picked') return '只能确认转盘中奖的那一张';
  if (err === 'time_rollback') return '设备时间异常，暂时不能操作';
  if (err === 'ad_limit') return '今日广告次数已用完，明天再来';
  if (err === 'stamina_full') return '体力已达暂存上限 30，先打几局再来';
  if (err === 'min_pool') return '字池最少保留 12 人，不能再撤出';
  if (err === 'shards') return '武将碎片不够（每日签到有机会抽到碎片）';
  if (err === 'already_unlocked') return '这位武将已经解锁实战资格了';
  if (err === 'shard_not_supported') return '这位武将不支持碎片兑换';
  if (err === 'already_claimed') return '今天已经签到过了';
  return '现在不能执行这个操作';
};
// 转盘抽奖（D5）：必须先看完广告（白名单免播）→ 只写抽中结果仓 → 转真实候选扇区 → 玩家确认装槽或「取消不替换」。
// 不提前自动装槽；取消购买/关界面保留机会；未看完广告不扣机会也不洗结果。
Game.prototype.doPostDraw = function () {
  var now = this.p.now(), af = this.adFree(), self = this;
  var pre = meta.canStartDraw(this.data, now, this.admin);
  if (!pre.ok) {
    if (pre.error === 'draw_pending') {
      this.skillViewMode = 'drawResult';
      this.toast(this.drawErrText('draw_pending'), 2200);
    } else this.toast(this.drawErrText(pre.error), 2000);
    return;
  }
  if (!af && (!this.p || !this.p.adReady || !this.p.showAd)) {
    this.toast('广告暂未接入：抽奖需看完一段广告；可在商店页直接购买', 2200);
    return;
  }
  var grant = function () {
    var rr = meta.startDrawSkill(self.data, self.p.now(), self.admin);
    if (!rr.ok) { self.toast(self.drawErrText(rr.error), 1800); return; }
    self.skillViewMode = 'drawResult';
    self.skillReplace = null;
    self.drawnSkill = null;
    var ids = rr.offer.ids, pick = rr.offer.pick;
    self.wheelSpin = {
      startAt: self.time, spinMs: 2200, holdMs: 1400,
      ids: ids, pick: pick, id: ids[pick],
      label: '抽中「' + self.skillName(ids[pick]) + '」· 待你确认'
    };
    self.persist();
  };
  if (af) { grant(); return; }
  this.p.showAd(function (ok) {
    if (!ok) { self.toast('广告没看完：本次机会保留，未抽卡', 2000); return; }
    grant();
  });
};
Game.prototype.doPostShop = function () {
  var now = this.p.now(), r = meta.openSkillShop(this.data, now, this.admin);
  this.skillViewMode = 'shop';
  if (!r.ok) { this.toast(this.drawErrText(r.error), 1600); return; }
  this.merchantOffer = this.data.skillShopOffer || null;
  this.skillReplace = null;
  this.persist();
};
// 看广告免费名额：广告成功（或白名单）后带着 freeByAd 凭证进 chooseSkill 事务；满槽选槽阶段取消不核销免费名额。
Game.prototype.doShopAdFree = function (idx) {
  var now = this.p.now(), st = meta.skillState(this.data, now), af = this.adFree(), self = this;
  if (!st.reward.open || !st.shopOffer || st.shopOffer.adFree !== idx) { this.toast(this.drawErrText('no_ad_free'), 1600); return; }
  if (!af && (!this.p || !this.p.adReady || !this.p.showAd)) { this.toast('广告暂未接入，暂时不能免费拿', 1800); return; }
  if (af) { this.doSkillChoose(idx, false, true); return; }
  this.p.showAd(function (ok) {
    if (!ok) { self.toast('广告没看完，本次机会保留（未扣免费名额）', 1800); return; }
    self.doSkillChoose(idx, false, true);
  });
};
// 商店购买 / 抽中确认：空槽一触成交；满槽进入选槽预览（不扣币、不核销广告免费名额，取消可保留机会）。
Game.prototype.doSkillChoose = function (idx, fromDraw, freeByAd) {
  var now = this.p.now(), st = meta.skillState(this.data, now), r;
  var source = fromDraw ? 'draw' : 'shop';
  var offer = source === 'draw' ? st.drawResult : st.shopOffer;
  if (!offer) { this.toast(this.drawErrText('no_offer'), 1500); return; }
  if (!st.reward.open) { this.toast(this.drawErrText('no_reward'), 1600); return; }
  r = meta.chooseSkill(this.data, idx, null, now, { source: source, freeByAd: !!freeByAd });
  if (!r.ok) {
    if (r.error === 'slots_full') {
      var id = offer.ids[idx], type = cfg.skills.typeOf(id);
      this.skillReplace = { source: source, idx: idx, id: id, type: type, freeByAd: !!freeByAd };
      this.merchantOffer = this.data.skillShopOffer || null;
      this.toast('槽位已满：点下方金色高亮的' + (type === 'active' ? '主动' : '被动') + '槽完成替换（未扣刀币）', 2800);
      return;
    }
    this.toast(this.drawErrText(r.error), 1900);
    return;
  }
  this.afterSkillDeal(r);
};
// 满槽选槽预览中点指定槽成交（两仓与机会在同一事务里清掉）
Game.prototype.doSkillReplaceSlot = function (type, slotIdx) {
  if (!this.skillReplace) return;
  var sr = this.skillReplace;
  if (sr.type !== type) { this.toast('主动技能只能替换主动槽，被动技能只能替换被动槽', 1800); return; }
  var r = meta.chooseSkill(this.data, sr.idx, slotIdx, this.p.now(), { source: sr.source, freeByAd: sr.freeByAd });
  if (!r.ok) { this.toast(this.drawErrText(r.error), 1800); return; }
  this.afterSkillDeal(r);
};
Game.prototype.afterSkillDeal = function (r) {
  this.skillReplace = null;
  this.merchantOffer = null;
  this.skillViewMode = 'shop';
  var msg;
  if (r.action === 'replaced' && r.replaced) msg = '已用「' + this.skillName(r.id) + '」替换「' + this.skillName(r.replaced) + '」';
  else msg = '已装备「' + this.skillName(r.id) + '」';
  if (r.freeByAd) msg += '（看广告免费）';
  else if (r.paid > 0) msg += '（花 ' + r.paid + ' 刀币）';
  this.toast(msg, 2300);
  this.playSound('hero');
  this.persist();
};
// 背包技能装入指定槽（若该技能已在其他同类型槽则两槽对调）
Game.prototype.tryEquipBagToSlot = function (bagId, type, slotIdx) {
  var r = meta.equipBagSkill(this.data, bagId, type, slotIdx, this.p.now());
  if (!r.ok) { this.toast(this.drawErrText(r.error), 1800); return false; }
  var nm = this.skillName(bagId), msg;
  if (r.action === 'swapped') msg = '已对调「' + nm + '」与槽位技能';
  else if (r.action === 'replaced') msg = '已换上「' + nm + '」（换下「' + this.skillName(r.replaced) + '」，仍在背包）';
  else msg = '已上阵「' + nm + '」';
  this.bagSel = null;
  this.skillBagSlot = { type: type, index: slotIdx };
  this.toast(msg, 1900);
  this.persist();
  return true;
};
Game.prototype.doStaminaVideo = function () {
  var now = this.p.now(), info = meta.staminaAdInfo(this.data, now), af = this.adFree(), self = this;
  if (!info.canClaim) { this.toast(this.drawErrText(info.error), 2000); return; }
  if (!af && (!this.p || !this.p.adReady || !this.p.showAd)) { this.toast('广告暂未接入：不扣次数也不直接补体力', 2000); return; }
  var grant = function () {
    var r = meta.claimStaminaAd(self.data, self.p.now());
    if (!r.ok) { self.toast(self.drawErrText(r.error), 1800); return; }
    self.persist();
    self.toast('体力 +' + r.add + '（今日广告补体力 ' + r.count + '/' + r.max + '）', 1800);
  };
  if (af) { grant(); return; }
  this.p.showAd(function (ok) {
    if (!ok) { self.toast('广告没看完：不补体力也不扣次数', 1800); return; }
    grant();
  });
};

// ---------- 触屏 ----------
Game.prototype.isPicked = function (from, idx) {
  return !!(this.pickCur && this.pickCur.from === from && this.pickCur.idx === idx);
};
Game.prototype.hintsFor = function (pick) {
  if (!pick || !this.battle) return null;
  // 2026-12-21 用户问题 1：点选棋盘兵种只显示说明/选中框，不再把空格标成可移动目标（移动靠拖动）
  if (pick.from === 'board' && !(this.drag && this.drag.moved)) return null;
  var key = pick.from + ':' + pick.idx + '@' + this.battle.tick;
  if (this.hintCache.key !== key) this.hintCache = { key: key, val: hints.targets(this.battle, pick) };
  return this.hintCache.val;
};

Game.prototype.touchStart = function (pt) {
  if (!pt) return;
  if (!this._audioStarted) { this._audioStarted = true; this.audioReady(); this.syncMusic(); }
  var x = pt.x * this.sx, y = pt.y * this.sx;
  this.touchId = pt.id;
  this.drag = null;
  this.metaDrag = null;
  // 武器页：按下武器标签即准备拖动；弹窗打开时不接管，交给弹窗按钮。
  if (this.screen === 'weapons' && this.overlay === null) {
    var bs = this.buttons, j, b;
    for (j = 0; j < bs.length; j++) {
      b = bs[j];
      if (b.id.indexOf('w:') === 0 && layout.hitRect(b, x, y)) {
        this.metaDrag = {
          idx: +b.id.slice(2), stack: b.stack || null,
          x: x, y: y, sx: x, sy: y, moved: false
        };
        return;
      }
    }
    return;
  }
  if (this.screen !== 'battle' || this.overlay === 'pause' || this.overlay === 'result' || this.overlay === 'help') return;
  // 2026-12-29 WD-182（用户要求）：提示区域（波次大卡片 / 守关将提示卡 / 波次横幅）显示期间，
  // 点击任意地方就提前关闭；这一下只用于关闭，不穿透去选兵/放兵。
  if ((this.waveBoss && this.time < this.waveBoss.until) ||
      (this.bossHint && this.time < this.bossHint.until) ||
      (this.banner && this.time < this.bannerAt)) {
    this.banner = null; this.bannerAt = 0; this.bannerDur = 0;
    this.waveBoss = null; this.bossHint = null;
    return;
  }
  var L = this.L, bt = this.battle, B = bt.boards[0], i, c;
  if (!bt || bt.ended) return;
  this.pickupTap = false;
  // v0.6.26：先看有没有点中战场上的武器碎片（我方掉落才能捡，对手掉落只提示捡不了）
  var dr0 = this.dropAtScreen(x, y);
  if (dr0) {
    this.pickupTap = true;
    if (dr0.b !== 0) {
      this.toast('这是对手掉落的碎片，捡不了', 1400);
    } else {
      var pwhy = bt.would(0, { t: 'pickup', id: dr0.id });
      if (pwhy === 'ok') bt.addCommand(0, { t: 'pickup', id: dr0.id });
      else this.toast('这个碎片已经被捡走或消失了', 1200);
    }
    return;
  }
  for (i = 0; i < L.hand.length; i++) {
    if (B.bench[i] && layout.hitRect(L.hand[i], x, y)) {
      this.drag = { from: 'bench', idx: i, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 };
      return;
    }
  }
  c = layout.hitCell(L.board, x, y);
  if (c >= 0 && B.cellUnit[c]) this.drag = { from: 'board', idx: c, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 };
};

// 屏幕坐标命中最近的未拾取碎片（半径取 SHARDS.pickupRadiusPx，逻辑像素）。
Game.prototype.dropAtScreen = function (x, y) {
  var bt = this.battle, L = this.L, R = L && L.board, r = metaCfg.SHARDS.pickupRadiusPx, i, dr, dx, dy, d2, best = null, bd = r * r + 1;
  if (!bt || !R) return null;
  for (i = 0; i < bt.drops.length; i++) {
    dr = bt.drops[i];
    if (dr.picked) continue;
    dx = layout.px(R, dr.x) - x;
    dy = layout.py(R, dr.y) - y;
    d2 = dx * dx + dy * dy;
    if (d2 <= bd) { best = dr; bd = d2; }
  }
  return best;
};

Game.prototype.touchMove = function (pt) {
  if (!pt || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx;
  if (this.metaDrag) {
    this.metaDrag.x = x;
    this.metaDrag.y = y;
    if (!this.metaDrag.moved && (Math.abs(x - this.metaDrag.sx) > 12 || Math.abs(y - this.metaDrag.sy) > 12)) this.metaDrag.moved = true;
    return;
  }
  if (!this.drag) return;
  this.drag.x = x;
  this.drag.y = y;
  if (!this.drag.moved && (Math.abs(x - this.drag.sx) > 10 || Math.abs(y - this.drag.sy) > 10)) this.drag.moved = true;
  this.drag.cell = this.drag.moved ? layout.hitCell(this.L.board, x, y) : -1;
};

Game.prototype.touchEnd = function (pt) {
  if (!pt || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx, d = this.drag, md = this.metaDrag, bt = this.battle, c, i;
  var px = md ? md.sx : x, py = md ? md.sy : y, all, from;
  this.drag = null;
  this.metaDrag = null;
  this.touchId = null;
  if (this.screen === 'weapons') {
    if (md && md.moved) { this.dropWeaponOnHero(md, x, y); return; }
    // 弹窗打开/普通点按都交给 tap：tap 会只响应弹窗按钮，点背景板则关闭弹窗。
    this.tap(px, py);
    return;
  }
  if (this.screen !== 'battle') { this.tap(x, y); return; }
  if (this.overlay === 'pause' || this.overlay === 'result' || this.overlay === 'help' || this.overlay === 'camp') { this.tap(x, y); return; }
  if (!bt || bt.ended) return;
  if (this.pickupTap) { this.pickupTap = false; return; }
  if (d) {
    if (!d.moved) {
      // 2026-12-27：征兵栏先点一张牌、再点另一格（空位或另一张牌）＝移动 / 交换 / 同种同级合成（与拖动等价）
      if (d.from === 'bench' && this.selected && this.selected.from === 'bench' && this.selected.idx !== d.idx) {
        this.tryBenchDrop(this.selected.idx, d.idx);
        this.selected = null;
        this.unitInfoPick = null;
        return;
      }
      // 2026-12-21 用户第 12 条：点一下兵种/武将（无拖动）显示它的基础说明卡。
      // 用非阻塞浮卡（不做模态），这样"选中→营帐练兵/撤兵"的原流程不受影响。
      this.selected = this.isPicked(d.from, d.idx) ? null : { from: d.from, idx: d.idx };
      this.unitInfoPick = this.selected;
      return;
    }
    this.selected = null;
    this.unitInfoPick = null;
    c = layout.hitCell(this.L.board, x, y);
    if (c >= 0) { this.tryDrop(d, c); return; }
    if (d.from === 'board') {
      for (i = 0; i < this.L.hand.length; i++) if (layout.hitRect(this.L.hand[i], x, y)) { this.tryBack(d.idx, i); return; }
    }
    if (d.from === 'bench') {
      for (i = 0; i < this.L.hand.length; i++) {
        if (i !== d.idx && layout.hitRect(this.L.hand[i], x, y)) { this.tryBenchDrop(d.idx, i); return; }
      }
    }
    return;
  }
  this.tap(x, y);
};

// 局外武器页：把武器标签拖到武将格上完成换装。规则统一走 meta.equipWeapon，
// 这里只负责找目标、选一件没被别人占用的实例，以及给出可读的失败原因。
// 把武器标签拖到武将格（hero:<id>）或基础兵种格（troop:<type>）上。
// 武将：有专属武器的只收专属；3 级将没有专属武器，收同类（枪/剑/弓）里的任何一件（2026-12-26 工作默认）；
// 基础兵种按类别收（如刀兵可装刀/剑，独孤九剑因此能拖给刀兵）。
Game.prototype.dropWeaponOnHero = function (md, x, y) {
  var bs = this.buttons, i, b, targetId = null, st = md.stack, def, used = {}, ids, instId = '', r, k;
  for (i = 0; i < bs.length; i++) {
    b = bs[i];
    if (b.id.indexOf('hero:') === 0 && layout.hitRect(b, x, y)) { targetId = b.id.slice(5); break; }
    if (b.id.indexOf('troop:') === 0 && layout.hitRect(b, x, y)) { targetId = b.id; break; }
  }
  if (!targetId) { this.toast('把武器拖到武将或基础兵种身上'); return; }
  def = st ? cfg.units.WEAPONS[st.d] : null;
  if (!def) { this.toast('这件武器不能装备'); return; }
  if (targetId.indexOf('troop:') === 0) {
    var type = targetId.slice(6), tdef = cfg.units.TROOPS[type];
    if (!tdef) { this.toast('没有这个兵种'); return; }
    if (!cfg.units.troopAcceptsWeapon(type, def.cls, st.d)) {
      this.toast('「' + def.name + '」不能给' + tdef.name + '装备');
      return;
    }
  } else {
    var hid = targetId;
    if (!meta.canUseHero(this.data, hid, this.admin)) {
      this.toast('这位武将尚未解锁实战资格');
      return;
    }
    if (!cfg.units.heroAcceptsWeapon(hid, st.d)) {
      var owner = meta.weaponOwner(st.d);
      if (cfg.units.WEAPONS[cfg.units.HEROES[hid].weapon].owner) {
        if (!owner) {
          var cls = def.cls, hint = [];
          for (k = 0; k < cfg.units.TROOP_ORDER.length; k++) if (cfg.units.troopAcceptsWeapon(cfg.units.TROOP_ORDER[k], cls)) hint.push(cfg.units.TROOPS[cfg.units.TROOP_ORDER[k]].name);
          this.toast('「' + def.name + '」没有专属武将，可拖给' + (hint.length ? hint.join('、') : '基础兵种'));
        } else this.toast('这不是' + cfg.units.HEROES[hid].name + '的专属武器');
      } else {
        // 3 级将：只能换同类武器
        var CLS_NAME = { dao: '刀', jian: '剑', qiang: '枪', gong: '弓', chui: '锤', mao: '矛' };
        this.toast(cfg.units.HEROES[hid].name + '没有专属武器，只能换装' + CLS_NAME[cfg.units.WEAPONS[cfg.units.HEROES[hid].weapon].cls] + '类武器');
      }
      return;
    }
  }
  for (k in this.data.equipped) used[this.data.equipped[k]] = 1;
  ids = st.ids;
  for (k = 0; k < ids.length; k++) {
    if (!used[ids[k]] || this.data.equipped[targetId] === ids[k]) { instId = ids[k]; break; }
  }
  if (!instId) { this.toast('这件武器都已装备在其他角色身上'); return; }
  r = meta.equipWeapon(this.data, targetId, instId);
  if (!r.ok) {
    this.toast(r.error === 'in_use' ? '这件武器正在别的角色身上' : r.error === 'wrong_weapon' ? '这件武器不适合这个目标' : '装备失败');
    return;
  }
  this.playSound('coin');
  var targetName = targetId.indexOf('troop:') === 0 ? cfg.units.TROOPS[targetId.slice(6)].name : cfg.units.HEROES[targetId].name;
  this.toast('已给' + targetName + '换上' + def.name);
  this.persist();
};

Game.prototype.tryDrop = function (pick, c) {
  var bt = this.battle, why;
  if (pick.from === 'board' && pick.idx === c) return;
  why = hints.rejectText(bt, pick, c);
  if (why) { this.toast(why); return; }
  bt.addCommand(0, pick.from === 'board' ? { t: 'move', f: pick.idx, c: c } : { t: 'place', h: pick.idx, c: c });
};

// 2026-12-23 用户反馈：征兵栏内拖动同种同等级兵牌直接合成，不用先放棋盘。
// 2026-12-27 用户要求：征兵栏里的牌可以自由移动位置（第 5 格拖到第 1 格等）。
// 统一走核心命令 benchMove：空位移动、同兵种同级仍优先合成、其余占用格交换位置（见 board.js / WD-146）。
Game.prototype.tryBenchDrop = function (fromH, toH) {
  var bt = this.battle, cmd = { t: 'benchMove', from: fromH, to: toH };
  if (fromH === toH) return;
  if (bt.would(0, cmd) !== 'ok') return;
  bt.addCommand(0, cmd);
};
Game.prototype.tryBack = function (f, h) {
  var bt = this.battle, why = bt.would(0, { t: 'back', f: f, h: h });
  if (why === 'ok') { bt.addCommand(0, { t: 'back', f: f, h: h }); return; }
  this.toast(why === 'kind' ? '这里不能放回征兵栏' : why === 'none' ? '这里已经空了' : '这个位置放不回去');
};

Game.prototype.reasonText = function (reason) {
  if (reason === 'gold') return '馒头不够';
  if (reason === 'charge') return '练兵次数用完了';
  if (reason === 'none') return '这里已经空了';
  if (reason === 'gone') return '碎片已经被捡走或消失了';
  if (reason === 'opp') return '这是对手掉落的碎片，捡不了';
  return '这里放不了';
};

// ---------- 按钮 ----------
// 弹窗背景板点击关闭：所有弹窗（暂停/战报/营帐/说明/约战/新武器/详情/头像选择）统一走这里。
Game.prototype.openOverlay = function (name) {
  if (!this.overlayStack) this.overlayStack = [];
  this.overlayStack.push({ screen: this.screen, overlay: this.overlay || null });
  this.overlayFrom = this.overlay || null;
  this.overlay = name;
};
Game.prototype.closeSubOverlay = function () {
  if (!this.overlayStack) this.overlayStack = [];
  var top = null;
  while (this.overlayStack.length) {
    var e = this.overlayStack.pop();
    if (e && e.screen === this.screen) { top = e; break; }
  }
  var back = top ? top.overlay : null;
  this.overlayFrom = null;
  for (var k = this.overlayStack.length - 1; k >= 0; k--) {
    if (this.overlayStack[k] && this.overlayStack[k].screen === this.screen) {
      this.overlayFrom = this.overlayStack[k].overlay || null;
      break;
    }
  }
  if (back === 'result' && !this.result) back = null;
  this.overlay = back;
  if (!this.overlay) { this.overlayStack = []; this.overlayFrom = null; }
};
Game.prototype.dismissOverlay = function () {
  var o = this.overlay, now = this.p.now();
  if (!o) return;
  if (o === 'pause') { this.overlay = null; this.last = now; }
  else if (o === 'help') {
    this.overlay = this.helpBack !== undefined ? this.helpBack : null;
    if (this.screen === 'battle' && this.battle && this.battle.ended && this.resultShown) this.overlay = 'result';
  }
  else if (o === 'camp') { this.overlay = null; }
  else if (o === 'duelInvite') { this.duelInvite = null; this.overlay = null; }
  else if (o === 'newWeapons') { this.data.newWeapons = []; this.overlay = null; this.persist(); }
  else if (o === 'roster' || o === 'signin' || o === 'unlocksBook') {
    this.closeSubOverlay(); this.rosterSel = null; this.rosterHeroSel = null;
  }
  else if (o === 'heroDetail') { this.closeSubOverlay(); }
  else if (o === 'detail' || o === 'avatarPick' || o === 'unitInfo') { this.overlay = null; this.overlayFrom = null; this.overlayStack = []; }
  else if (o === 'result') { this.goHome(); }   // 退出战报保留未用的技能补给机会（在 data 里持久化）
  else if (o === 'intro') { this.overlay = null; this.introT = 0; }
  else if (this.overlayFrom) { this.closeSubOverlay(); }
  else { this.overlay = null; this.overlayStack = []; }
  if (o !== 'result') this.skillReplace = null;   // 关闭弹窗绝不成交选槽预览（保留机会）
};
Game.prototype.tap = function (x, y) {
  var bs = this.buttons, i, b, start;
  // 开场横幅不是弹窗：点一下直接收起，但这一下仍可落到下层的按钮上（不吞掉征兵等点击）
  if (this.overlay === 'intro') { this.overlay = null; this.introT = 0; }
  // 弹窗打开时只响应弹窗层按钮；没点中按钮且点在面板外（背景板）就关闭弹窗
  if (this.overlay !== null && bs.overlayStart !== undefined) {
    start = bs.overlayStart;
    for (i = start; i < bs.length; i++) {
      b = bs[i];
      if (b.r !== undefined) {
        if (layout.hitCircle(b, x, y)) { this.playSound('tap'); this.action(b.id, b, x, y); return; }
      } else if (layout.hitRect(b, x, y)) { this.playSound('tap'); this.action(b.id, b, x, y); return; }
    }
    var panel = this.draw.overlayPanel;
    if (!panel || !layout.hitRect(panel, x, y)) this.dismissOverlay();
    return;
  }
  for (i = 0; i < bs.length; i++) {
    b = bs[i];
    if (b.r !== undefined) {
      if (layout.hitCircle(b, x, y)) { this.playSound('tap'); this.action(b.id, b, x, y); return; }
    } else if (layout.hitRect(b, x, y)) { this.playSound('tap'); this.action(b.id, b, x, y); return; }
  }
};

Game.prototype.action = function (id, b, x, y) {
  var now = this.p.now(), r, i;
  if (id === 'wheelSkip') { this.wheelSpin = null; return; }
  if (id === 'start' || id === 'restart') {
    if (this.result) this.goHome();
    this.startMatch();
  } else if (id === 'skills') {
    // 进入技能页：保留持久机会与双仓候选，默认定位到「待确认抽中结果」或商店页
    if (this.screen === 'battle') { this.screen = 'skills'; this.overlay = null; this.battle = null; this.result = null; this.duelLast = null; }
    else { this.screen = 'skills'; this.overlay = null; }
    this.overlayFrom = null;
    this.overlayStack = [];
    this.skillReplace = null;
    this.bagSel = null;
    this.skillBagSlot = null;
    this.bagPage = 0;
    this.skillViewMode = this.data.skillDrawResult ? 'drawResult' : 'shop';
    if (this.data.skillReward && this.data.skillReward.open && !this.data.skillShopOffer) {
      meta.openSkillShop(this.data, now, this.admin);
    }
    this.merchantOffer = this.data.skillShopOffer || null;
    this.persist();
  } else if (id === 'skillClose') {
    this.skillReplace = null; this.bagSel = null; this.skillBagSlot = null;
    var hadOpen = !!(this.data.skillReward && this.data.skillReward.open);
    this.screen = 'home'; this.overlay = null; this.overlayFrom = null; this.overlayStack = [];
    if (hadOpen) this.toast('本次补给机会已保留，可随时进技能页继续使用', 2000);
  } else if (id === 'skillTabShop') {
    this.skillViewMode = 'shop'; this.skillReplace = null;
    if (this.data.skillReward && this.data.skillReward.open && !this.data.skillShopOffer) {
      meta.openSkillShop(this.data, now, this.admin);
    }
    this.merchantOffer = this.data.skillShopOffer || null;
    this.persist();
  } else if (id === 'skillTabDraw') {
    this.skillViewMode = this.data.skillDrawResult ? 'drawResult' : 'draw';
    this.skillReplace = null;
  } else if (id === 'roster') {
    this.openOverlay('roster');
    this.rosterSel = null; this.rosterHeroSel = null;
  } else if (id === 'closeRoster') {
    this.closeSubOverlay(); this.rosterSel = null; this.rosterHeroSel = null;
  } else if (id === 'rosterRemoveHero') {
    var rmId = this.rosterHeroSel;
    if (!rmId) { this.toast('先点一个池内（金框）武将其选中，再点撤出', 1700); return; }
    r = meta.rosterRemoveHero(this.data, rmId);
    if (!r.ok) { this.toast(this.rosterErrText(r.error), 1700); return; }
    this.rosterHeroSel = null;
    this.toast('已将「' + cfg.units.HEROES[rmId].name + '」撤出到候补（现字池 ' + this.data.roster.heroes.length + ' 人）', 1800);
    this.persist();
  } else if (id === 'rosterRecommend') {
    r = meta.applyRecommendedRoster(this.data, this.admin);
    this.rosterHeroSel = null;
    if (!r.ok) { this.toast('推荐阵容暂不可用', 1500); return; }
    this.toast('已采用推荐字池（' + r.heroes.length + ' 人），兵种保持你的选择', 1800);
    this.persist();
  } else if (id === 'unlocksBook') {
    this.openOverlay('unlocksBook');
  } else if (id === 'closeUnlocks') {
    this.closeSubOverlay();
  } else if (id.indexOf('unlockTab:') === 0) {
    var ut = id.slice(11);
    if (ut === 'heroes' || ut === 'troops' || ut === 'skills' || ut === 'maps') this.unlockTab = ut;
  } else if (id === 'signin') {
    this.openOverlay('signin');
  } else if (id === 'closeSignin') {
    this.closeSubOverlay();
  } else if (id === 'signinClaim') {
    r = meta.claimSignin(this.data, now);
    if (!r.ok) { this.toast(this.drawErrText(r.error), 1800); return; }
    var sgMsg = '签到成功：体力 +' + r.stamina + (r.stamina < r.staminaRequested ? '（暂存已满 30）' : '') + '，刀币 +' + r.coins;
    if (r.shards > 0) sgMsg += '，武将碎片 +' + r.shards;
    if (r.pity) sgMsg += '（保底触发）';
    if (r.milestoneWeapon) sgMsg += '；累计满 ' + metaCfg.SIGNIN.milestoneEvery + ' 天赠蓝武「' + r.milestoneWeapon.name + '」';
    this.toast(sgMsg, 3400);
    this.playSound('coin');
    this.persist();
  } else if (id === 'signinDouble') {
    var sgInfo = meta.signinInfo(this.data, now), afSg = this.adFree(), selfSg = this;
    if (!sgInfo.doubleAvailable) { this.toast(sgInfo.claimed ? '今日双倍奖励已领过（每天限 1 次）' : '请先完成今日签到再双倍领取', 1900); return; }
    if (!afSg && (!this.p || !this.p.adReady || !this.p.showAd)) { this.toast('广告暂未接入，暂不能双倍领取', 1800); return; }
    var grantDouble = function () {
      var rd = meta.claimSigninDouble(selfSg.data, selfSg.p.now());
      if (!rd.ok) { selfSg.toast(rd.error === 'already_doubled' ? '今日已双倍领过' : '暂时不能双倍领取', 1700); return; }
      selfSg.persist();
      selfSg.toast('今日奖励已双倍：刀币 +' + rd.coins + (rd.shards ? '，武将碎片 +' + rd.shards : '') + (rd.stamina ? '，体力 +' + rd.stamina : ''), 2600);
      selfSg.playSound('coin');
    };
    if (afSg) grantDouble();
    else this.p.showAd(function (ok) {
      if (!ok) { selfSg.toast('广告没看完，双倍未领取（基础奖励已到手）', 1900); return; }
      grantDouble();
    });
  } else if (id.indexOf('shardUnlockHero:') === 0) {
    var shId = id.slice(16);
    r = meta.unlockHeroWithShards(this.data, shId, now);
    if (!r.ok) {
      if (r.error === 'shards') this.toast('武将碎片不够：需要 ' + r.need + ' 个，当前 ' + r.have + ' 个（签到可抽）', 2200);
      else this.toast(this.drawErrText(r.error), 1800);
      return;
    }
    this.toast('碎片兑换成功！已解锁「' + cfg.units.HEROES[shId].name + '」实战资格（可在阵容页换入字池）', 2600);
    this.playSound('hero');
    this.persist();
  } else if (id.indexOf('rosterSlot:') === 0) {
    var rk = +id.slice(11);
    this.rosterSel = (this.rosterSel === rk) ? null : rk;
  } else if (id.indexOf('rosterTroop:') === 0) {
    this.doRosterTroop(id.slice(12));
  } else if (id.indexOf('rosterHero:') === 0) {
    this.doRosterHero(id.slice(11));
  } else if (id === 'rosterAddHero') {
    var ah = meta.rosterAddHero(this.data, this.metaHero || '', this.admin);
    if (!ah.ok) { this.toast(this.rosterErrText(ah.error), 1500); return; }
    this.toast('「' + (cfg.units.HEROES[this.metaHero] ? cfg.units.HEROES[this.metaHero].name : '') + '」已加入字池', 1600);
    this.persist();
  } else if (id === 'postDraw') {
    this.doPostDraw();
  } else if (id === 'postShop') {
    this.doPostShop();
  } else if (id.indexOf('skillAdFree:') === 0) {
    this.doShopAdFree(+id.slice(12));
  } else if (id.indexOf('skillBuy:') === 0) {
    this.doSkillChoose(+id.slice(9), false, false);
  } else if (id.indexOf('skillChoose:') === 0) {
    this.doSkillChoose(+id.slice(12), this.skillViewMode === 'drawResult', false);
  } else if (id === 'skillDrawConfirm') {
    if (this.data.skillDrawResult) this.doSkillChoose(this.data.skillDrawResult.pick, true, false);
    else this.toast(this.drawErrText('no_offer'), 1500);
  } else if (id.indexOf('skillSlotTap:') === 0) {
    var stParts = id.slice(13).split(':'), stType = stParts[0], stIdx = +stParts[1];
    if (this.skillReplace) { this.doSkillReplaceSlot(stType, stIdx); }
    else if (this.bagSel) { this.tryEquipBagToSlot(this.bagSel, stType, stIdx); }
    else {
      var sameSel = this.skillBagSlot && this.skillBagSlot.type === stType && this.skillBagSlot.index === stIdx;
      this.skillBagSlot = sameSel ? null : { type: stType, index: stIdx };
      if (this.skillBagSlot) this.toast('已选中槽位：再点下方背包里的' + (stType === 'active' ? '主动' : '被动') + '技能即可装入/对调', 2000);
    }
  } else if (id.indexOf('bagSkill:') === 0) {
    var bsId = id.slice(9), bsType = cfg.skills.typeOf(bsId);
    if (!bsType) return;
    if (this.skillBagSlot && this.skillBagSlot.type === bsType) {
      this.tryEquipBagToSlot(bsId, bsType, this.skillBagSlot.index);
      return;
    }
    this.bagSel = (this.bagSel === bsId) ? null : bsId;
    if (this.bagSel) this.toast('已选背包「' + this.skillName(bsId) + '」：再点上方' + (bsType === 'active' ? '主动' : '被动') + '槽装入或对调', 2000);
  } else if (id === 'bagPrev' || id === 'bagNext') {
    var bagLen = (this.data.skillBag || []).length, bagPages = Math.max(1, Math.ceil(bagLen / 9));
    this.bagPage = ((this.bagPage || 0) + (id === 'bagNext' ? 1 : -1) + bagPages) % bagPages;
    this.bagSel = null;
  } else if (id === 'skillUnequip') {
    if (!this.skillBagSlot) { this.toast('先点一个要卸下的技能槽', 1500); return; }
    r = meta.unequipSlot(this.data, this.skillBagSlot.type, this.skillBagSlot.index, now);
    if (!r.ok) { this.toast(this.drawErrText(r.error), 1500); return; }
    var unId = r.id;
    this.toast('已卸下「' + this.skillName(unId) + '」（仍在今日背包，0 点清空）', 1800);
    this.persist();
  } else if (id.indexOf('skillReplace:') === 0) {
    if (!this.skillReplace) return;
    var rpParts = id.slice(13).split(':'), rpType = this.skillReplace.type, rpSlot;
    if (rpParts.length === 2) { rpType = rpParts[0]; rpSlot = +rpParts[1]; }
    else rpSlot = +rpParts[0];
    this.doSkillReplaceSlot(rpType, rpSlot);
  } else if (id === 'skillReplaceCancel') {
    this.skillReplace = null;
    this.toast('已取消购买，本次机会已保留（未扣刀币）', 1800);
  } else if (id === 'skillSkipOffer') {
    r = meta.skipSkillOffer(this.data, now);
    this.skillReplace = null;
    this.merchantOffer = null;
    this.skillViewMode = 'shop';
    this.toast(r.ok ? '已取消不替换：本次机会已用完（未扣刀币，背包不变）' : this.drawErrText(r.error), 2100);
    this.persist();
  } else if (id === 'skillCloseKeep') {
    this.skillReplace = null;
    if (this.overlay === 'result' || this.screen === 'battle') this.goHome();
    else { this.screen = 'home'; this.overlay = null; this.overlayFrom = null; }
    if (this.data.skillReward && this.data.skillReward.open) this.toast('机会已保留，可在技能页随时继续使用', 2000);
  } else if (id === 'duelAccept') {
    if (!this.duelInvite) { this.overlay = null; return; }
    var inv = this.duelInvite;
    this.duelInvite = null;
    this.overlay = null;
    this.startMatch({ duel: inv });
    this.toast('约战已开始，正在匹配实力相近的对手', 1700);
  } else if (id === 'duelDecline') {
    this.duelInvite = null;
    this.overlay = null;
    this.toast('已暂不应战，好友可以再邀你', 1500);
  } else if (id === 'shareDuelResult') {
    if (!this.duelResultPayload) { this.toast('这局不是好友约战', 1400); return; }
    var okRes = this.p.share && this.p.share('好友约战结果：' + (this.duelLast && this.duelLast.win ? '我赢了' : '我输了') + '（第 ' + (this.duelLast ? this.duelLast.wave : 0) + ' 波）', 'duelres=' + encodeURIComponent(this.duelResultPayload));
    this.toast(okRes ? '应战结果已分享给好友' : '分享未完成', 1600);
  } else if (id === 'skipMatch') {
    if (this.screen === 'match' && this.match) {
      this.matchToken++;
      if (!this.match.oppRankName) this.setupMirrorOpp();
      this.match.state = 'battle';
      this.beginBattle();
    }
  } else if (id === 'help') { this.helpBack = this.overlay; this.overlay = 'help'; }
  else if (id === 'closeHelp' || id === 'closeHelpBattle') {
    this.overlay = this.helpBack !== undefined ? this.helpBack : null;
    if (this.screen === 'battle' && this.battle && this.battle.ended && this.resultShown) this.overlay = 'result';
  }
  else if (id === 'resume') { this.overlay = null; this.last = now; }
  else if (id === 'home' || id === 'merchantClose') this.goHome();
  else if (id === 'pause') this.overlay = 'pause';
  else if (id === 'camp') this.overlay = 'camp';
  else if (id === 'closeCamp') this.overlay = null;
  else if (id === 'campFarm') {
    // 2026-12-21 农民暂不做（被动技能体系第二版再做）：按钮已不画，这里只留防御
    if (!cfg.eco.farmerOpen) return;
    this.overlay = null;
    this.farmerMode = true;
    this.toast('点一个空格放农民（' + cfg.eco.farmerCost + ' 馒头）');
  }
  else if (id === 'campTrain') {
    var Bt = this.battle.boards[0];
    if (Bt.trainLeft <= 0) { this.toast('练兵次数用完了'); return; }
    this.battle.addCommand(0, { t: 'train' });
    this.overlay = null;
  }
  else if (id === 'campSell') {
    if (this.selected && this.selected.from === 'board') {
      this.battle.addCommand(0, { t: 'sell', c: this.selected.idx });
      this.selected = null;
      this.overlay = null;
    } else this.toast('先点一下自己的单位，再打开营帐');
  }
  // 头像：点首页头像打开「更换头像」弹窗；齿轮打开设置
  else if (id === 'avatar') { this.overlay = 'avatarPick'; }
  else if (id.indexOf('pickAvatar:') === 0) {
    var av = id.slice(11);
    if (metaCfg.AVATARS.indexOf(av) < 0) { this.toast('没有这个头像'); return; }
    this.data.avatar = av;
    this.overlay = null;
    this.persist();
    this.toast('已更换头像：' + (metaCfg.AVATAR_NAMES[av] || av), 1500);
  }
  else if (id === 'closeAvatar') { this.overlay = null; }
  else if (id === 'settings') { this.screen = 'settings'; this.overlay = null; this.overlayFrom = null; this.overlayStack = []; }
  else if (id === 'talents') {
    // 2026-12-20 按原版玩法取消天赋树体系：首页已不绘制此入口，这里只留可恢复的防御。
    // 未开放时静默忽略（不再弹「暂未开放」提示）；第二版 cfg.talents.OPEN=true 并放开首页绘制即恢复。
    if (!cfg.talents.OPEN) return;
    this.screen = 'talents'; this.overlay = null; this.talentSel = null;
  }
  else if (id === 'closeTalentClosed') { this.overlay = null; }
  else if (id.indexOf('talentTab:') === 0) {
    var tt = id.slice(10);
    if (cfg.talents.TABS[tt]) { this.talentTab = tt; this.talentSel = null; }
  }
  else if (id.indexOf('talentNode:') === 0) {
    var tn = +id.slice(11);
    this.talentSel = this.talentSel === tn ? null : tn;
  }
  else if (id === 'talentUpgrade') {
    if (!cfg.talents.OPEN) { this.toast('天赋序列暂未开放，第二版开放'); return; }
    if (this.talentSel === null || this.talentSel === undefined) { this.toast('先点一个天赋节点看说明'); return; }
    r = meta.upgradeTalent(this.data, this.talentTab, this.talentSel);
    if (!r.ok) {
      this.toast(r.error === 'points' ? '可用技能点不够（每升一个大段位 +1 点）' : r.error === 'locked' ? '请先点满上一格' : r.error === 'max' ? '这一格已经点满了' : '现在不能升级');
      return;
    }
    this.playSound('hero');
    this.toast('天赋升级：' + cfg.talents.TABS[this.talentTab].nodes[this.talentSel].name + '（' + r.level + ' 级）', 1500);
    this.persist();
  }
  else if (id === 'notice') { this.screen = 'notice'; this.data.noticeRead = true; this.persist(); }
  else if (id === 'stamina') { this.screen = 'stamina'; this.overlay = null; this.overlayFrom = null; this.overlayStack = []; }
  else if (id === 'rank') { this.screen = 'rank'; this.rankTab = 'total'; this.overlayFrom = null; this.overlayStack = []; }
  else if (id === 'weapons') { this.screen = 'weapons'; this.metaPage = 0; this.metaShardPage = 0; this.metaSel = 0; this.overlay = this.data.newWeapons.length ? 'newWeapons' : null; this.overlayFrom = null; this.overlayStack = []; }
  else if (id === 'acceptNewWeapons') {
    this.data.newWeapons = [];
    this.overlay = null;
    this.persist();
    this.toast('新武器已放进背包');
  }
  else if (id === 'taoyuan') { this.screen = 'taoyuan'; }
  else if (id.indexOf('taoyuan:card:') === 0) {
    this.toast((b && b.label ? b.label : '桃园') + ' · 分享约战链接给好友就能开打', 1600);
  }
  else if (id === 'back') { this.screen = 'home'; this.overlay = null; this.overlayFrom = null; this.overlayStack = []; this.resetAsk = false; this.skillReplace = null; }
  else if (id === 'noticeRead') { this.screen = 'home'; this.data.noticeRead = true; this.persist(); }
  else if (id === 'share' || id === 'inviteDuel') {
    // 桃园结义 / 好友约战：d2 码携带我的星数+1级技能+4兵种+12~15字池，地图用今日合法每日图
    var dSeed = ((Math.floor(now) % 1000000007) * 17 + 5 + this.data.plays) >>> 0;
    if (!dSeed) dSeed = 1;
    var adminMapCfg = this.hasAdminConfig ? adminMod.mapRotationCfg(this.admin) : (this.p.getMapRotationConfig ? this.p.getMapRotationConfig() : null);
    var dMap = meta.dailyMapForProfile(this.data, now, adminMapCfg, this.admin);
    this.persist();
    var payload = meta.makeDuelPayload(this.data, dMap, dSeed);
    var okInv = this.p.share && this.p.share('赵云与阿斗：我在' + cfg.MAPS[dMap].name + '等你来战（约战）', 'duel=' + encodeURIComponent(payload));
    this.toast(okInv ? '分享约战链接已发出，等好友应战' : '分享未完成，没发出约战', 1800);
  }
  else if (id === 'buyStamina') {
    var stB = meta.staminaInfo(this.data, now);
    if (stB.cur >= stB.storeMax) { this.toast('体力已达暂存上限 ' + stB.storeMax); return; }
    if (this.data.coins < 30) { this.toast('刀币不够（需要 30 刀币）'); return; }
    this.data.coins -= 30;
    if (this.data.energyDate !== meta.dateKey(now)) { this.data.energy = stB.cur; this.data.energyDate = meta.dateKey(now); }
    this.data.energy = Math.min(stB.storeMax, stB.cur + 5);
    this.persist();
    this.toast('体力 +5（当前 ' + this.data.energy + '/' + stB.storeMax + '）');
  }
  else if (id === 'staminaVideo') {
    this.doStaminaVideo();
  }
  else if (id === 'musicSlide' || id === 'soundSlide') {
    var sl = b.slide;
    if (sl) {
      var val = Math.max(0, Math.min(100, Math.round((x - sl.x) / sl.w * 100)));
      if (id === 'musicSlide') this.data.settings.music = val;
      else this.data.settings.sound = val;
      this.persist();
      if (id === 'musicSlide') this.syncMusic();
      else if (val > 0) { this.audioReady(); this.playSound('coin'); }
    }
  }
  else if (id.indexOf('tab:') === 0) { this.rankTab = id.slice(4); this.persist(); }
  else if (id === 'claimSalary') {
    r = meta.claimSalary(this.data, now);
    this.toast(r.ok ? '俸禄 +' + r.coins + ' 刀币' : r.error === 'time_rollback' ? '设备时间异常' : '今天已经领过了');
    this.persist();
  }
  else if (id.indexOf('w:') === 0) { this.metaSel = +id.slice(2); this.overlay = 'detail'; }
  else if (id.indexOf('shard:') === 0) {
    // v0.6.26：点碎片小签只看进度，不参与拖拽装备（满 10 会自动合成）
    var sd0 = id.slice(6), sdef0 = cfg.units.WEAPONS[sd0], sn0 = (this.data.shards && this.data.shards[sd0]) || 0;
    this.toast((sdef0 ? sdef0.name : '武器') + ' 碎片 ' + sn0 + '/' + metaCfg.SHARDS.perCraft + '：击败敌方武将掉落，点击拾取，满 ' + metaCfg.SHARDS.perCraft + ' 自动合成 1 把武器', 2000);
  }
  else if (id === 'shardPagePrev' || id === 'shardPageNext') {
    var spTotal = Math.max(1, Math.ceil(this.shardList().length / 10));
    this.metaShardPage = ((this.metaShardPage || 0) + (id === 'shardPageNext' ? 1 : -1) + spTotal) % spTotal;
  }
  else if (id.indexOf('hero:') === 0) {
    this.metaHero = id.slice(5);
    if (this.screen === 'weapons' && this.overlay === null) { this.overlay = 'heroDetail'; this.overlayFrom = null; this.overlayStack = []; }
    else this.openOverlay('heroDetail');
  }
  else if (id === 'closeHeroDetail') {
    this.closeSubOverlay();
  }
  else if (id === 'closeUnitInfo') { this.overlay = null; this.selected = null; this.unitInfoPick = null; }
  else if (id === 'equipHeroWeapon') {
    // 2026-12-26 v3：3 级将没有专属武器，按钮在"同类武器"里挑品质最高的一件；其余武将仍只认自己那一件专属
    var heroId2 = this.metaHero || cfg.units.HERO_ORDER[0], inst2 = null, used2 = {}, q2 = -1, kk;
    for (kk in this.data.equipped) if (kk !== heroId2) used2[this.data.equipped[kk]] = 1;
    for (kk in this.data.weapons) {
      if (used2[kk] || !cfg.units.heroAcceptsWeapon(heroId2, this.data.weapons[kk].d)) continue;
      var qr = metaCfg.QUALITY_ORDER.indexOf(this.data.weapons[kk].q);
      if (qr > q2) { q2 = qr; inst2 = kk; }
    }
    if (!inst2) this.toast(cfg.units.WEAPONS[cfg.units.HEROES[heroId2].weapon].owner ? '背包里还没有这件专属武器，打几局会掉落' : '背包里还没有这类武器，打几局会掉落');
    else {
      r = meta.equipWeapon(this.data, heroId2, inst2);
      this.toast(r.ok ? '已换上品质最高的' + cfg.units.WEAPONS[this.data.weapons[inst2].d].name : '装备失败');
      this.persist();
    }
  }
  else if (id === 'closeDetail') this.overlay = null;
  else if (id === 'equip') {
    // 兜底入口：详情弹窗按原版已删掉按钮，这里仍按栈索引取代表实例，避免旧调用错位。
    var stList = this.weaponStacks(), stPick = stList[this.metaSel || 0];
    var inst = stPick ? this.data.weapons[stPick.ids[0]] : null, heroId, ok = false;
    if (!inst) return;
    for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
      heroId = cfg.units.HERO_ORDER[i];
      if (cfg.units.HEROES[heroId].weapon !== inst.d || !meta.canUseHero(this.data, heroId, this.admin)) continue;
      r = meta.equipWeapon(this.data, heroId, inst.id);
      if (r.ok) { ok = true; break; }
    }
    this.toast(ok ? '已装备给 ' + cfg.units.HEROES[heroId].name : '这件武器没有可装备的武将');
    this.persist();
  }
  else if (id === 'pagePrev' || id === 'pageNext') {
    var total = Math.max(1, Math.ceil(this.weaponStacks().length / 30));
    this.metaPage = ((this.metaPage || 0) + (id === 'pageNext' ? 1 : -1) + total) % total;
    this.metaSel = 0;
  }
  else if (id === 'recycle') {
    var ids = [], wl = this.weaponList(), k;
    for (k = 0; k < wl.length; k++) if (!wl[k].equippedTo) ids.push(wl[k].id);
    r = meta.recycleWeapons(this.data, ids);
    this.toast(r.ok ? '回收 ' + r.count + ' 件，得 ' + r.coins + ' 刀币' : '没有可回收的武器');
    this.metaSel = 0;
    this.persist();
  }
  else if (id === 'toggleDamage') { this.data.settings.damage = !this.data.settings.damage; this.persist(); }
  else if (id === 'toggleSmooth') {
    this.data.settings.smooth = !this.data.settings.smooth;
    this.persist();
    this.resize();   // 切换后立即重设画布分辨率，不用等下一次开屏/窗口变化
  }
  else if (id === 'toggleVibrate') { this.data.settings.vibrate = !this.data.settings.vibrate; this.persist(); }
  else if (id === 'musicMinus' || id === 'musicPlus') {
    this.data.settings.music = Math.max(0, Math.min(100, this.data.settings.music + (id === 'musicPlus' ? 10 : -10)));
    this.persist();
    this.syncMusic();
  } else if (id === 'soundMinus' || id === 'soundPlus') {
    this.data.settings.sound = Math.max(0, Math.min(100, this.data.settings.sound + (id === 'soundPlus' ? 10 : -10)));
    this.persist();
    this.playSound('coin');
  } else if (id === 'copyUid') {
    if (this.p.copyText) { this.p.copyText(this.data.uid); this.toast('uid 已复制'); }
    else this.toast('uid：' + this.data.uid);
  } else if (id === 'resetAsk') this.resetAsk = true;
  else if (id === 'resetNo') this.resetAsk = false;
  else if (id === 'resetYes') {
    this.data = meta.resetProfile(now);
    this.resetAsk = false;
    this.screen = 'home';
    this.overlay = null;
    this.merchantOffer = null;
    this.skillReplace = null;
    this.bagSel = null;
    this.skillBagSlot = null;
    this.skillViewMode = 'shop';
    this.persist();
    this.toast('本地存档已清除');
  }
  else if (id === 'summon') {
    var B = this.battle.boards[0];
    if (this.battle.ended) return;
    if (B.bench.every(function (c) { return !!c; })) { this.toast('征兵栏满了，先上阵再征兵'); return; }
    if (B.gold < B.summonCost()) { this.toast('馒头不够：征兵要 ' + B.summonCost() + ' 个'); return; }
    this.battle.addCommand(0, { t: 'summon' });
  }
  else if (id === 'adShovel') {
    // 2026-12-21 用户第 9 条：看广告得 2 把铲子。
    // 2026-12-28 审查 E3：只有平台真正接了广告 SDK（p.adReady=true）才允许走广告入口；
    // 回调回来校验还是同一局、没结束，才发命令；失败/未看完不发奖励；数量固定 2 把。
    var self = this, bt = this.battle;
    if (!bt || bt.ended) return;
    // 2026-12-29 WD-183：后台白名单免广告用户（自己/朋友）和全体免广告开关可直接领铲子，不调用广告
    var adsFree = this.adFree();
    if (!adsFree && (!this.p || !this.p.adReady)) { this.toast('原型未接真实广告，广告铲子暂未开放', 1600); return; }
    if (bt.would(0, { t: 'adShovel' }) !== 'ok') { this.toast('现在没有可开的地'); return; }
    if (adsFree) {
      bt.addCommand(0, { t: 'adShovel' });
      this.toast('获得 2 把铲子（免广告）', 1800);
      return;
    }
    if (!this.p.showAd) { this.toast('当前环境不支持广告'); return; }
    this.p.showAd(function (ok) {
      if (!ok) { self.toast('广告没看完，这次不算', 1500); return; }
      if (self.battle !== bt || bt.ended) return;
      bt.addCommand(0, { t: 'adShovel' });
      self.toast('获得 2 把铲子', 1800);
    });
  }
  else if (id.indexOf('active:') === 0) {
    if (!this.battle || this.battle.ended) return;
    var aSlot = +id.slice(7), Bx = this.battle.boards[0];
    var aSk = Bx.activeSkills && Bx.activeSkills[aSlot];
    if (!aSk) return;
    if (aSk.cd > 0) { this.toast('技能冷却中（' + Math.ceil(aSk.cd * cfg.eco.tickMs / 1000) + ' 秒）', 1100); return; }
    var why = this.battle.would(0, { t: 'active', slot: aSlot });
    if (why !== 'ok') { this.toast(why === 'cd' ? '技能冷却中' : '现在放不了这个技能', 1200); return; }
    this.battle.addCommand(0, { t: 'active', slot: aSlot });
  }
  else if (id === 'board') {
    var c = layout.hitCell(this.L.board, x, y), B3 = this.battle.boards[0];
    if (c < 0) return;
    if (this.farmerMode) {
      this.battle.addCommand(0, { t: 'farmer', c: c });
      this.farmerMode = false;
      return;
    }
    if (this.selected) {
      var sel0 = this.selected;
      // 2026-12-21 用户问题 1：点选棋盘上的兵种后再点空格子，原版不会把兵移过去（移动必须拖动）。
      // 这里只有「点征兵栏的牌再点空格」仍可直接放置；点棋盘兵种再点空格只取消选中。
      if (sel0.from === 'board') {
        if (c === sel0.idx || !B3.cellUnit[c]) {
          this.selected = null;
          this.unitInfoPick = null;
          return;
        }
        this.tryDrop(sel0, c);
        this.selected = null;
        this.unitInfoPick = null;
        return;
      }
      this.tryDrop(sel0, c);
      this.selected = null;
      this.unitInfoPick = null;
      return;
    }
    if (B3.cellUnit[c]) this.selected = { from: 'board', idx: c };
    return;
  }
  else if (id.indexOf('bench:') === 0) {
    var hi = +id.slice(6), B4 = this.battle.boards[0];
    if (hi < 0 || hi >= B4.bench.length) return;
    // 2026-12-27：先点一张兵营牌，再点另一格（空位或别的牌）＝移动 / 交换 / 同种同级合成（与拖动等价）
    if (this.selected && this.selected.from === 'bench' && this.selected.idx !== hi) {
      this.tryBenchDrop(this.selected.idx, hi);
      this.selected = null;
      this.unitInfoPick = null;
      return;
    }
    if (!B4.bench[hi]) { this.selected = null; return; }
    this.selected = this.isPicked('bench', hi) ? null : { from: 'bench', idx: hi };
    return;
  }
  else if (id === 'board-cell') { return; }
};

Game.prototype.talentState = function () { return meta.talentState(this.data); };

module.exports = { Game: Game };
