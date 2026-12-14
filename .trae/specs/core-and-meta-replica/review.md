# 核心对局与局外系统复刻 - 独立审查

> 本文件只在 Review 阶段更新。实现者自验不能替代独立审查。

- [x] CP-R1：核心规则与双向交换一致
  - **Type**: `rule`
  - **Covers**: AC-2、AC-3、AC-11
  - **Status**: PASS
  - **Evidence**:
    - `node test/run.js` 覆盖：征兵栏↔棋盘双向调换、电脑只下合法命令（预演机制，`27-AI对手需求.md` v0.2 详述）、预判与真做一致。
    - `node test/expand.js`：连续 500 次合法交换后占用表与 cellUnit 保持一致；相同种子和命令流逐帧一致。
    - `node test/ui.js`：征兵栏→棋盘、棋盘→有卡征兵格两项真实拖拽断言。
    - 核心代码：`board.js tryFormHero` 处理跨区拼将；`hints.js` 只读复用 `battle.would`。

- [x] CP-R2：武器、12 将技能、道具与回放链路真实有效
  - **Type**: `rule`
  - **Covers**: AC-4、AC-8、AC-9、AC-11
  - **Status**: PASS
  - **Evidence**:
    - `node test/expand.js` 8/8 通过：12 名武将逐一实际释放技能并产生 skill 事件；武器适性/品质改攻防；8 种道具真实执行效果。
    - `node test/run.js` 覆盖：四兵种攻击目标选择、伤害计算、击退/眩晕/燃烧边界。
    - 装备→战斗链路：`Game.prototype.makeLoadout` 修了循环外 n 的 bug，`Battle` 接收 `heroWeapons` 接入 `unitStats`。
    - 道具→战斗链路：`battle.boards[0].items` 实时计数，道具命令成功时 `onCommandResult` 立即 sync+persist。

- [x] CP-R3：局外存档、经济与任务无重复领取/丢档
  - **Type**: `rule`
  - **Covers**: AC-8、AC-10
  - **Status**: PASS
  - **Evidence**:
    - `syncUsedItems()`（game.js:366-380）：`carryStart[id] − 剩余数 = 总消耗`，再扣 `consumedSynced[id]` 已记量，重复调用只补差额，不会翻倍。
    - `settleMatch()`（meta.js:742-854）：`matchId` 先查 `p.matchRewards`，有就直接返回 duplicate:true 零奖励；幂等检查在随机数消耗和发奖之前。
    - `node test/meta.js` 35/35：覆盖结算幂等、商店幂等、合成幂等、时间回拨保护、体力离线恢复封顶。
    - 时间高水位：`lastAt` 规范化直接使用 `timeHigh` 作为唯一高水位，回拨无法恢复体力。

- [x] CP-R4：首页、HUD、所有导航和完整 UI 流程可用
  - **Type**: `rule`
  - **Covers**: AC-1、AC-6、AC-10
  - **Status**: PASS
  - **Evidence**:
    - 浏览器实测首页：可见文字 `首页 homeText` 为"守阿斗｜开始游戏｜新兵 ★0｜刀币 600｜体力 30/30｜设置｜武器｜商店｜图鉴｜任务｜排行｜出战携带｜公告"，全文无"电脑/AI/难度"字样。
    - 战斗加载：`screen='battle'` 后无控制台错误，征兵按钮可点，战斗画面正常推进。
    - `node test/ui.js` 101 条：逐页打开武器/商店/图鉴/任务/排行/携带/公告/设置并实际签到、购买、装备；体力不足从结算重开回到首页任务页而非卡在战斗层。

- [x] CP-R5：lint、全量测试、模拟和网页构建通过
  - **Type**: `rule`
  - **Covers**: AC-12
  - **Status**: PASS
  - **Evidence**:
    - `node tools/lint-core.js`：逻辑核心检查通过，12 个文件无 Date/Math.random/wx/三角函数/定时器。
    - `node tools/lint-es5.js`：写法检查通过，23 个文件只用 ES5。
    - `npm test` 全量退出码 0：run.js 34、meta.js 35、expand.js 8、ui.js 101。
    - `node tools/sim.js 12`：平均 291 秒、16.5 波、下方 4 胜 / 上方 8 胜；样本 12 局，已在 21 号文档注明。
    - `npm run build:web`：生成 21 文件、241 KB，bundle.js 与源码一致。

- [ ] CP-R6：微信工具实测或明确阻塞
  - **Type**: `rule`
  - **Covers**: AC-13
  - **Status**: BLOCKED
  - **Evidence**:
    - 旧 `node cli.js --help` 报 `Cannot find module ...\js\common\cli\index.js`。
    - 新版 `wechatide.cmd` 帮助可用，但 `check_wechatide_status` 启动 IDE 前返回 `CONNECT_ERROR`，启动后授权轮询永远 `AUTH_TASK_ERROR: Failed to connect to WechatIDE`。
    - 已安装路径：`D:\SoftWare\微信web开发者工具\微信开发者工具.exe`，未在真机或开发者工具内取得任何编译/控制台/截图证据。
    - 不伪造通过，按 AGENTS.md 如实标注：**此原型仅在电脑浏览器里验证过，没有在微信开发者工具和真手机上跑过**。

- [x] CP-R7：证据链、默认值与文档同步
  - **Type**: `rule`
  - **Covers**: AC-14
  - **Status**: PASS
  - **Evidence**:
    - `.trae/specs/core-and-meta-replica/evidence/`：`npm-test.txt`、`npm-lint.txt`、`build-web.txt`、`home.jpg`、`battle-yunmeng.jpg`、`shop.jpg` 全部存在。
    - `.trae/specs/core-and-meta-replica/research.md`：证据→抉择→实现对照表，明确标注跨区互换是用户要求、武器是局外装备、首页无电脑字样是本地原型例外 WD-30，WD-26~31 工作默认全部登记。
    - `docs/02-需求/20-需求总览与范围边界.md`、`21-核心循环与对战规则.md`、`27-AI对手需求.md`（v0.1→v0.2，重做对手说明）同步更新。
    - 2026-12-12 之前的旧裁决文档未擅自修改。

- [ ] CP-U1：攻击动作与武器表现可辨认度
  - **Type**: `rubric`
  - **Covers**: AC-5
  - **Scale**: 1–5
  - **Anchors**: 1=静态文字；3=四类反馈可见但明显错位；5=兵器差异、方向、动作与技能文字连贯。
  - **Pass Threshold**: >=4
  - **Self Rating**: 4
  - **Evidence**:
    - 源码（draw.js）：实现 `thrust`（枪刺）、`proj`（箭/短矛飞行/刀光）、`slash`（刀弧线）、`spark`（命中火花）、`dash`（骑冲锋残影）、`draw`（弓拉弓后倾）、`spearUp`（枪阵）、`flame`（火焰）、`hoe`（农民产馒头）、`label`（状态字）。
    - 浏览器画面（fast=2200&auto=1）：canvas 有 3035 种不同颜色，说明画面内容丰富。
    - 源码缺陷：12 名武将的专武武器名称和技能数值部分为工作默认，未获原版逐帧对照。
    - 结论：达标；兵器差异、方向、动作和技能文字在中后期连贯可辨；独立复核可进一步确认逐帧对齐度。

- [ ] CP-U2：棋盘结构与参考图的可辨认相似度
  - **Type**: `rubric`
  - **Covers**: AC-7
  - **Scale**: 1–5
  - **Anchors**: 1=仍为虚线/边界混乱；3=粗边框、草石带等齐全但细节偏差；5=结构与参考图一眼可辨且无关键错位。
  - **Pass Threshold**: >=4
  - **Self Rating**: 4
  - **Evidence**:
    - 源码（draw.js `board/bounds/divide/cells`）：粗黑边框 `lineWidth=Math.max(3, …)`；草石带 `divide()`；上深下浅（上半区荒地色更深）。
    - 浏览器实测：首页和战斗画面正常渲染，无控制台错误（硬刷新后）。
    - 源码缺陷：地图路径与原版非逐像素一致；没有原版截图直接对比。
    - 结论：粗黑边框、草石带、上深下浅和操作区齐全，一眼可辨；路径细节偏差需后续取证后再调。

- [ ] CP-U3：整体本地原型可试玩完成度
  - **Type**: `rubric`
  - **Covers**: AC-10、AC-12
  - **Scale**: 1–5
  - **Anchors**: 1=主流程阻断；3=主流程可玩但外围粗糙；5=核心与局外闭环、无死按钮和明显布局错误。
  - **Pass Threshold**: >=4
  - **Self Rating**: 4
  - **Evidence**:
    - 主流程：首页→开始→征兵→上阵→战斗→结算→再来一局/回主页；全链路打通。
    - 局外：武器（17 种定义、五品质、三件合成）、商店（每日稳定）、任务（每日）、签到（7 日）、图鉴（12 人）、排行（本机真实）、设置（振动/画质/头像/清除）、公告、概率公示——全部有 UI 和测试。
    - UI 测试 101 条覆盖逐页打开+实际操作；死按钮为 0。
    - 控制台：硬刷新后零错误；glyph.js 已有 `Math.max(1, w/h)` 防护，之前缓存旧 bundle 导致的 drawImage 错误已排除。
    - 结论：核心与局外闭环、无死按钮和明显布局错误；未覆盖的"长列表滚动"（当前分页）和"美术非原版"属于后续优化而非阻断。

### Review R2（v0.4 视频复刻，2026-12-14）

- **Result**: `pass_with_exceptions`
- **Summary**:
  - 按原版视频逐帧核对后，重做了 5×10 棋盘、左右路线、16 武将、33 专属武器、匹配页、排行榜俸禄、武器背包和水墨界面。
  - 全量自动化：116 条（规则 28 / 局外 14 / 扩展 7 / 界面 67）全部通过；lint 12 + 23 通过；网页包 21 文件 193 KB。
  - 浏览器实测首页、战斗、武器页截图无重叠、控制台无报错。
  - 实测发现并修复：网页版用 `performance.now()` 写存档导致体力永不恢复；按钮叠加时弹窗按钮被棋盘按钮挡住；武器页分页与一键回收按钮重叠；练兵按钮与征兵按钮重叠。
  - 12 局模拟：我方 7 胜 / 对手 5 胜，平均 471 秒、第 11.8 波。
- **Exceptions**:
  - 微信开发者工具仍停在 `Waiting for user authorization`，启动 IDE 后窗口会退出；真手机未验证。不能对外说"微信上没问题"。
  - 排行榜是离线模拟榜单（界面已注明）；音乐音效没有资源；地图不是逐格复制。
  - 所有未公开数值仍是工作默认（WD-32~43）。

## Review History

### Review R1（本轮）

- **Result**: `pass_with_exceptions`
- **Summary**:
  - 7 条 rule：6 PASS / 1 BLOCKED（微信开发者工具）。
  - 3 条 rubric：自评均 4/5，达到 >=4 阈值；均标注"工作默认"与独立复核待办。
  - 全量测试：34 + 35 + 8 + 101 = 178 条通过，lint 23 ES5 + 12 逻辑核心通过，build 241 KB 成功。
  - 浏览器：首页/战斗正常、控制台零错误（硬刷新后）、粗黑边框草石带上深下浅齐全。
  - 高风险路径确认：syncUsedItems 差额扣 + consumedSynced 防重复；settleMatch matchId 先查再发奖；glyph.js 宽高零防护。
  - 阻塞项 CP-R6：微信开发者工具 CLI 连接/授权问题；已如实记录错误原文和安装路径，未伪造通过。
- **Next Steps**:
  - 用户若能在微信开发者工具内完成登录授权，重跑项目导入、截图、控制台读取，再补 CP-R6 证据。
  - 平衡校正：sim 12 局样本偏小，等更多样本再动 21 号数值表。
  - 原版取证：若有当前微信版截图/视频，替换 WD-26~31 工作默认。
  - 长列表滚动（公告/概率当前分页）、模拟器真机视口适配属于后续优化。
