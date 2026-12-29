'use strict';
// 2026-12-29 WD-193~195（D1~D8 用户裁决落地）：段位解锁与容量限制。
// 纯数据表：星数 = 实战解锁所需星星；0 = 0 星即可用。段位刻度每段 15 星（0~179），星数本身不设 179 硬顶。
//   技能：初始 14 个，其余按星数解锁；当天已获得过的技能进 skillBag，不再出现在商店/转盘候选里。
//   兵种：初始 4 = 刀 / 弓 / 枪 / 锤，骑 30 / 矛 75 / 弩 120 解锁。
//   武将（D1 A）：基础 12 = 刘备·关羽·张飞·马超·黄忠·赵云 + 关平·关兴·张苞·黄盖·黄祖 + 张翼；
//         马谡移到中段 60 星（工作默认：千户门槛，避免 30 星段过挤）。
//         马忠（D8）：保留 120 星解锁，同时支持武将碎片 20 个兑换（碎片来自每日签到）；不走头像解锁。
//   池规则（D3 A）：玩家在 12~15 人内自主决定字池，新解锁只进候补，不自动塞入字池。
//   地图：初始 2（巨鹿·云梦），逐段解锁至 12；每日轮换只在已解锁 ∩ 后台启用的池内转。
module.exports = {
  version: 1,
  limits: {
    drawCandidates: 8,     // 技能抽奖：从随机 8 个候选（主被动混合）中抽 1
    shopCandidates: 3,     // 技能购买：随机 3 个候选
    rosterTroops: 4,       // 兵种上阵恒 4
    rosterHeroesMin: 12,   // 武将池下限（防「只留 2~3 将刷字」漏洞）
    rosterHeroesMax: 15    // 武将池上限（满 15 走替换，不能直接删除）
  },
  skills: {
    // 初始 14（士兵 0 星）
    shenbingfu: 0, maobi: 0, lianbingfu: 0, baozi: 0, lajitong: 0, dilei: 0,
    luoyangchan: 0, nongmin: 0, jinchanchan: 0, zhaoxianbang: 0, mojinxiaowei: 0, yuni: 0, dabuwan: 0, shengzhiling: 0,
    // 伍长 15
    xianjing: 15, yunshi: 15,
    // 什长 30
    yantai: 30, jiangyaofu: 30,
    // 百户 45
    gongsuzhange: 45,
    // 千户 60：攻速符（高阶主动，用户点名示例）
    gongsufu: 60,
    // 校尉 75
    gongsufuquant: 75, baimabingfu: 75,
    // 都尉 90
    qitoubingjin: 90,
    // 指挥使 105
    xumingdan: 105,
    // 总兵 120
    gongjizhange: 120
  },
  troops: {
    dao: 0, gong: 0, qiang: 0, chui: 0,
    qi: 30,     // 骑兵：什长 30 星
    mao: 75,    // 矛兵：校尉 75 星
    nu: 120     // 弩兵：总兵 120 星
  },
  heroes: {
    // 基础 12（0 星）：已确认 6 + 原版紫 5 + 张翼（D1 A）
    liubei: 0, guanyu: 0, zhangfei: 0, machao: 0, huangzhong: 0, zhaoyun: 0,
    guanping: 0, guanxing: 0, zhangbao: 0, huanggai: 0, huangzu: 0, zhangyi: 0,
    zhanghe: 30,   // 什长
    lidian: 45,    // 百户
    masu: 60,      // 千户（马谡从中段起步，工作默认 60 星）
    lvmeng: 75,    // 校尉
    zhangliao: 90, // 都尉
    mazhong: 120,  // 总兵（或 20 武将碎片兑换，D8）
    dianwei: 135,  // 都统
    lvbu: 165      // 大将军（最强金将最后解锁）
  },
  heroShardCost: { mazhong: 20 },
  // 推荐武将池与默认补池的优先顺序（前 12 即基础 12，往后按解锁进度顺延）
  rosterPriority: [
    'zhaoyun', 'guanyu', 'zhangfei', 'liubei', 'machao', 'huangzhong',
    'zhangyi', 'guanping', 'guanxing', 'zhangbao', 'huanggai', 'huangzu',
    'zhanghe', 'lidian', 'masu', 'lvmeng', 'zhangliao', 'mazhong', 'dianwei', 'lvbu'
  ],
  maps: {
    julu: 0, yunmeng: 0,
    guandu: 15,        // 伍长
    xiangyang: 30,     // 什长
    hefei: 45,         // 百户
    dingjunshan: 60,   // 千户
    hanshui: 75,       // 校尉
    yiling: 90,        // 都尉
    jieting: 105,      // 指挥使
    wuzhangyuan: 120,  // 总兵
    xiaoyaojin: 135,   // 都统
    jiange: 150        // 将军（最后一张）
  }
};
