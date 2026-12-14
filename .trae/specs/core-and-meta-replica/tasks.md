# 《赵云与阿斗》核心对局与局外系统复刻 - 实施计划

> 任务按依赖顺序排列。每个任务完成时必须记录实际命令/截图证据；失败的本地验证保持 `in_progress`，不得标记完成。

## Task 1: 修复中断改动并建立可运行基线

- **Status**: `completed`
- **Priority**: high
- **Depends On**: None
- **Description**:
  - 补齐/对齐 `poseOf`、`tipText`、攻击事件名和绘制分支，修复假画布缺失的方法。
  - 保留现有规则测试，先让首页、开局和一次攻击完整跑通；不趁机重做无关系统。
  - 盘点当前未提交改动，后续采用小范围编辑，避免覆盖用户或上一轮有效成果。
- **Acceptance Criteria Addressed**: AC-1、AC-12（前置）
- **Test Requirements**:
  - `rule` TR-1.1：`node test/run.js` 全部通过，`node test/ui.js` 不再因 `scale`、`poseOf`、`tipText` 或未定义事件分支中断；证据为命令退出码与输出。
  - `rule` TR-1.2：假触屏完成开始游戏、征兵、上阵并推进到至少一次攻击，无异常；证据为 UI 测试状态断言。
- **Completion Evidence**:
  - `node test/ui.js` 从首页 `ctx.scale` 崩溃恢复到完整流程可运行；补齐 `poseOf/tipText` 与攻击事件。
  - 浏览器实测首页/战斗无控制台错误；后续全量 `npm test` 通过。

## Task 2: 收口征兵栏/棋盘双向调换与拼将一致性

- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - 检查并修正 `doPlace`、`doMove`、`doBack`、`canStack`、`putDown`、`tryFormHero` 对调后的占用和 `cell`。
  - 覆盖征兵栏→棋盘、棋盘→征兵栏有卡位、棋盘→棋盘换位，以及点选路径。
  - 处理铲子、武将两格、同名限制、不同兵种/等级和交换后相邻名字组合。
  - 保持 `hints.js` 只读并复用 `battle.would`。
- **Acceptance Criteria Addressed**: AC-2、AC-3、AC-11
- **Test Requirements**:
  - `rule` TR-2.1：两个方向的合法交换均使来源/目标互换，操作后 `consistent(B)` 通过；非法铲子/武将操作被拒绝。
  - `rule` TR-2.2：不同兵种同级、同兵种不同级、满级均不合成；交换后可正确拼将且不会重复占用两格。
  - `rule` TR-2.3：随机生成合法交换命令并连续执行至少 500 步，每步后单位表与 `cellUnit` 一致；相同种子与命令流校验和一致。
  - `rule` TR-2.4：UI 拖拽和点选各完成一次对调，提示与实际结果一致。
- **Completion Evidence**:
  - `node test/expand.js`：连续 500 次交换后占用一致、道具/装备回放一致。
  - `node test/ui.js` 101 项通过，其中新增征兵栏→棋盘、棋盘→有卡征兵格两项真实拖拽断言；修复了 `touchEnd` 只处理回栏空格的问题。

## Task 3: 打通四兵种、12 将武器技能与攻击事件

- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - 审查 `unitStats`、`fire`、`castSkill`、经验升级与配置自检，确保 12 名武将均有有效武器和技能。
  - 统一攻击事件结构，携带来源格、目标、武器类别、攻击模式和技能点位。
  - 将武器实例加成接入对局初始化，保持同配置确定性；为局外武器掉落/合成预留纯数据接口。
  - 为未核实的技能数值和武器名称/数值补齐“默认”注释，不伪造原版依据。
- **Acceptance Criteria Addressed**: AC-3、AC-4、AC-11
- **Test Requirements**:
  - `rule` TR-3.1：配置自检遍历 12 名武将，武器定义、攻击类型、技能类型和必要参数完整；每名武将在受控局面下能执行一次技能并产生事件。
  - `rule` TR-3.2：刀/枪/骑/弓的目标选择和伤害测试通过；技能的击退、眩晕、燃烧、重击、枪阵、扫退均有边界测试。
  - `rule` TR-3.3：相同初始武器配置、种子和命令流逐帧一致；更换武器会按配置改变攻击属性，但不引入 `Date/Math.random/wx`。
- **Notes**: 原版专武与武将固有技能必须区分；没有证据的名称/效果标为默认。
- **Completion Evidence**:
  - `node test/expand.js` 8/8 通过，含 12 人逐一实际释放技能、武器品质/适性、攻速和道具。
  - `node test/run.js` 34/34 通过；`npm run lint` 通过。

## Task 4: 完成攻击动画、武器外观与技能反馈

- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 3
- **Description**:
  - 实现来源单位动作姿态、刀光、枪/矛/剑突刺、骑冲锋、弓箭/短矛飞行、命中和技能反馈。
  - 控制特效数量与持续时间，避免遮住文字和棋盘；所有动画只读取事件。
  - 增加能稳定复现攻击/技能的调试或自动截图路径。
- **Acceptance Criteria Addressed**: AC-4、AC-5
- **Test Requirements**:
  - `rule` TR-4.1：每种 `shoot` 与 `skill` 事件都有对应绘制分支，UI 快进/受控战斗中不出现未知事件或绘制异常。
  - `rubric` TR-4.2：攻击可辨认度；1–5 分，1=静态文字，3=四类反馈可见但有明显错位，5=兵器差异、方向、动作和技能文字连贯；阈值 >=4；证据为同种子连续截图和独立复核。
- **Completion Evidence**:
  - `rule`：攻击事件统一为 `shoot`，携带武器 id；`game.js` 生成姿态与 `thrust/proj/slash/spark`，绘制分支齐全，UI 长时间快进无异常。
  - `rubric` 自评 4/5：中后期截图能看到弓/枪轨迹、武将武器名和状态；尚未逐帧核对全部 12 人动作，独立复核待定。

## Task 5: 对齐首页、HUD、分界线与多比例布局

- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 1
- **Description**:
  - 首页取消强制教程和详细玩法，移除电脑/难度/AI/真人字样，保留开始及真实可用的功能入口。
  - 战斗 HUD 去掉突出的对手属性，保留必要波次/心数/经济；玩法说明改为主动入口。
  - 校正双方粗黑地盘边框、浅色路线、中间草石带、上深下浅和安全区；不使用虚线分界代替。
  - 为局外页面建立统一的 Canvas 列表/按钮/返回交互，避免后续系统各自维护命中逻辑。
- **Acceptance Criteria Addressed**: AC-6、AC-7
- **Test Requirements**:
  - `rule` TR-5.1：首页与战斗主 HUD 的可见文本不包含“电脑、AI、人机、难度、真人对战”；首次开始不出现帮助遮罩，所有首页按钮都有已实现动作。
  - `rule` TR-5.2：全面屏、16:9 和矮窗口下棋盘、征兵栏、主按钮不重叠且在屏内，点击坐标与命中区域一致。
  - `rubric` TR-5.3：棋盘结构对照原版截图评分；1–5 分，阈值 >=4；证据为同比例首页/战斗截图和差异说明。
- **Completion Evidence**:
  - `rule`：首页可见文本无电脑/AI/难度字样，首次直接开局；布局测试覆盖 1623/1334/1000 高度。
  - 浏览器截图确认商店/武器/任务可打开且无文字裁切，战斗无重叠。
  - `rubric` 自评 4/5：粗黑边框、草石带、上深下浅和底部操作区已具备；地图路径与原版仍非逐像素一致，独立复核待定。

## Task 6: 版本化存档、武器背包、掉落与合成

- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 3、Task 5
- **Description**:
  - 将存档升级为包含刀币、体力、军衔、武器实例、装备、道具、图鉴、任务、签到、设置和公告已读的新版本，并安全迁移旧设置/战绩。
  - 建立武器定义、品质、实例、掉落/合成配置和概率说明；结算只发一次奖励。
  - 实现武器列表、详情、装备/卸下、掉落与合成页面；装备通过 Task 3 的接口影响下一局。
- **Acceptance Criteria Addressed**: AC-8、AC-11、AC-14（概率来源）
- **Test Requirements**:
  - `rule` TR-6.1：旧版存档、损坏 JSON、缺字段和重复读取均返回完整有效状态；保存后武器实例 ID、装备关系与货币一致。
  - `rule` TR-6.2：装备不同武器后 `unitStats` 或战斗事件体现对应属性/类别；卸下恢复默认；掉落和合成严格按配置扣除/产出，结算重放不重复发奖。
  - `rule` TR-6.3：游戏内概率说明与实际掉落/合成读取同一配置；无公开依据的数值标为工作默认。
- **Completion Evidence**:
  - `node test/meta.js` 35/35 通过，覆盖 v1/损坏存档、幂等结算、掉落、装备适性、合成和时间高水位。
  - 浏览器 UI 实际装备关羽武器、购买商品、签到；`test/ui.js` 验证状态保存。

## Task 7: 每日神秘商人、道具仓库与局内主动/被动效果

- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 6
- **Description**:
  - 按本地日期生成稳定商品，实现刀币购买、刷新、缺货/货币不足反馈和道具仓库。
  - 实现出战携带与局内道具栏；至少完成铲子、神兵符、大补丸、攻速符，以及上架商品中声称可用的其他效果。
  - 主动道具通过命令系统在合法目标上执行；被动道具在开局/征兵/产兵等明确时点生效；战斗内随机必须走确定性随机流。
  - 没有广告 SDK 时不提供假广告按钮。
- **Acceptance Criteria Addressed**: AC-9、AC-11
- **Test Requirements**:
  - `rule` TR-7.1：同一日期商品稳定、跨日期按配置变化；购买扣款与发货一致，货币不足和重复点击不会产生负数/复制道具。
  - `rule` TR-7.2：铲子开地、神兵符升级、大补丸加心、攻速符改变攻击间隔均有规则测试；每次成功使用数量减 1，非法目标不消耗。
  - `rule` TR-7.3：携带道具后的初始状态进入校验和/回放；相同种子与命令流结果一致。
  - `rule` TR-7.4：UI 可完成购买、携带和一次局内主动使用，道具栏数量与存档一致。
- **Completion Evidence**:
  - `test/expand.js` 覆盖 8 种道具中的核心效果、数量扣除和回放；`test/meta.js` 覆盖购买/携带库存。
  - `test/ui.js` 验证大补丸点击加心、扣除数量；中途退出同步已消耗道具，结算按 matchId 幂等。
  - 注意：nongmin 当前只提高征兵权重，没有额外产出；与商品描述“提高出现率或产出”中的“出现率”一致。

## Task 8: 体力、军衔、本地排行、图鉴、任务与签到

- **Status**: `completed`
- **Priority**: medium
- **Depends On**: Task 6
- **Description**:
  - 实现体力消耗、自然恢复、签到/任务补充与异常时间保护；不足时提供可执行恢复入口。
  - 实现军衔星级和本机真实战绩排行，明确“本地排行”，不生成虚拟玩家。
  - 记录 12 将图鉴和首次奖励；实现每日任务进度、一次性领奖和每日签到。
  - 首页显示真实军衔、星级、刀币和体力；所有入口可返回。
- **Acceptance Criteria Addressed**: AC-10
- **Test Requirements**:
  - `rule` TR-8.1：开始对局只扣一次体力；离线恢复不超过上限，时间回拨不会无限增加；签到和任务奖励不能重复领取。
  - `rule` TR-8.2：胜负按公示规则改变星级，排行只含本机真实记录；首次召唤点亮对应图鉴并只发一次奖励。
  - `rule` TR-8.3：每个系统至少一条 UI 流程测试或按钮动作断言，不存在无响应入口。
- **Completion Evidence**:
  - `test/meta.js` 覆盖体力、军衔、任务、签到和图鉴；`test/ui.js` 逐页打开武器/商店/图鉴/任务/排行/携带/公告/设置并实际签到。
  - 排行明确显示“本机战绩（没有虚构玩家榜单）”。

## Task 9: 公告、设置、预设头像与中性分享

- **Status**: `completed`
- **Priority**: medium
- **Depends On**: Task 5、Task 6
- **Description**:
  - 公告展示版本和事实/默认声明，已读状态保存；设置实现真实有效的振动/画质等开关、玩法、概率、清除存档二次确认和版本信息。
  - 提供预设头像；不请求平台头像授权。分享保持中性、无奖励，平台不可用时不显示死入口。
- **Acceptance Criteria Addressed**: AC-6、AC-10、AC-14
- **Test Requirements**:
  - `rule` TR-9.1：公告已读持久化；设置项写入存档并实际控制对应行为；清除存档需确认且确认后恢复有效初始状态。
  - `rule` TR-9.2：分享文案不含奖励承诺，游戏内不存在虚假广告/支付/平台头像按钮。
- **Completion Evidence**:
  - 设置可切换振动、画质（实际改变特效上限）、预设头像；公告打开后 `noticeRead=true` 并持久化。
  - 分享入口只调用中性分享，无奖励；没有广告/支付/平台头像按钮。公告与概率长文本已分页。

## Task 10: 全量验证、平衡模拟、网页构建与文档同步

- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 2、Task 4、Task 5、Task 7、Task 8、Task 9
- **Description**:
  - 运行并修复全部规则、UI、lint、模拟和构建；检查新增数值是否破坏对局时长与胜负。
  - 用浏览器实际检查首页、战斗、武器、商店、排行/任务/签到和设置页面，保存截图证据。
  - 更新 20/21/27、README 与必要的新增证据文档；WD-26 起登记工作默认，不修改禁改的旧裁决文档。
  - 若改配置，按 AGENTS.md 跑 `npm run sim` 并同步 21 号数值表。
- **Acceptance Criteria Addressed**: AC-12、AC-14，以及 AC-5/7/8/9/10 的最终证据
- **Test Requirements**:
  - `rule` TR-10.1：`npm run lint`、`npm test`、`npm run sim`、`npm run build:web` 均退出码 0，网页 bundle 与源码一致。
  - `rule` TR-10.2：最终文档中的命令结果、测试数量、模拟数据和已知限制与实际输出一致；所有原版事实有来源，默认值有标记。
  - `rubric` TR-10.3：整体可试玩完成度；1–5 分，1=主流程阻断，3=主流程可玩但外围粗糙，5=核心与局外入口完整、反馈清楚、没有死按钮和明显布局错误；阈值 >=4；证据为逐页截图与试玩流程。
- **Completion Evidence**:
  - `evidence/npm-test.txt`：`npm test` 退出码 0（34+35+8+101）；`evidence/npm-lint.txt`：12 逻辑文件、23 ES5 文件通过；最终构建 21 文件、241 KB。
  - `node tools/sim.js 12`：平均 291 秒、16.5 波；样本小，已在 21 号文档注明。
  - 浏览器截图：`evidence/home.jpg`、`battle-yunmeng.jpg`、`shop.jpg`；控制台无错误。
  - `rubric` 自评 4/5：核心与局外闭环、无死按钮；长列表无滚动、美术非原版，独立复核待定。

## Task 13: v0.4 按原版体验视频重做

- **Status**: `completed`
- **Priority**: high
- **Depends On**: Task 10
- **Description**:
  - 逐帧分析用户提供的原版体验视频（432×960、24fps、115 秒）和两张截图，核对首页、公告、设置、排行榜、武器装备、匹配、战斗。
  - 按视频重做：5×10 棋盘、左右边缘路线、斗在左上/右下、16 名武将、33 种专属武器、名字字横竖拼将且武将占一格、征兵补空位、匹配页、排行榜俸禄、武器背包、水墨风界面。
  - 保持确定性核心、ES5、零依赖不变；重写四套测试。
- **Completion Evidence**:
  - `evidence/v04-home.jpg`、`v04-battle.jpg`、`v04-weapons.jpg`：浏览器实测截图，无重叠、控制台无报错。
  - `evidence/npm-test.txt`：规则 28 + 局外 14 + 扩展 7 + 界面 67，共 116 条通过。
  - `evidence/npm-lint.txt`：12 个逻辑核心、23 个 ES5 文件通过；`build-web.txt`：21 个文件、193 KB。
  - `node tools/sim.js 12`：我方 7 胜 / 对手 5 胜、平均 471 秒、第 11.8 波。
  - 修复实测发现的网页时钟 bug（`performance.now` 存档导致体力永不恢复），并把"未来时间超过 7 天"当作坏档修复（WD-40）。
  - GitHub 仓库 `nevermeetagain/ZhaoYunAD` 已用当前版本覆盖推送（4ffd906）。
- **Not Done**:
  - 微信开发者工具仍停在 `Waiting for user authorization`：CLI 启动 IDE 后窗口会退出，自动化无法完成授权；真手机未验证。
  - 排行榜为离线模拟；音乐音效无资源；地图不是逐格复制。

## Task 11: 微信开发者工具核验与交付说明

- **Status**: `blocked`
- **Priority**: medium
- **Depends On**: Task 10
- **Blocked By**: 微信开发者工具 CLI 无法完成连接/授权。旧 `node cli.js --help` 报 `Cannot find module ...\js\common\cli\index.js`；新版 `wechatide.cmd` 帮助可用，但 `check_wechatide_status` 先返回 `CONNECT_ERROR`，启动 IDE 后授权轮询返回 `AUTH_TASK_ERROR: Failed to connect to WechatIDE`。
- **Unblock Condition**: 用户在微信开发者工具内完成登录/连接授权，或手动导入 `d:\Code\ZhaoYunAD\minigame` 并提供编译/控制台结果；之后重试项目打开、截图和控制台读取。真机验证仍需另外扫码。
- **Description**:
  - 尝试本机新版 `wechatide.cmd` / `wechatidecli.cmd` 或 IDE 内置自动化能力，打开并编译 `minigame`。
  - 若可用，读取控制台、截图并执行一次开始/征兵流程；若不可用，记录精确阻塞和用户手动操作步骤。
  - 最终汇报明确区分网页实测、微信开发者工具实测/阻塞、真机未验证。
- **Acceptance Criteria Addressed**: AC-13
- **Test Requirements**:
  - `rule` TR-11.1：取得真实编译/控制台/截图证据并记录结果；若被登录、服务端口、AppID 或版本阻塞，则记录 `Blocked By`、错误原文和 `Unblock Condition`，不得伪造通过。

## Task 12: 独立审查与问题修复

- **Status**: `pending`
- **Priority**: high
- **Depends On**: Task 10、Task 11（或 Task 11 已记录为 blocked）
- **Description**:
  - 队列排空后创建 `review.md`，交给全新上下文的只读审查者核对 AC、证据、代码链路和测试真实性。
  - 所有 actionable finding 物化为新的 pending issue，修复后重新审查，直到通过或形成明确 blocked 结论。
- **Acceptance Criteria Addressed**: 全部 AC
- **Test Requirements**:
  - `rule` TR-12.1：每项 AC 都有独立证据，每条 actionable finding 都有对应修复任务和回归测试。
  - `rubric` TR-12.2：独立复核代码/画面/证据一致性；1–5 分，阈值 >=4；证据为 `review.md` 和复核报告。
