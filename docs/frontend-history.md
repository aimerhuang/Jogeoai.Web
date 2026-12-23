# 前端历史开发与验收记录（2026-10-15—2026-11-11）

> 2026-11-12 从原 README 保留的历史证据，不再作为当前功能、启动方式或部署状态的权威说明。当前入口见 [README](../README.md)。下文的「已完成」「本机已部署」、测试数量、端口与已知限制均属于原记录时点；不同阶段可能互相覆盖，不代表本次重新验证。旧组件路径、任务路径与临时实例仅用于追溯，可能已迁移或退役。除修正 Markdown 链接的相对层级外，原正文保留如下。

# Jogeo AI 前端（重做版）

Jogeoai.Api 的新版 Vue 3 前端：TypeScript、Vite 8、Pinia、Vue Router、Tailwind CSS 4、shadcn-vue（reka-ui + lucide）、Axios、ECharts。2026-10-15 起替代相邻的 `Jogeoai.vue`（旧工程保留只读参考，不再维护）。

## 启动

### 2026-11-11 增量：团队默认配置改为页面内直接编辑（夹具走查）

Trellis `11-11-team-monitoring-inline-matrix`（规划在 Jogeoai.Api 仓库）。只改前端，接口不变。

- **页面** `/team/monitoring`：搜索框 → 团队默认配置矩阵（`Monitoring/components/TeamDefaultEditor.vue`）→ 跟随品牌列表 → 单独配置品牌列表。去掉了「团队默认配置」摘要卡、「编辑」按钮和团队弹窗（含标题栏、Tips、「变更后会影响 N 个品牌」框、「修改后需保存」提示条）。从未保存过时保留「尚未保存过团队默认配置，当前为系统默认」。
- **共享矩阵**：矩阵与「预计生效配置」抽成 `src/views/Team/components/MonitoringMatrixEditor.vue`（`v-model` 草稿、`readonly`、`notice`、`#estimate`）；`MonitoringMatrixDialog.vue` 只剩外壳，品牌弹窗外观与对外接口不变。
- **状态**（`useTeamMonitoring.ts`）：`teamDraft` 只在已保存配置的签名变化时重置，品牌保存 / 恢复跟随引起的刷新不覆盖未保存的团队草稿；保存栏「有未保存的修改」「撤销修改」「保存配置」。预估随草稿和跟随品牌数防抖触发（页面加载即预估一次），不再单独请求积分单价；`DefaultConfigCard.vue`、`cellsWeeklyRuns`、`estimateUnitPrice` 已删除。member / viewer 矩阵只读，没有一键关闭、批量设置、保存栏和预估。
- **验证**：`npx vitest run tests/team-monitoring-logic.test.ts tests/team-brands-logic.test.ts` 37 项通过，`npm run build` 通过。夹具 admin（3010）走查撤销、保存（读回 configVersion 2）、有草稿时品牌保存 / 恢复跟随后草稿保留、409 重置草稿、预估失败仍可保存、品牌管理页弹窗不变；viewer（3011）只读且不发预估请求。未在 3001 真实 API 上走查。

### 2026-11-11 增量：大模型监控配置页（团队默认配置与跟随，夹具走查 + 3001 真实 API 只读走查）

Trellis `11-11-team-monitoring-config-web`（父任务 `11-11-team-monitoring-config`，规划在 Jogeoai.Api 仓库）。后端迁移 048、接口与本机部署见 Jogeoai.Api README「团队默认监控配置」和 [团队默认监控配置说明](../../Jogeoai.Api/docx/team-monitoring-config.md)。

- **页面** `/team/monitoring`（`src/views/Team/Monitoring/`）：品牌搜索；「团队默认配置」卡（已启用数、每周采集量、按快速 / 深度分组的模型与频率、配置说明，`canEdit` 时显示「编辑」；后改为页面内矩阵，见上一节）；「跟随团队默认配置」品牌列表（「编辑频次」，未开启监控的品牌带标记）；「单独配置的品牌」列表（启用模型与频率摘要、「编辑频次」「恢复跟随」，恢复前确认）。member 没有团队「编辑」，viewer 没有任何写入口。
- **弹窗**：`MonitoringMatrixDialog.vue` 移到 `src/views/Team/components/`，品牌与团队共用同一组件（标题、头像、提示用词与两个插槽由调用方决定）；矩阵纯函数移到 `src/views/Team/monitoringMatrix.ts`（`Brands/logic.ts` 再导出），品牌弹窗状态抽成 `src/views/Team/useBrandTargetsDialog.ts`，积分区分为 `BrandEstimatePanel` / `TeamEstimatePanel`。团队弹窗显示「变更后会影响团队下 N 个品牌」与跟随品牌合计的下一轮 / 每周积分；没有跟随品牌或没有勾选时不请求预估，预估失败不阻止保存；409 时提示并按服务端最新配置重置草稿。跟随品牌的品牌弹窗提示「保存后改为单独配置」。
- **接口**：`teamApi.monitoringConfig / updateMonitoringConfig / estimateMonitoringConfig`、`collectionApi.followTeamDefault`；类型由 5260 新构建重新生成。
- **夹具** `tests/team-fixture.mjs`：内存实现四个接口与同步 / 单独配置语义；开关 `TEAM_FIXTURE_MONITORING_UNSAVED=1`（从未保存、无跟随品牌）、`TEAM_FIXTURE_MONITORING_CONFLICT=1`（首次团队保存 / 恢复跟随各 409 一次）、`TEAM_FIXTURE_MONITORING_ESTIMATE_FAIL=1`；角色取 `SUBSCRIPTION_FIXTURE_ROLE` 与 `TEAM_FIXTURE_ROLE` 中较低者。admin 走查用 `jogeoai-web-fixture-team`（3010/5279），viewer 用 `…-team-viewer`（3011/5282），member 把夹具进程加 `SUBSCRIPTION_FIXTURE_ROLE=member` 重启。
- **验证**：`npx vitest run tests/team-monitoring-logic.test.ts tests/team-navigation.test.ts tests/router.test.ts tests/team-brands-logic.test.ts`（72 项通过）、`npm run build` 通过；夹具走查 admin / member / viewer、409、无跟随品牌、搜索无结果、平板宽度通过。

### 2026-11-09 增量：品牌「大模型监控」弹窗（回答模式 × 采集频率，仅夹具走查）

Trellis `11-09-brand-model-modes`（规划在 Jogeoai.Api 仓库）。后端迁移 047、接口、部署顺序和本机状态见 Jogeoai.Api README「品牌监控模型配置：回答模式 × 采集频率」，能力表、频率、积分和回滚见 [品牌监控模型配置说明](../../Jogeoai.Api/docx/brand-monitoring-config.md)。

- **弹窗**：品牌管理「单独配置」改为打开 `src/views/Team/Brands/components/MonitoringMatrixDialog.vue`，旧 `TargetsDialog.vue` 已删除，入口仍是 `useBrandManagement.openTargets`，viewer 看不到入口。标题为「{品牌名}大模型监控」，左侧是品牌 Logo。
  - Tips 两条：只显示模型实际支持的模式；每条回答 10 积分（单价取自 estimate 响应）。
  - 「已启用 x / y」、「一键关闭」、「批量设置」（Popover 选频率，作用于已勾选单元格）、蓝色提示条。
  - 左侧矩阵：每个模型一行，只显示 `ModelMark`（悬停显示模型名），国内外模型在同一张表里，不显示来源名称、分组或 `country · locale · captureMode`，不列国内网页采集目标。两列「快速回答」「深度思考」，列头三态勾选框（只作用于支持该模式的行）；单元格是勾选框 + 频率 `Select`（2次/天、1次/天、每2天1次、1次/周），未勾选时下拉禁用；不支持的模式显示 `—`；Provider 不可用时整行置灰，已勾选的单元格提示「该模型当前不可用，不会采集」。
  - 右侧「预计生效配置」：本地即时计算 `n 条提问每周约采集 X × n 次`，按模式分组显示图标和频率；积分（下一轮在 00:05 还是 09:01、下一轮和每周积分、余额缺口）取自后端 estimate。余额不足只提示，不阻止保存。
  - 底部「取消」「保存配置」：没有改动时置灰；没有勾选任何单元格时不能保存。409 时提示「配置已被他人修改，请刷新」，重新读取目标和目录，并按最新配置重置草稿。
- **逻辑**（`src/views/Team/Brands/logic.ts`）：删除 provider 分组（`targetSelection` / `PROVIDER_LABELS` / `providerLabel` / `toTargetsWrite`）。新增 `buildMonitoringMatrix`（按目录 `monitoringEligible` / `supportedAnswerModes` / `defaultAnswerMode` 建行）、`toMonitoringTargetsWrite`（`scope: 'monitoring'`，只发勾选的单元格，带 `answerMode` / `frequency`）、`weeklyRuns`、`matrixSummary`、`matrixSignature`、列 / 单元格 / 批量操作、`estimateCredits`、`blockerMessage`、`FREQUENCY_OPTIONS`。
- **预估接口**：`src/api/collection.ts` 新增 `estimateTargets(siteId, body, signal)` → `POST /sites/{siteId}/targets/estimate`。草稿变化后防抖 400 ms 调用，用 AbortController 和签名丢弃迟到的响应；请求失败时只隐藏积分行。
- **平台范围选择器**：`src/views/Prompts/create/TargetScopePicker.vue` 改为平铺的「模型 × 模式」列表，只列品牌已启用的可监控单元格，没有来源分组；只有同一模型两种模式都启用时才显示「快速 / 深度」标签。新增 `scopeTargetsFrom`（`Prompts/create/logic.ts`，复用 `buildMonitoringMatrix`），新建弹窗与编辑弹窗（`components/PromptDialog.vue`）共用。
- **回答模式标签**：`/model-answer` 列表行（`AnswerListItem.vue`）和详情标题行（`AnswerHeader.vue`）显示 `answerModeTag`：fast「快速」、deep「深度」、null「历史」（047 之前的回答）。
- **类型**：`src/types/generated/api.ts` 用新构建的临时实例 5281（launch `jogeoai-api-openapi-5281`）重新生成（`node scripts/generate-api.mjs http://127.0.0.1:5281/openapi/v1.json`，190 个路径），新增 `AnswerMode` / `MonitoringFrequency` / `SiteTargetsScope` / `MonitoringSlotKind` 字符串联合类型和 `targets/estimate`，未手改。
- **夹具**：`tests/team-fixture.mjs` 的目录为 Cloro 6 个（只有快速）+ 豆包（快 / 深，默认深）+ DeepSeek / 千问 / Kimi（快 / 深）+ 智谱（只有快速）+ 元宝（只有深度）+ 国内网页采集（`monitoringEligible=false`）；Kimi 默认 `unavailable`。brand-a 预置 Gemini 1次/周、豆包深度 2次/天 + 豆包快速 1次/天、DeepSeek、已勾选的 Kimi 和两个网页采集目标。PUT 支持 `scope` / `answerMode` / `frequency` 及后端的 400 错误码，新增 estimate 路由（viewer 403）。新开关：`TEAM_FIXTURE_ALL_AVAILABLE=1`（所有模型可用）、`TEAM_FIXTURE_TARGETS_CONFLICT=1`（第一次 PUT 模拟他人先保存并返回 409）。`tests/answer-records-fixture.mjs` 的列表与详情加了 `answerMode`。夹具是 node 进程，改动后要重启。
- **验证**：`npx vitest run tests/team-brands-logic.test.ts tests/prompts-logic.test.ts tests/prompt-create-logic.test.ts tests/model-answer-logic.test.ts tests/brand-create-fixture.test.ts tests/reputation-logic.test.ts` 6 个文件 131 项通过；`npm run build` 通过。夹具浏览器走查（账号 `qa@example.test`）：
  - 管理员（`jogeoai-web-fixture-team`，3010 / 5279，1280×900）：弹窗结构与参考图一致；已启用 7 / 15，X = 50，每周 3500 积分，下一轮「凌晨 00:05」7 次 / 70 积分。深度列头从半选到全选后为 10 / 15、X = 71；批量设为「每2天1次」后 X = 35，下一轮切到「早上 09:01」70 次 / 700 积分，并提示「可用积分 420，下一轮还差 280」。保存后读回 configVersion 2，10 个单元格的模式、频率和锚点正确，两个网页采集目标保留。用 `TEAM_FIXTURE_TARGETS_CONFLICT=1` 重启 5279 后，保存提示冲突并重置草稿。
  - 只读成员（`jogeoai-web-fixture-team-viewer`，3011 / 5282）：没有「单独配置」按钮，estimate 返回 403。
  - 新增监测问题（`jogeoai-web-fixture-prompt-wizard`，3015 / 5285）：平台范围平铺 7 个单元格，只有豆包带「快速 / 深度」标签，没有来源分组，网页采集目标不显示。
  - 控制台只有预期内的 401 / 404 / 409。命令与证据见 `../Jogeoai.Api/.trellis/tasks/archive/2026-12/11-09-brand-model-modes/verification.md`。
- **未验证**：没有在 3001 真实 API 预览中打开弹窗，核对预估和保存后的计划是否一致（PRD AC-5）。本机 5260 已是含这些接口的新构建，但前端改动只在夹具中走查过。
- **已知限制**：本地 X 和预估都包含不可用模型上已勾选的单元格（与后端预估一致）；回答详情里原有的「采集来源」浮层仍显示 provider。

### 2026-11-08 增量：登录响应不再含令牌（仅类型变化，无页面改动）

后端安全修复 C2（Jogeoai.Api `.trellis/tasks/archive/2026-11/11-07-sec-login-hardening`）：`AuthSessionView.sessionToken` 在默认 Cookie 投递下被省略（生成类型为 `null | string`，前端只读 `.user`，不受影响）；登录/注册新增可选请求头 `X-Jogeoai-Session-Delivery`，登录新增 400/429/503 声明。同一账号连续失败 30 次后登录返回 429 `RATE_LIMITED`（带 `Retry-After`），登录页经 `errorMessage` 显示后端文案「登录尝试过于频繁，请稍后再试。」（据 `src/utils/request.ts` 源码，未在页面实测），不读取 `Retry-After`、不显示剩余等待时间。类型已从 5260 新构建重新生成，`npx vue-tsc -b` 与 `tests/session.test.ts` 通过。

### 2026-11-07 增量：后端授权基线（仅类型变化，无页面改动）

后端安全修复 C1（规划在 Jogeoai.Api 仓库 `.trellis/tasks/archive/2026-11/11-07-sec-authz-baseline`）下线了旧 `/sites/{siteId}/questions*`、`/question-groups*` 14 个路由和 `POST /sites/{siteId}/knowledge/links`；`src/types/generated/api.ts` 已从新构建的临时实例（5280）重新生成（189 路径，仅删除、无新增），`npx vue-tsc -b` 通过。前端业务代码原本未调用这些接口。同时后端所有 Controller 默认要求会话（无会话 401 `AUTHENTICATION_REQUIRED`），viewer 对竞品/标签写入、引导完成与草稿、品牌研究发起/取消、分析重算返回 403 `CONTENT_FORBIDDEN`；前端各页面对 viewer 的入口是否都已隐藏未逐页核对。

### 2026-11-04 增量：MCP 令牌接口类型（仅类型，无页面）

后端新增 `/api/v1/mcp-tokens`（MCP 只读令牌的签发、列表、吊销，见 [MCP 访问说明](../../Jogeoai.Api/docx/mcp-access.md)）。`src/types/generated/api.ts` 已用 `npm run api:generate` 从 5260 新构建重新生成，只新增这两个路径及其 schema，未手改，未删除已有类型。前端还没有令牌管理页，需要时另建任务。

### 2026-11-03 增量：新增监测问题弹窗与按提问平台范围（真实 5260 走查）

Trellis `11-03-prompt-create-wizard`（规划在 Jogeoai.Api 仓库）。后端迁移 042、新接口与部署顺序见 Jogeoai.Api README「新增监测问题弹窗与按提问平台范围」。

- **入口**：`/prompts` 的「创建提问」按钮和分组行「在 X 中创建提问」都打开新弹窗 `src/views/Prompts/create/CreatePromptsDialog.vue`；从分组行进入时切到「从核心词拓展」并预填该分组名（分组名超过 20 字时截短为核心词，结果仍归入原分组）。viewer 不能新建。旧 `components/PromptDialog.vue` 只保留编辑。
- **弹窗**（`create/`）：头部显示积分余额、额度「已用/上限」（套餐不限时显示「不限」）和「写法技巧」开关（`TipsPanel`）。步骤 1 有三张方式卡片（`MethodCards`），切换方式不丢失候选：
  - AI 推荐（`AiRecommendPane` + `useRecommendation`）：每次使用新 `refreshKey` 调用 `brand-research` 并轮询，按场景分方向（方向即分组）。不写引导草稿。2026-11-09 起请求带 `singleRound: true`（一轮生成与审核，通过几条展示几条），并以该品牌上次完成的任务作 `reuseJobId`（模块级缓存，重开弹窗仍有效；复用任务 404 时自动去掉复用重试），跳过画像提取。类型已从重启后的 5260 重新生成，`npx vue-tsc -b` 通过，`tests/prompt-create-logic.test.ts` + `tests/onboarding.test.ts` 52 项通过。
  - 核心词拓展（`KeywordExpandPane`）：核心词最多 20 字（NFKC + 空白折叠口径），每次 5 条行业词 + 5 条品牌词，按核心词累计。
  - 批量导入（`BatchImportPane`）：「每行一句提问」或「两行一组」，标出行号（本次内重复、与已有重复、缺行、超长、分组名超长），列出将新建 / 归入已有的分组。
  - 已选清单（`SelectedList`）按分组展示，可改文字、类型、分组（失焦或回车时提交）、移除；平台选择（`TargetScopePicker`）只列已启用且 `monitoringEligible` 的平台，至少选 1 个；底部 `EstimateBar` 调用 estimate（防抖 300ms），余额不足只提示差额和「前往套餐与积分」，不禁用创建；超出套餐额度时给出「升级套餐」，超出 200 条 / 1000 次检测时禁用。
  - 提交走 `promptsApi.createBatch`（`POST /prompts/batch` + `Idempotency-Key`），成功后提示「已创建 N 条监测问题」。弹窗默认语言取已有提问中最多的语言（`dominantLocale`），不是品牌默认语言。关闭前如已有候选、已选或已粘贴的文本，先确认是否放弃。
- **编辑弹窗**：新增「AI 平台范围」（全部平台 / 指定平台）。停用的平台会提示，保存时移除；只在范围变化时发送 `targetKeys` 或 `resetTargetScope`。平台列表未读取成功时不发送范围变更，也绝不隐式发送 `[]`（后端会把它当作恢复全部平台）。
- **列表**：每行的平台头像按该提问自己的平台范围显示（`promptEngines`，只计可监控的已启用目标）；custom 提问的平台全部停用时显示「平台已停用」（悬停说明「所选平台均已停用，本轮不采集」）。
- **接口与类型**：`src/api/prompts.ts` 新增 `createBatch`、`estimate`、`expandKeyword`（单独设置 100 秒超时，服务端最多两轮模型调用）；`src/types/generated/api.ts` 由临时 5281 API 重新生成。
- **夹具**：`tests/prompt-wizard-fixture.mjs`（冒烟服务器在团队夹具之前挂载，仅 `brand-a`）提供 batch / estimate / keyword / brand-research，口径与后端 `MonitoringMatrix` 一致。环境开关：`PROMPT_WIZARD_FIXTURE_LOW_BALANCE=1`（余额 30）、`PROMPT_WIZARD_FIXTURE_RATE_LIMITED=1`（拓展 429）、`PROMPT_WIZARD_FIXTURE_PARTIAL=1`（拓展只返回部分结果）、`PROMPT_WIZARD_FIXTURE_RESEARCH=needs_input|failed`（AI 推荐失败分支）。launch 配置 `jogeoai-web-fixture-prompt-wizard`（Vite 3015 / 夹具 5285，已打开低余额、部分结果和 needs_input）。默认场景用 `jogeoai-web-fixture`（3003/5272）。夹具是 node 进程，改动后要重启。
- **验证**：`npx vue-tsc -b` 0 错误；`npx vitest run tests/prompt-create-logic.test.ts tests/prompts-logic.test.ts tests/promptBadge.test.ts tests/navigation.test.ts` 35 项通过（评审门 C）。夹具走查覆盖三种方式、平台与预估、额度超出、创建、needs_input、部分结果和低余额提示。真实 5260 走查（3002 预览，owner 会话）：头部余额与额度、9 个平台（不含国内网页采集）、预估与计划一致；核心词真实拓展、「两行一组」导入并只选 ChatGPT + 豆包后创建成功；列表头像只显示这两个平台；编辑弹窗显示并能改回全部平台。走查中修复了两处问题：弹窗默认语言改用 `dominantLocale`，`expandKeyword` 超时改为 100 秒。修复后（2026-11-03）重新运行：`npx vue-tsc -b` 0 错误，上述 4 个测试文件 39 项通过（含 `dominantLocale` 与 `promptEngines` 单测）。命令与证据见 `../Jogeoai.Api/.trellis/tasks/archive/2026-12/11-03-prompt-create-wizard/verification.md`。
- **已知限制**：
  - 批量导入在本地解析和去重（依据打开弹窗时读取的已有提问），没有调用 `import-preview`；最终以服务端去重为准，重复项计入 `duplicateCount`。
  - 核心词拓展同步等待真实模型，约需 1 分钟（实测 54 秒）。
  - 低余额夹具模式下，头部余额取订阅夹具（420.0），预估余额为 30.0，这只是夹具数据不一致。
  - 既有的 `promptsApi.import` 以对象请求体调用 `/prompts/import`，与后端「行数组 + `Idempotency-Key` 请求头」不符；该函数目前没有调用方，未修改。
  - 命中已有分组时发送 `groupId`，若该分组在其他标签页被删除，整批返回 404；方式卡片没有方向键漫游；平台不可用时只显示「暂不可用」，不细分原因。
  - 评审门 C 修复后没有重新做夹具走查；编辑弹窗的平台范围已在真实 5260 上核对，分组输入失焦后归组未做浏览器走查。

### 2026-11-02 增量：口碑结果收口（3001 真实 API 走查）

Trellis `11-02-reputation-results-consolidation`（规划在 Jogeoai.Api 仓库）。后端 Worker 同日改为采集后自动判定，见 Jogeoai.Api README「品牌口碑后端」。

- **口碑只在两处展示**：「品牌口碑」页和「洞察分析」。大模型回答记录不再显示列表情感徽标和详情「口碑判定」面板（`SentimentPanel.vue` 已删除，`Reputation/logic.ts` 中只有它在用的 `sentimentBadge`、`confidenceText`、`rationaleText`、`evidenceQuote` 一并删除）。从口碑页下钻带来的 `sentiment` / `term` / `termPolarity` 筛选、快照令牌和「来自：品牌口碑 · …」标签保留。后端仍返回 `reputationSentiment`，前端不再使用。概览七格（情感状态、健康度中的口碑部分）不变。
- **洞察分析口碑卡**：`Insights/components/InsightsReputation.vue`，放在品牌趋势 / 竞品对比之后。复用口碑页的 `ReputationKpis` 与 `SentimentTrend`，两者新增 `readonly`（`SentimentLineChart` 新增 `interactive`），在洞察卡里不可下钻，统一走右上角「查看品牌口碑」。请求复用洞察分析当前窗口参数（`insightsReputationParams`：from / to / timeZone / engine / promptId（已展开分组）/ tag，`view=range`），环比取响应中的 `comparison`。503 `REPUTATION_SCHEMA_NOT_MIGRATED` 和旧后端 404 显示「口碑数据尚未启用」，其他失败只在卡内提示并重试。
- **文案**：口碑 pending 由「待判定」改为「判定中」；问题类型兜底（`brandedLabel`）由「待判定」改为「未分类」。`src`（不含 `types/generated`）中不再出现「待判定」。
- **验证**：`npx vitest run tests/reputation-logic.test.ts tests/model-answer-logic.test.ts tests/insights-logic.test.ts tests/prompts-logic.test.ts tests/content-studio.test.ts` 5 个文件 130 项通过；`npx vue-tsc -b` 通过。在 3001 对真实 5260 走查（优联，近 7 天）：洞察卡显示健康度 86、正面 71.8% / 中性 28.2% / 负面 0%（补录进行中，另有 258 条未判定），控制台无告警；回答记录列表与详情无口碑字样；口碑页点「正面占比」下钻带「来自：品牌口碑 · 正面回答」标签，共 21 条。`prettier --check` 对 `Prompts/logic.ts`、`Content/studio/logic.ts` 及两个对应测试报出既有长行，与本次改动无关，未处理。

### 2026-10-30 增量：品牌口碑页（源码就绪，仅夹具走查）

Trellis `10-30-reputation-frontend`（父任务 `10-29-reputation-prd`，后端契约 `../Jogeoai.Api/.trellis/spec/backend/reputation.md`）。

- **入口**：侧边栏「数据 → 品牌口碑」（洞察分析之后），路由 `/reputation`，需要品牌。代码在 `src/views/Reputation/`（`index.vue`、`useReputation.ts`、`logic.ts`、`components/`），接口 `src/api/reputation.ts`（`GET /sites/{siteId}/analytics/reputation`）。
- **筛选**：范围数据 / 当日数据；近 7 天（默认）/ 近 14 天 / 近 30 天 / 自定义，按品牌时区**当地整天**取窗口（近 7 天恰好 7 个日期，与回答记录页自定义范围换算相同）；监测问题多选（显示总数、可搜索）；平台单选标签（图标 + 名称），平台身份 = `provider|engine|captureMode`，三者同时下发。平台芯片 = 已启用目标（目标登记的 `consumer_web` 按分析口径换算为 `scraped`）∪ 响应中出现的平台。筛选写入 URL（`view`、`day`、`range` 或 `from`/`to`、`prompt`、`platform`）；切换品牌丢弃问题 ID、取消在途请求并清空数据。
- **区块**：KPI 4 卡（健康度环形 + 等级 + 环比、正 / 中 / 负占比 + 条数，口径说明悬浮）；情感趋势三张小图（标题值为**范围整体值**，横轴为后端完整日期、无样本断线，纵轴固定 0–100 不裁切，可放大并叠加中性 / 平台分线；当日数据改为各平台分布条）；「AI 平台口碑对比」卡片与无数据平台折叠说明；监测问题情感排名（默认风险优先，样本不足置后，可按负面数 / 总条数）；监测问题 × 引擎口碑热力（CSS grid，问题列固定、横向滚动，样本数角标，样本不足斜纹、待判定虚线、无数据「—」，文字图例）；情感因子答案列表（2026-11-02 起替换高频印象词：正向 / 中性 / 负向三栏，各为后端 `termGroups` 中该主要极性的前 10 个词；首位实心、接近栏内最大回答数的加粗，悬停显示正 / 中 / 负分布；大屏三栏，窄屏堆叠；空栏显示「暂无」）。
- **口径**：健康度、等级、`lowSample`、`partialCoverage`、`displayPercents`、环比差值全部取自 API；前端只做四舍五入（远离零）显示，不重算分母，全页只有 0–100 一种刻度。
- **平台名称**：`resolveModelName(engine, displayName)`；同一引擎出现多个平台时追加「· API」/「· 网页」，仍重名再附 provider；键始终是 `platformKey`。
- **下钻**：所有卡片、趋势点、平台卡、问题行、热力图单元格和情感因子跳到 `/model-answer`，带 `from`/`to`、`engine`/`provider`/`captureMode`、`promptId`、`sentiment`、`term`、`termPolarity`（仅情感因子）与 `origin`；回答记录页顶部显示可清除的「来自：品牌口碑 · …」标签。只有在范围、平台、问题都与口碑页相同且令牌未过期时才带 `snapshotToken`（后端只允许同一快照下收窄 `sentiment` / `term` / `termPolarity`）；按平台 / 问题 / 日期收窄的下钻会建立新快照，计数在期间无新数据时一致。带令牌的首页请求遇到 409 或筛选不匹配 400 时丢弃令牌、按相同筛选重查并提示。（回答列表情感徽标与详情「口碑判定」面板已于 2026-11-02 移除，见上文。）
- **状态**：加载骨架、失败重试、无有效回答空态、暂无样本 / 样本不足 / 部分覆盖 / 未判定分别展示；`503 REPUTATION_SCHEMA_NOT_MIGRATED` 与旧版后端（路由 404）显示「口碑数据尚未启用」，不弹错误；`409 SNAPSHOT_EXPIRED` 自动重取一次。
- **夹具**：`tests/reputation-fixture.mjs`（由冒烟服务器挂载）按后端 ReputationRules / Projector 口径在 `answer-records-fixture.mjs` 的同一批回答上现算，下钻后的列表 `totalCount` 与 KPI / 印象词计数一致；回答记录夹具因此新增 213 条口碑回答、真实的 provider / captureMode、`sentiment` / `term` 筛选和 `reputationSentiment`。场景开关 `REPUTATION_FIXTURE_SCENARIO=normal|low|partial|empty|expired|not_migrated`（需手动以该环境变量重启冒烟进程）。launch 配置 `jogeoai-web-fixture-reputation`（Vite 3014 / 夹具 5284）。
- **验证**：`npx vitest run tests/reputation-logic.test.ts tests/router.test.ts tests/navigation.test.ts tests/model-answer-logic.test.ts tests/site-icon.test.ts` 104 项通过，`npm run build` 通过；夹具无头浏览器 1280 / 375 走查（无横向溢出、热力图问题列固定、趋势纵轴完整、各场景状态）以及负面 KPI、印象词、平台卡下钻。**未对真实 API 验证**：后端 038 未部署，5260 仍是旧构建；`src/types/generated/api.ts` 已由任务方从新契约生成，本任务未手改。
- **情感因子验证（2026-11-02，Trellis `11-02-reputation-sentiment-factors`）**：`src/types/generated/api.ts` 由临时 5280 API 的新契约生成，未手改；夹具 `termGroups` 与后端分组规则一致。执行了 `npx vitest run tests/reputation-logic.test.ts`（28 项通过）和 `npm run build`（通过）。在夹具 3014 / 5284 上的走查结果：
  - 1280 宽三栏、375 宽堆叠，均无横向溢出；
  - 点击负向因子「续航一般」跳到 `/model-answer`，带 `term` 与「来自：品牌口碑 · 情感因子「续航一般」」标签，列表 3 条，等于该因子的回答数。
  - 空栏「暂无」只有模板，夹具里没有空栏数据，未走查。
  - 未对真实 API 验证。
  - 已知限制（已由下一条的词极性下钻解决）：`term` 下钻不区分词在回答中的极性，点击负向因子时，列表可能包含该词以正面出现的回答。
- **情感因子按词极性下钻（2026-11-02，Trellis `11-02-reputation-term-polarity-drill`）**：点击某栏因子时额外带上该栏极性 `termPolarity=positive|neutral|negative`，列表只返回该词以此极性出现的回答（与回答整体判定 `sentiment` 无关），条数等于因子的 `positiveAnswers` / `neutralAnswers` / `negativeAnswers`。
  - 来源标签为「来自：品牌口碑 · 情感因子（负面）「续航一般」」，悬停说明为「印象词：续航一般（以负面出现）」；因子悬停提示末尾给出「点击查看以负面出现的 N 条回答」。
  - 回答记录页把 `termPolarity` 透传给列表和详情；没有有效 `term` 或取值不支持时丢弃（后端对单独的 `termPolarity` 返回 400 `INVALID_FILTER`）。清除「来自」标签时一起清掉。
  - 夹具：`matchesReputationFilter` 按词极性筛选，`answer-records-fixture.mjs` 校验取值与「须带 term」。夹具数据新增两类跨极性词：约 1/4 的整体正面回答带负面词「价格偏高」，约 1/3 的中性回答带中性的「续航一般」。夹具数据变了，3014 / 5284 上更早启动的冒烟进程不会热更新，需重启后再走查。
  - 验证：`src/types/generated/api.ts` 由临时 5280 API 的新契约生成，只新增了列表 / 详情的 `termPolarity` 参数和接口说明，未手改。`npx vitest run tests/reputation-logic.test.ts tests/model-answer-logic.test.ts` 66 项通过，其中新增的夹具测试逐个比对：每个因子的该极性回答数 = 同一快照下 `records?term=X&termPolarity=P` 的 `totalCount`。`npm run build` 通过。
  - 夹具浏览器走查用的是临时端口 3015 / 5285，走查后已停止：点击负向「续航一般」后列表 3 条，等于该因子的负面回答数（该词共出现在 6 条回答中，中性 3 条），只按 `term` 筛选是 6 条，单独传 `termPolarity` 返回 400。未对真实 API 验证。
- **已知限制**：健康度趋势点下钻只按日期收窄（回答列表 `sentiment` 是单值，无法表达「全部已判定」），列表会含未判定回答；依据片段在「口碑判定」卡中引用显示，未在正文内联高亮；口碑请求失败前平台芯片只来自采集目标，豆包等同引擎多平台的后缀在响应到达后才出现；后端 `site_targets` 中国内目标为 `consumer_web`，不会以候选身份进入 `platformsWithoutData`（只在有回答时出现）。

### 2026-10-25 增量：专业版 20/20 与无官网品牌（本机已部署）

- `/subscription` 始终显示后端目录上限，当前套餐另列已用。专业版经后端 031 迁移为 **20 个品牌 / 20 位成员**；不在前端硬编码额度，成员邀请仍为占位。
- 品牌管理「添加品牌」现进入独立 `/team/brands/new`，不再恢复原团队的 `/onboarding`。与首次引导共用介绍文字/资料网址 → Luna 识别 → 人工核对表单；名称和介绍必填，官网可空，失败保留输入可手填。
- 新识别接口 `POST /brands/recognize` 仅本请求超时 150 秒，支持取消与迟到响应隔离。2026-10-25 起分别发送名称、别名、简介和官网，后端按名称+官网经 Luna 联网搜索；识别区显示「参考来源」链接供核对。创建携带稳定请求 UUID；提交已成功但列表/订阅刷新失败时不会重复创建。无官网展示「未填写官网」，之后可补填或清空。
- 引导第 3/4 步快速推荐（2026-11-11）：第 3 步改为「新增监测问题」弹窗的写法技巧 + AI 推荐 / 核心词拓展 / 批量导入三种方式（复用 `views/Prompts/create` 的 `TipsPanel`、`MethodCards`、`KeywordExpandPane`、`BatchImportPane`，后两者加 `simple` 模式不建分组），去掉「品牌业务信息」栏；AI 推荐与第 4 步竞品推荐由 `src/composables/useOnboardingSuggestions.ts` 调用同步接口 `prompt-suggestions/quick`、`competitor-suggestions`（前端超时 32 秒），引导不再创建研究任务，`useOnboardingResearch`、`ResearchStatus`、`BusinessProfile` 已删除。夹具场景 `ONBOARDING_FIXTURE_STEP=prompts`（launch `jogeoai-web-fixture-onboarding` 3018/5288）恢复到 brand-a 的第 3 步，任意品牌的快速推荐/竞品推荐模拟 1.2 秒返回。详见后端 [注册引导说明](../../Jogeoai.Api/docx/registration-onboarding.md)。
- 首次无官网引导使用品牌介绍，可手动添加提问并完成；已有品牌只改介绍采用差分 PATCH，不触发无谓主体修订，同品牌后续研究保留纠正后的业务信息。

真实 Controller/DTO 导出的 OpenAPI+Swagger 已重新生成类型（166 路径）；前端定向 114 项、构建和独立检查通过，375/1280 内存夹具通过创建、套餐用量、取消及首次引导完成检查。用户随后授权本机部署，**031/032 已备份后执行到本机 `jogeoai`，5260 API 与完整模式 Worker 已重启，专业版目录已核对为 20/20**。前端再次构建通过，原 `127.0.0.1:3000` 已重启，保持 Vite development 与 `/api` 代理至5260；首页/新路由/模块200、匿名认证代理401通过，浏览器刷新正常显示登录页。实际服务不是生产静态托管；当前没有登录会话，**真实 Luna、隔离 SQL 与真实用户创建仍未验**，不将夹具或健康检查写成业务链路成功。最新契约见 [品牌创建说明](../../Jogeoai.Api/docx/brand-creation.md)，实际命令和证据见 [验证记录](../../Jogeoai.Api/.trellis/tasks/10-25-pro-plan-brand-onboarding/verification.md) 与 [前端部署记录](../../Jogeoai.Api/.trellis/tasks/10-25-pro-plan-brand-onboarding/frontend-deployment.md)，不代表其他环境已部署。

### 本地运行

需要 Node.js 22.18+ 与 npm，后端按 `../Jogeoai.Api/README.md` 启动在 `http://localhost:5260`。

```bash
npm ci
npm run dev
```

默认地址 `http://127.0.0.1:3000`（strictPort），`/api` 同源代理到 `API_PROXY_TARGET || http://localhost:5260`。旧前端仍占用 3000 时使用 `npm run dev -- --port 3001`。会话依赖后端 HttpOnly Cookie，不在浏览器存储任何令牌。

| 变量                                     | 用途                              |
| ---------------------------------------- | --------------------------------- |
| `VITE_API_BASE_URL=/api/v1`              | 浏览器请求入口                    |
| `API_PROXY_TARGET=http://localhost:5260` | Vite 开发代理目标，不暴露到浏览器 |
| `VITE_APP_TITLE=Jogeo AI`                | 页面标题与 Logo 文案              |

`.env.smoke` 配合 `npm run dev -- --mode smoke --port 3002` 把代理指向 5271 的内存冒烟 API：`node tests/dashboard-smoke-server.mjs`（概览/洞察/提问页/域名来源夹具，`SMOKE_PORT` 可改端口，夹具账号 `qa@example.test` / `FixturePassword2026!`）或旧工程的 `node ../Jogeoai.vue/tests/smoke-server.mjs`（注册/引导夹具）。文章管理页的夹具在 `tests/content-fixture.mjs`（由同一冒烟服务器挂载，`CONTENT_FIXTURE_FAST/EMPTY/NO_DOCS/NO_SAMPLES/NO_PROVIDER/CREDITS` 控制场景，`CONTENT_FIXTURE_BILLING=none|held|captured|skipped|legacy` 控制「追踪计费」卡片的今日轮次状态，`CONTENT_FIXTURE_ROLE=viewer|member` 让文章写操作返回 403（缺省沿用会话角色 `SUBSCRIPTION_FIXTURE_ROLE`，因此 `jogeoai-web-fixture-knowledge-viewer` 3016/5286 即内容页 viewer 场景）；文章创作 `/content/studio` 场景见文件头 `CONTENT_FIXTURE_STUDIO_COMPETITORS=none|stale`、`_NO_KNOWLEDGE=1`、`_ALL_OK=1`、`_STALE_ONCE=1`、`_UNMIGRATED=1`）。团队管理页的夹具在 `tests/team-fixture.mjs`（同一冒烟服务器挂载，`TEAM_FIXTURE_ROLE=admin|member|viewer`、`TEAM_FIXTURE_EMPTY=1` 控制场景；launch 配置 `jogeoai-web-fixture-team` 3010/5279、`jogeoai-web-fixture-team-viewer` 3011/5282）。品牌信息页（品牌知识库）的夹具在 `tests/knowledge-fixture.mjs`（同一冒烟服务器挂载，内存实现 `knowledge/items` 与 `knowledge/extract-jobs`；默认 brand-a 6 条、识别约 3 秒完成并含 1 条重复候选；`KNOWLEDGE_FIXTURE_EMPTY=1`、`_FULL=1`（50 条）、`_RATE_LIMITED=1`、`_LINK_UNREADABLE=1`、`_NOT_CONFIGURED=1`、`_EXPIRY_SECONDS=n` 控制场景，角色用 `SUBSCRIPTION_FIXTURE_ROLE=owner|admin|member|viewer`；「产品/服务」条目会作为文章生成的产品选项；launch 配置 `jogeoai-web-fixture-knowledge` 3006/5275、`…-knowledge-viewer` 3016/5286、`…-knowledge-unreadable` 3017/5287）。仅用于布局冒烟，不是真实验收。\n\n已知限制：提问页「排名」列暂无按提问的后端数据（显示 —），「趋势」为提及率较上一等长周期的百分点变化；引用域名/文章表只能顺序翻页（游标分页）、暂未接入引用证据下钻（域名详情抽屉见下文）；趋势图与洞察页的竞品逐日序列来自 `brand-dashboard` 的 `subjectTrends`（需重启到含该字段的 API）；竞品没有曝光分数（显示 —）；洞察页「模型标签」筛选为占位，品牌无 logo 字段（首字母头像）；分组按提问当前所属分组统计（换组后历史随之移动）；引用来源页进入时重新统计，不沿用首页快照；KPI 环比由前端再请求一次上一周期；分组筛选按分组内提问 ID 展开，提问很多时 URL 可能过长。

## 常用命令

| 命令                                                                                                  | 作用                                                                                          |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `npm run build`                                                                                       | `vue-tsc -b` 类型检查 + 生产构建                                                              |
| `npm run api:generate`                                                                                | 从运行中的 API 重新生成 `src/types/generated/api.ts`                                          |
| `npm run test:foundation`                                                                             | 请求、会话、品牌、分页、路由守卫定向测试                                                      |
| `npm run test:onboarding`                                                                             | 引导快速推荐/草稿逻辑定向测试                                                                 |
| `npx vitest run tests/reputation-logic.test.ts tests/model-answer-logic.test.ts` | 品牌口碑筛选 / 窗口 / 平台名 / 显示与排序 / 下钻 query 与回答记录参数一致 |
| `npx vitest run tests/navigation.test.ts tests/promptBadge.test.ts`                                   | 导航分组、角色映射、角标随团队切换只请求一次                                                  |
| `npx vitest run tests/prompts-logic.test.ts tests/citation-sources.test.ts tests/citation-ranking.test.ts`                           | 提问页指标/排序/停用规则、域名来源快照分页与筛选                                              |
| `npx vitest run tests/subscription-logic.test.ts tests/plan-codes-logic.test.ts tests/router.test.ts` | 套餐卡片 / 周期进度 / 卡密规范化与错误文案 / 限额提示、兑换码表单与 CSV、套餐路由与管理员守卫 |
| `npx vitest run tests/prompt-create-logic.test.ts tests/prompts-logic.test.ts tests/promptBadge.test.ts` | 「新增监测问题」弹窗：导入解析与行号、去重键 / 分组名规范化、品牌词预判、排除问题截断、默认语言；提问页逻辑 |
| `npx vitest run tests/knowledge-items-logic.test.ts tests/knowledge-extract.test.ts tests/router.test.ts` | 品牌知识库：维度元数据、筛选 query、额度、表单校验、权限、错误文案；网址识别候选默认勾选 / 重复 / 保存门禁 / 轮询退避与任务恢复；旧路由重定向 |

## 页面状态

| 路由                        | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/login`、`/register`       | 已完成：邮箱密码登录、6 位验证码注册、冷却计时、后端错误文案                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 已登录布局壳                | 已完成：侧边栏（团队/品牌切换、分组导航、用户提问角标、用户卡片）、顶部栏、窄屏抽屉                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/onboarding`               | 已完成：五步引导（品牌/竞品/提问/团队/完成），夹具 API 走查通过；真实账号端到端见 Trellis 任务 `10-15-fe-onboarding`                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/overview`                 | 已完成：七格品牌数据 KPI（2026-11-02）、趋势（标题栏切换提及率 / 平均排名 / 曝光分）、竞品；分组数据总览（按提问分组，三项指标都有真实环比，变好/变差配色）；引用域名排行榜与引用文章排行榜 Top5（同一快照，域名带较上期的名次升降，页脚「共 N 条 · 查看全部」）                                                                                                                                                                                                                                                                                                                                                                     |
| `/overview/citations`       | 已完成：引用来源页，「引用域名」Tab（环图、类别、搜索、覆盖率、排名列、分页）与「引用文章」Tab（排名、标题外链、来源域名、引用次数、分页），两个 Tab 共用一个快照；时间预设/模型通过 query 继承 |
| `/prompts`                  | 已完成：分组/提问树形表、按提问提及率与环比（全部来源：Cloro、豆包 API、国内采集；同一提问的多来源、多版本行按分子分母合并）、启用开关、「新增监测问题」弹窗（AI 推荐 / 核心词拓展 / 批量导入 + AI 平台范围 + 预估积分，2026-11-03，见上文）、编辑（含平台范围）/移动/删除、按提问平台显示头像、分组新建与重命名、批量操作                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/reputation`               | 源码就绪（夹具走查，未对真实 API 验证）：品牌口碑页，筛选 / KPI / 情感趋势 / 平台对比 / 问题排名 / 热力图 / 印象词与回答记录下钻，见上文「2026-10-30 增量」 |
| `/model-answer`             | 已完成：模型页签 + 日期范围、回答列表（搜索/已提及/未提及/高级筛选、游标翻页「共 N 条 · 页码」）、详情（指标行：提及次数/曝光分数/排名、提问气泡、搜索词与引用折叠、安全 Markdown + 品牌高亮 + 展开全文、质量说明、分享链接恢复记录）；夹具走查通过，依赖后端 `MonitoringRecordPage.totalCount` 与 `brandMetrics`（2026-10-17）                                                                                                                                                                                           |
| `/content`                  | 已完成：筛选条（时间/排序/平台/用户）、状态与来源页签、汇总条、生成中/失败/排队超时行、右栏近 30 天引用域名排行（发文标记、查看全部；2026-11-09 起点击域名打开域名详情抽屉，文章标签卡片已移除，见「内容管理域名详情」）、「文章创作」两步页（2026-10-31 替换原 AI 生成向导，见下文）、导入已发布文章、详情（内联标题、徽标、版本只读切换、文章信息卡、Markdown 编辑/保存/冲突、导出、发布与追踪面板）；2026-10-20 增加「AI 引用发现」来源徽标与来源页签（`sourceKind=citation_discovered`）、行内发现说明与占位标题提示、右栏「追踪计费」卡片（单价 / 可计费链接 / 下一轮预计 / 可用积分 / 今日轮次四态，viewer 不请求，旧 API 显示「API 未更新」）、导入弹窗与发布面板的计费文案（追踪中的链接每条每日 10 积分、导入免费）、详情信息卡的发现来源；夹具走查 2026-10-19 与 2026-10-20，真实 5260 + Worker 生成与发现链路待验（Trellis `10-18-fe-content-articles`、`10-20-fe-content-link-monitoring`）；2026-11-04 按参考图精简列表页：「+ 文章」直接进入 `/content/studio`（移除新建弹窗），「导入链接」次级按钮打开导入已发布文章弹窗；筛选条移到左侧，只保留时间 / 引用排序 / 大模型平台 / 用户；页签只保留 全部 · 待发布 · 已追踪 · 生成失败 | 平台生成 · 用户创作 · 官网文章，不显示计数（发布中、已归档、AI 引用发现页签与语言筛选已移除，旧 URL 参数回退默认）；行内去掉语言、发现说明与引用文字，改为右侧近 30 天引用趋势 + 引用数 + 已发布链接数，待发布行显示「关联链接」（进入详情）；右栏移除「追踪计费」卡（`MonitoringBillingCard` / `useMonitoringBilling` 保留未挂载）。5260 真实接口预览走查通过；同日（Trellis `11-04-content-citation-table-web`，父任务 `11-04-content-citation-table`）左侧再改为来源引用表格：筛选行为「全部 / 已被引用 / 未被引用」分段（`citedCounts`）+ 引用平台（品牌已启用采集目标的引擎去重，模型名）/ 统计区间（近 7 / 30 / 90 天，默认 30）/ 域名归属（全部 / 自有 / 外部）+ 紧凑搜索，URL 键 `q, cited, engine, days, ownership, sort, tagId`（默认值不写入，旧 `stage/source/range/targetId/mine` 回退默认并在进入时改写 URL，换品牌丢弃 `engine`、`tagId`），请求固定 `status=active`；「仅看我的」、状态/来源页签、顶部筛选条、行内趋势与「关联链接」入口移除（`ArticleRow` / `ArticleTabs` / `ArticleFilterBar` 已删除）；表格列 来源 / 引用次数 / 引用平台 / 发布日期 / 最早被引 / 最近被引 / 操作，窄于 xl 隐藏发布日期与最早被引；引用次数、最早被引、最近被引表头切换倒序（再点回到默认创建时间，无高亮）；来源列为 `SiteIcon`（主链接主机名，无链接用文档图标）+ 标题（主链接通过 `safeHttpUrl` 时新标签页打开，`noopener noreferrer`）+ 自有域名 / 阶段（无链接行）/ AI 引用发现徽标 + 最多 3 个标签，不显示网址文字（占位标题显示「页面标题未读取」），列表不再进入详情页；无链接行引用列为「—」，有链接无引用为「0 次」，发布时间未填为「未设置」；右栏不变且不跟随表格筛选。夹具 `tests/content-fixture.mjs` 支持新参数与字段。真实接口走查待主会话执行；同日（Trellis `11-04-content-row-actions-web`）行「···」菜单（`RowActionsMenu.vue`，矩阵为 `logic.rowMenuActions` 纯函数）补齐：有链接行 打开文章（`safeHttpUrl` 后新标签页）/ 复制链接（失败时在提示中给出地址供手动复制）/ 管理发布链接 / 暂停或开启追踪（`setMonitor`，成功 toast，错误按 `actionErrorText`）/ 编辑标签 / 导出 Markdown / 编辑正文 / 归档；无链接行 关联发布链接（生成中、生成失败除外）/ 编辑标签 / 导出 / 编辑正文（这三项需有当前版本）/ 重新生成（失败行）/ 取消排队（排队超时行）/ 归档（生成中除外）；链接、追踪、标签、编辑正文、归档按 `canEditArticle`（member 只能改自己创建的文章），导出、重新生成、取消排队按写入角色，viewer 只有打开文章与复制链接。「管理/关联发布链接」弹框 `LinkManageDialog` 与「编辑标签」弹框 `TagEditDialog` 包装详情页 `useArticleDetail`（`withCitation: false`、不查监控计划），复用详情的链接表单 `PublicationLinkForm`、链接列表 `PublicationLinkList`（详情「发布记录」抽屉同用）、计费说明 `LINK_TRACKING_BILLING_NOTE` 与 `TagEditor`；网址只在链接弹框内显示。操作成功后 `useArticleList.refreshOne` 原位刷新该行（按当前筛选重取第一页合并并更新计数；已不符合筛选的行保留到下次重载，改用详情更新其非统计字段），新建的标签经 `useArticleTags.upsert` 同步右栏；归档确认后重取列表（行消失、计数更新）。轮询与单行刷新按发出顺序取号，较早发出、较晚返回的第一页不覆盖较新的行与计数；追踪切换在该行刷新完成前保持忙碌。两个弹框在写入进行中不能关闭；链接弹框的「已追踪」提示不含详情页的「引用结果见下方」；标签弹框保存遇 409 版本冲突时提示并载入最新版本。标签保存与详情页相同走整篇 PATCH，每次保存都会生成新版本（后端没有只改标签的接口）。有链接但未在追踪的行显示灰色「追踪已暂停 / 尚未开启追踪」徽标。**详情页 `/content/:articleId` 现在只能经菜单「编辑正文」进入（过渡入口，创作页编辑器可用后下线）**；导入弹框「已存在文章」改为不跳转的提示。夹具 `CONTENT_FIXTURE_ROLE=viewer|member`（缺省沿用 `SUBSCRIPTION_FIXTURE_ROLE`）让文章写操作按后端口径返回 403。定向测试 `tests/content-row-actions.test.ts`；真实 5260 写入走查（AC1）已在用户确认后执行并还原测试文章。**同日按用户反馈调整（以此为准）**：默认排序改为引用次数倒序（URL 不写入，旧 `sort=created_desc` 回退默认，再点「引用次数」不变，再点最早 / 最近被引回到引用次数）；去掉「发布日期」列（窄于 xl 只隐藏最早被引）；未读到页面标题的「AI 引用发现」行以网页地址作标题（`logic.articleDisplayTitle`：取通过 `safeHttpUrl` 的主链接，否则原标题文本；链接弹框与标签弹框同用），不再显示「页面标题未读取」 |
| `/knowledge`                | 已完成（夹具走查 + 本机 5260 真实验证 2026-11-03，043 已执行）：品牌知识库，6 个维度筛选（`?dimension=`）、添加 / 编辑 / 删除、「从品牌资料导入」、「从网址识别」（候选审阅、可能重复、额度、关闭或刷新后恢复）；viewer 只读、member 只能改删自己的条目；窄屏时卡片按钮移到下方。旧 `/knowledge/products/*` 与 `?tab=` 重定向到 `/knowledge`，旧文件资料 / 产品信息前端已删除。依赖后端 043 与 `knowledge/items`、`knowledge/extract-jobs`；网址识别成功路径受本机 fake-ip 限制未在真实环境验证，见后端 `docx/brand-knowledge.md` |
| `/insights`                 | 已完成：提问/日期区间/模型/标签筛选与分组标签、品牌×日期热力图（提及率/排名/曝光、平均值行）、多品牌趋势、竞品对比；夹具走查通过                                                                                                                                                                                                                                                                                                                                                                                          |
| `/team`（二级模块）         | 已完成（夹具走查 + 本机 5260 真实验证 2026-10-20，026 已执行）：进入后左栏切换为团队管理二级侧栏（返回项、概览 / 配置 / 成员三组八项、品牌与成员角标）；`/team/overview` 团队视图（近一周 / 两周 / 一月、大模型与品牌筛选、四个列预设、四项核心指标环比小标、行业排名列为「-」、固定首列横向滚动、分页）；`/team/metering` 计量中心（套餐状态与到期、可用积分 / 重置日 / 最新消耗 / 周期进度、团队启用引擎、四配额环、升级条、积分用量类型切片 + 当前周期 / 近 30 天 + 堆叠图 + 用量明细，viewer 显示角色受限）；`/team/settings` 团队设置（六张概览卡、禁用的邀请 / 日志 / 开关占位）；`/team/brands[/:siteId]` 品牌管理（品牌列表与搜索、添加品牌→引导页、品牌信息只读 / 编辑含备注与描述、竞品增改停用与限额、「大模型监控」弹窗（2026-11-09 起为模型 × 回答模式 × 频率矩阵，见上文增量）、品牌成员占位、本页目录、进入工作空间，监控区标明「跟随团队默认 / 单独配置」）；`/team/monitoring` 大模型监控配置（2026-11-11 起，团队默认配置 + 跟随 / 单独配置品牌列表，见上文增量）；`/team/api-keys`、`/team/members`、`/team/logs` 为「即将上线」占位；`/credits` 重定向到计量中心 |
| `/subscription`             | 已完成（夹具走查 + 本机 5260 联调 2026-10-20）：升级套餐页——当前套餐摘要（环形进度 + 已用 / 额度，免费体验版显示一次性 500）、四张付费套餐卡片（推荐高亮、当前版本灰态、引擎 logo 按 `engineCount` 点亮（与全站 `ModelMark` 共用本地打包 logo（SVG，豆包为官方 PNG），来源见 `src/assets/model-logos/README.md`）、四项上限 / 用量、每月额度、功能清单）、横向滚动箭头、「查看全部套餐」对比表（含免费体验版）、底部说明；侧边栏「工作空间 → 套餐与积分」与切换器套餐标签进入；依赖后端 024 与 `GET /plans`、`GET /subscription`                                                                                                      |
| `/subscription/redeem`      | 已完成（夹具走查 + 本机 5260 联调 2026-10-20）：卡密兑换页——当前订阅摘要、卡密输入（自动大写、去空白、可省略 `JG-`）、路由 `?plan=` 目标套餐提示、成功结果（新套餐 / 到期 / 本次发放额度 / 可用积分）、七种错误码文案、member / viewer 禁用；卡密不写浏览器存储与日志                                                                                                                                                                                                                                                     |
| `/admin/plan-codes`         | 已完成（夹具走查 + 本机 5260 联调 2026-10-20）：兑换码管理页（仅 `GET /auth/me` 的 `isSystemAdmin`，否则转 `/forbidden`）——生成批次表单（启用的付费套餐、月数 1–36、数量 1–500、可选有效期 / 备注）→ 明文卡密对话框（复制全部 / 下载 CSV，关闭后不可再查看）、按批次 / 状态（含派生 `expired`）/ 套餐筛选、游标「加载更多」、未使用卡密作废（确认后局部更新）                                                                                                                                                             |
| `/session-unavailable`、404 | 已完成                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

顶部栏的全局搜索、通知、帮助当前均为禁用占位（侧边栏的「Jogeo AI agent」占位已移除）；切换器中的套餐标签显示 `GET /subscription` 的当前套餐名，点击进入 `/subscription`。

`/content` 2026-10-25 源码更新：AI 生成向导按平台引擎合并采集通道（同平台优先消费端网页，稳定保留一个真实 TargetId），模型卡片不显示地区/语言小字；新增「产品选型指南」文章类型，仅在后端 `options.strategies` 包含 `product_selection` 时开放。该类型中文中篇显示 2000–3000 字，其余篇幅不变。网络中断或服务错误导致提交结果未知时，保存原 `previewId/requestHash/Idempotency-Key`；用户输入未变化的重试先重放原提交，费用/素材预览过期或重新检索不另开订单。仅服务端明确拒绝旧预览后刷新，或用户确实更改类型等输入时使用新预览订单。夹具包含两个 DeepSeek 通道，可用 `CONTENT_FIXTURE_LEGACY_STRATEGIES=1` 验证旧 API 门控。向导和详情定向测试 96 项及生产构建通过；接口类型已由本次后端离线 OpenAPI/Swagger 重新生成（与原文件无差异）。真实生文/计费链路仍需后端与 Worker 运行验收，不由前端夹具证明。

`/content/studio`「文章创作」（2026-10-31，Trellis `10-30-article-studio-frontend`，父任务 `10-30-article-studio-two-step`）：替换原 AI 生成弹窗向导，「+ 文章」与失败行「重新生成」均进入此页；顶部 Tab 仅「智能学习」。第 1 步「创作准备」：单选监测问题（品牌词/非品牌词标签、「更换」）、推导的本次优化目标、自动引用知识条数与「维护知识库」、「加入竞品」开关（不可用时按原因置灰）、自定义写作要求 ≤5000 字、右侧创作概览（100 积分/次、余额不足禁用、「返回当前稿件」）。第 2 步「写作与编辑」：六阶段写作流程（状态、耗时、跳过/失败原因）、引用源列表（已抓/命中、失败原因、引擎、被引次数），每 3 秒轮询、凭 URL `taskId` 恢复；右栏暂为当前版本只读预览，插入图片 / 智能微调 / 导出 docx 为「即将上线」占位（共用富文本编辑器属子任务 D）。接口为 `/article-studio/prepare|generations`（类型由 5260 OpenAPI 重新生成）；积分用量页新增「智能微调」类型。定向测试 6 个文件 148 项 + 积分用量 26 项、生产构建通过；夹具走查与真实接口走查见任务记录。

套餐限额提示：品牌创建（引导第 2 步）、引导完成写入竞品 / 提问、提问创建、提问启用 / 批量启用收到 `409 PLAN_LIMIT_EXCEEDED` 时统一提示「当前套餐「X」最多 N 个Y（已有 M）」（量词：个品牌、位成员、条监控提问、个竞品）并带「升级套餐」动作（`src/utils/planLimit.ts`、`src/composables/usePlanLimit.ts`）。「新增监测问题」弹窗的批量创建（`promptsApi.createBatch`，`/prompts/batch`）收到限额 409 时同样提示并显示弹窗内的升级入口；旧的 `promptsApi.import` 仍无调用方（请求体与后端不符，见上文已知限制）；竞品只能在引导流程中添加，控制台暂无单独的添加竞品入口。 引导未完成时路由守卫会拦截其他页面，所以引导内只显示内联提示、不弹升级 toast；引导第 4 步可选竞品数取套餐每品牌上限与 10 的较小值。夹具 `SUBSCRIPTION_FIXTURE_ONBOARDING=1` 让 `/onboarding` 返回「需要引导、无品牌」，`SUBSCRIPTION_FIXTURE_ROLE=member` 走查成员禁用兑换。

套餐夹具 `tests/subscription-fixture.mjs`（同一冒烟服务器挂载）覆盖 `/auth/me` 的 `isSystemAdmin`、`/plans`、`/subscription`、`/subscription/redeem` 与管理员卡密三接口；环境变量：`SUBSCRIPTION_FIXTURE_ADMIN=1`（管理员入口）、`SUBSCRIPTION_FIXTURE_PLAN=free_trial|starter|basic|standard|pro`（当前套餐）、`SUBSCRIPTION_FIXTURE_ROLE=owner|admin|member|viewer`（兑换权限）、`SUBSCRIPTION_FIXTURE_LIMIT=1`（品牌 / 提问 / 竞品创建返回限额 409，上限为 null 的项不拦截）。兑换结果由卡密体结尾决定：`…USED` / `…REVOKED` / `…EXPIRED` / `…LOWER` / `…LIMIT` / `…INVALID` 对应各错误码，其余成功并按开头 `STAR*` / `BASI*` / `STAN*` / `PRO*` 选择套餐（默认基础版）；管理员生成的卡密按批次兑换。启动示例：`SMOKE_PORT=5276 SUBSCRIPTION_FIXTURE_ADMIN=1 node tests/dashboard-smoke-server.mjs` 与 `API_PROXY_TARGET=http://127.0.0.1:5276 npx vite --port 3006 --strictPort`（`../Jogeoai.Api/.claude/launch.json` 尚无对应配置）。

`/content` 已知限制：没有团队成员接口，详情页创建人显示「我」或 ID 前 8 位（列表已不再提供用户筛选）；向导的提问列表沿用 `article-generation/options` 的上限 100 条，目标模型超过 5 个时「全部大模型」禁用（后端限制 1–5 个目标）；向导未开放资料文件夹、文档类型、产品标识筛选；导入时不可读链接必须填写标题或移除；重复链接的 409 不带所属文章 ID，只能提示「已登记在其他文章」；文章标签按名称返回，编辑前按名称映射 ID，已归档标签在下次保存时移除（保存前有提示）；发布链接正文不读取、不显示读取状态；列表筛选只从 URL 初始化并单向写回 URL，点击侧边栏「文章管理」回到无参数 `/content` 时不会重置已选筛选（与概览、回答记录页相同）；「批量操作」「分享」「视频生成」「图文生成」「导入本地文章」为禁用占位；若连接到改动前构建的 API（不返回 `stage` 等新字段），页面按 `fallbackStage` 估算并提示「API 未更新」；本机 5260 已于 2026-10-19 重启为新构建。

`/model-answer` 已知限制：后端为游标分页，只能上一页/下一页、不能跳页；页码不写入 URL（游标绑定 15 分钟快照，刷新后回到第 1 页，选中记录通过 `checkId` 恢复）；「AI 优化」「更多」为禁用占位，「升级解锁」与引用行的来源筛选/趋势图标无后端支撑、不显示；模型图标为统一的文字圆标，未接入官方 Logo；5260 上改动前启动的 API 进程不返回 `brandMetrics`/`totalCount`，前端按「不可用 / 只显示页码」容错。

`/team` 已知限制：行业排名及三个「xx行业排名」列后端无数据，恒显示「-」；团队视图行展开下钻、列设置、分享 / 导出，计量中心自定义日期与导出、品牌消耗排行，团队改名与品牌归档均为 P1 未实现；成员&邀请、团队日志、OpenAPI Key、品牌可见性 / 隐藏 Logo 开关、品牌成员权限无后端，为禁用占位；计量中心的操作类型只有 AI 文章生成与 AI 回答采集（本系统不对「新增内容追踪」「AI 回答处理」计费）；member 角色看不到监控消耗（监控流水无操作人，与流水页一致）；「监控提问数」为区间内有合格回答的去重提问数（可环比），配额卡仍用启用提问数；团队设置页头显示订阅起始时间（后端无团队创建时间）；连接到未含 `/team/summary` 的旧 API 时团队视图 / 设置显示「后端版本过旧」。

`/model-answer` 2026-10-20：后端新增豆包 API Provider（`doubao_api/doubao`，`captureMode=api`），页签与图标按引擎 `doubao` 自动出现；`resultQuality.answerAbsence` 新增 `empty_answer`、`safety_filtered` 的质量说明；`src/types/generated/api.ts` 已用 `npm run api:generate` 从本机 5260 重新生成（新增 `/api/v1/providers/doubao/*` 管理员接口类型）。启用豆包 Target 可在 团队 → 品牌管理 → 监控 → 单独配置 的目标弹窗中完成（「国内平台」含豆包采集器），或经 `PUT /api/v1/sites/{siteId}/targets`。

`/model-answer` 2026-10-21：国内采集器（`domestic_collector/doubao`）对优联科技真实采集 8 条，页面无需改动即显示「豆包」页签、搜索关键词与带标题引用（3001 真实 API 预览核对）；`doubao_api` 与 `domestic_collector` 共用「豆包」页签、不区分 Provider，采集详情弹层显示原始 Provider 代码。`src/types/generated/api.ts` 已因采集器结果接口新增 `citationTitles` / `searchQueries` 重新生成（仅内部 Collector 类型变化），`npm run build` 通过。同日豆包回答改为 Markdown 入库（优联 8 条已回填），详情按标题、加粗、列表、引用块显示；`ModelMark` 支持本地 PNG logo，豆包改用官方图标 `doubao.png`（圆形满铺）。

`/model-answer` 2026-10-22：回答 Markdown 里的 https 图片改为渲染成 `img`（`referrerpolicy="no-referrer"`、懒加载、限高 `max-h-40`，外层链接在新窗口打开原图），用于显示元宝回答下方的京东商品卡和相关视频卡；非 https 或不安全的地址仍只显示「图片：说明（打开图片链接）」。浏览器会直连图片所在站点（京东、腾讯云 COS），不像站点图标那样走后端代理。定向测试 `tests/answer-markdown.test.ts` 13/13，`npm run build` 通过；3001 预览已用优联元宝回答核对，4 张商品图均正常加载。

`/model-answer` 2026-10-23：后端新增 DeepSeek 官方 API Provider（`deepseek_api/deepseek`，`captureMode=api`），与网页采集 `domestic_collector/deepseek` 共用「DeepSeek」页签，页面无需改动。3001 真实 API 预览核对：优联科技 10 条 API 回答与 10 条网页回答同列，详情按标题和表格分层，显示「参考 N 篇资料」（API 的引用为检索来源）。`src/views/Team/Brands/logic.ts` 的 `PROVIDER_LABELS` 新增 `doubao_api: '豆包（官方 API）'`、`deepseek_api: 'DeepSeek（官方 API）'`；`src/types/generated/api.ts` 从临时 API 5280 重新生成（新增 `/api/v1/providers/deepseek/*`、`DeepSeekTest*`/`DeepSeekUsageSummary` 类型、可选的 `thinking` 选项及 Provider 说明文字）。`tests/team-brands-logic.test.ts`、`tests/model-answer-logic.test.ts` 51/51 与 `npm run build` 通过。

`/model-answer` 2026-11-08：后端 `doubao_api` 新增 `requestMode=messages`（Trellis `11-08-doubao-api-full-sources`），本机已切换，豆包 API 回答的引用改为全部检索来源（每题约 20–60 条，原为 1–5 条正文角标引用），与 DeepSeek API 口径一致；页面无需改动。`src/types/generated/api.ts` 已用 `npm run api:generate` 从 5260 新构建重新生成，只有 `AnswerProviderOptions` 与 `DoubaoUsageSummary` 的 8 处说明文字变化，未手改；本次未运行前端测试或页面走查。

`/model-answer` 2026-11-08（Trellis `11-08-packy-yuanbao-hunyuan`，规划在 Jogeoai.Api 仓库）：后端新增 PackyAPI 元宝 Provider（`packy_yuanbao/tencent_yuanbao`，混元 `hy4`，`captureMode=api`），与网页采集 `domestic_collector/tencent_yuanbao` 共用「元宝」页签；该渠道不返回检索来源，API 回答通常 0 条引用（来源可用性 `not_exposed`）。同日优联科技先后停用了 Kimi 与元宝 API 目标（已有回答保留）。`src/views/Team/Brands/logic.ts` 的 `PROVIDER_LABELS` 新增 `packy_yuanbao: '元宝（PackyAPI）'`；`src/types/generated/api.ts` 已用 `npm run api:generate` 从 5260 新构建重新生成，未手改。`npx vitest run tests/team-brands-logic.test.ts` 17 项通过，`npm run build` 通过；未做页面走查。

曝光效果分数 2026-10-22 起为 exposure-v2（后端 `Jogeoai.Api` README 有完整公式）：40 × 提及 + 30 ÷ 名次 + 20 × 按出现次数的声量 + 10 × 自有引用。已执行 `npm run api:generate`，`ExposureScore` 新增 `positionWeight` / `positionScore`。概览、洞察、团队视图的分数说明文案已改为 v2 口径；`/model-answer` 详情的曝光分数在有分数时悬浮显示分项（如「提及 40 + 名次 10（第 3 名）+ 声量 4（1/5 次）+ 自有引用 10 = 64」，见 `exposureBreakdown`）。夹具（`answer-records-fixture.mjs`、`dashboard-smoke-server.mjs`）与相关测试已同步为 v2；定向测试 `model-answer-logic`、`insights-logic`、`overview-logic`、`team-overview-logic`、`answer-markdown`、`site-icon` 共 131 个通过，`npm run build` 通过；3001 预览已按真实接口核对。

品牌管理 2026-10-22：保存品牌信息后，如果返回的 `subjectConfigVersion` 变大（即识别相关配置有变化，只改备注、描述不会），或者新增、修改、停用竞品，提示「识别配置已更新，约 1–2 分钟后自动重新分析历史回答」。后端 Worker 的 `AnalysisRebuildWorker` 会自动发起全站重新分析。判断逻辑为 `subjectConfigChanged`，与 `REANALYSIS_NOTICE` 同在 `src/views/Team/Brands/logic.ts`；定向测试 `team-brands-logic` 16 个通过。

`/prompts` 2026-10-21：后端 `analytics/prompts` 未传 `provider` 时改为覆盖 `cloro`、`doubao_api`、`domestic_collector` 全部来源（原先仅 Cloro，豆包回答不计入单提问提及率）。接口仍按「提问版本 × 来源」逐行返回，`usePromptsPage` 用 `mergePerformance` 按提问合并分子分母，避免后到的行覆盖前面的行。`src/types/generated/api.ts` 已从临时 API 5281 重新生成，仅接口说明文字变化。`tests/prompts-logic.test.ts` 与 `npm run build` 通过；3012 预览（代理到 5281）用优联科技真实数据核对，单提问与分组提及率与合并值一致。

概览顶部 KPI 2026-11-02（Trellis `11-02-overview-kpi-expansion`）改为七格「品牌数据概览」：品牌 AI 健康度、对话次数、提及率、首位提及率、前三提及率、排名分、情感状态，每格带口径提示与环比。健康度 = 0.8 × 曝光效果分 + 0.2 × 口碑健康度（前端合成，等级阈值同口碑 80 / 65 / 50 / 35）；口碑不可用时只用曝光分并标注「未含口碑」，两期口径不同则不显示健康度环比。首位 / 前三提及率来自后端新字段 `metrics.firstPositionRate` / `topThreeRate`，排名分 = `exposure.positionScore × 100`，情感状态来自 `analytics/reputation`（同一窗口与筛选，失败只影响健康度与情感两格）。KPI 卡片不再切换趋势指标，改由趋势卡标题栏的分段控件切换。已执行 `npm run api:generate`；`tests/overview-logic.test.ts` 34 项通过，`vue-tsc` 通过；3001 预览按真实 5260 核对七格数值、趋势切换与口碑失败降级。连接到旧构建 API 时首位 / 前三两格显示「—」。

引用来源站点图标 2026-10-21（Trellis `10-21-citation-site-icons`）：共享组件 `src/components/common/SiteIcon.vue`（与 `ModelMark` 同级）统一用于概览引用域名 / 引用文章排行榜、引用来源页两个 Tab、`/model-answer` 参考资料行（无域名时仍显示地球图标）和 `/content` 近 30 天引用域名排行（原分类色首字母块，分类名保留为悬停提示）。图片地址由 `citationFaviconUrl` 生成为本站 `GET /api/v1/site-icons/{domain}`（小写、URL 编码，只接受 `[a-z0-9.-]` 主机，前缀取 `request.ts` 导出的 `API_BASE_URL`），浏览器不再直连站点 `/favicon.ico`。图片加载完成前先显示首字母，404 或加载失败时一直显示首字母；配色按小写域名的 FNV-1a 哈希从固定 8 色调色板（亮/暗主题各一组）稳定选取，同一域名在各页面颜色一致。后端接口依赖迁移 028（`site_icons`）；连接到未含该接口的 API 时全部显示彩色首字母，不影响页面其他内容。冒烟服务器对 `/site-icons/*` 一律返回 404 `SITE_ICON_NOT_FOUND`，夹具预览只显示彩色首字母、不访问外网。定向测试 `tests/site-icon.test.ts`。OpenAPI 类型已于 2026-10-21 对本机 5260 执行 `npm run api:generate` 重新生成（新增 `/api/v1/site-icons/{domain}`，其余为纯新增；接口返回图片字节，前端不依赖生成类型）。

引用域名详情抽屉 2026-10-23（Trellis `10-23-overview-domain-detail-drawer`）：在首页「引用域名排行榜」或引用来源页「引用域名」Tab 中点击域名，会打开右侧抽屉 `src/views/Overview/components/DomainDetailSheet.vue`。外链改为域名旁的小图标。

内容管理域名详情 2026-11-09（Trellis `11-09-content-domain-detail-ownership`）：
- `/content` 右栏去掉「文章标签」卡片（`ArticleTagsCard.vue` 已删除）。标签编辑仍在行「···」菜单；但标签的改名 / 归档管理、点击标签筛选列表的入口随卡片一起移除（URL `tagId` 筛选与清除标签仍可用）。
- 右栏「文章引用域名排行」（卡片与「查看全部」）点击域名改为打开与概览相同的 `DomainDetailSheet`，绑定右栏快照（`summary` 依赖放宽为只需 `meta`）；内容页用本地状态，不写路由 query，隐藏「复制分享链接」（`shareable=false`）；409 时调用 `useDomainRankings.refreshSnapshot()`（重建卡片并恢复已打开的「查看全部」）。原「引用证据」抽屉 `DomainEvidenceSheet.vue` 已删除。
- 抽屉「文章排行」（概览与内容页共用 `DomainArticleList.vue`）：每行「自有 / 非自有」标记；`canWriteContent` 角色（owner/admin/member）有「标记 / 移除」按钮（`useOwnedUrlMark.ts`，调用 `POST|DELETE /content/owned-urls`，成功后 `useCitationUrls.reloadCurrentPage()` 同快照重拉当前页）；每行「数据详情」打开叠加抽屉 `UrlPromptSheet.vue`（`useUrlPrompts.ts`，`citation-domain-summary/url-prompts`），按提问分组列出问题与引用次数，未分组排最后，跟随抽屉选中的平台。
- 标记 / 移除成功后同快照重拉当前页（取消进行中的请求，连续标记不会留下旧状态），并通过 `owned-changed` 事件立即刷新内容列表；右栏排行快照在抽屉关闭时刷新（抽屉打开期间不换快照）。
- 标记只影响「自有」判定：「我的引用次数」只统计登记之后的引用，不回算历史。标记会在内容列表新增一篇「导入」文章；移除时导入文章若已无有效链接会被归档。
- 夹具：`tests/content-fixture.mjs` 支持 owned-urls（viewer 403）并为右栏快照提供 `domain-detail` / `urls` / `url-prompts`；`tests/dashboard-smoke-server.mjs` 的概览快照增加 `url-prompts`。定向测试 `tests/domain-ownership.test.ts`。类型已于 2026-11-09 对 5260 重新生成（纯新增）。
- 验证：`vue-tsc -b` 通过；定向 vitest 8 个文件 138 项通过；3001 真实 API 预览核对 `iesdouyin.com` 抽屉（1,290 次与右栏一致、590 篇、路由不变）与数据详情（2 个分组 10 + 20 = 行引用 30 次）；标记由用户在真实数据上操作后 `/urls` 返回 `isMine=true`；真实库「移除」→ 归档、再「标记」→ 恢复已于同日走查并还原；viewer 页面未走查。

内容详情推荐渠道 2026-10-28（Trellis `10-28-content-recommended-channels`）：详情页右栏「发布与追踪」下方的「推荐渠道」占位改为 `src/views/Content/detail/components/RecommendedChannels.vue`，调用后端 `GET /article-monitoring/recommended-channels`（全品牌近 30 天；后端按来源域名类型字典只返回**媒体平台**，品牌官网、电商B2B、其他和未归类网站都不出现，同一平台的多个域名合并），每行显示名次、`SiteIcon` 图标、平台名（字典无中文名时为域名）、「高引用平台」标签、引用次数（悬停「近 30 天全站引用 N 次」）和「前往发布」（字典发布入口，缺省为站点首页；新标签页、`noopener noreferrer`）；「模型筛选」用 `article-generation/options` 的目标按引擎去重；加载骨架、失败重试、无数据提示齐全，viewer 也可见；窄屏下引用次数换行、按钮缩小，避免与「前往发布」重叠。冒烟夹具 `tests/content-fixture.mjs` 的 `CHANNEL_RULES` 摘录真实字典中命中 DOMAIN_BASE 的规则，过滤与合并规则与后端一致。后端依赖迁移 034，连接未执行 034 的 API 时卡片显示加载失败与重试。OpenAPI 类型已对临时实例 5281 重新生成。

- **数据来源**：抽屉沿用榜单当前的 summary 快照，不重新统计，因此「全部」数等于榜单行。
- **头部**：站点图标、域名切换下拉（列出当前已加载的榜单行）、外链、复制分享链接、「查看回答记录」、时间周期。
- **平台芯片**：选中某个平台后，只有趋势和文章排行按平台过滤；平台分布始终显示全部平台。
- **引用趋势**：全部 / 我的两条折线，按日补零。
- **平台分布**：每个平台显示「我的 / 全部」和我的占比；页脚为「你的文章在 N 个平台共被引用 M 次」。
- **文章排行**：显示域内名次 `domainRank`，搜索和「仅看我的」不会重新编号。行上有「自有 / 非自有」标记（2026-11-09 前为「我的文章 / 外部文章」），提问数 ≥ 2 时显示「N个提问引用」。支持防抖搜索、「仅看我的」开关，每页 10 条。
- **「我的」口径**：引用 URL 命中内容管理中登记的发布链接（包括 AI 引用发现）；没有登记的自有页面不算。
- **URL**：打开或切换时写入 query `domain=<host>`，关闭时移除，所以当前地址就是分享链接。带 `domain` 进入页面时，summary 加载完成后自动打开抽屉；在引用来源页会落到「域名」Tab。
- **状态处理**：关闭动画期间保留已渲染的数据。409 时自动刷新榜单，同一快照只刷新一次，并限频 10 秒，同时显示手动「刷新」按钮。401/403/404 时提示并关闭抽屉。
- **回答记录页**：`/model-answer` 支持 `citedDomain` query，列表上方显示可移除的「引用域名：x」标签，并把参数透传给列表和详情请求。
- **依赖的后端接口**：`citation-domain-summary/domain-detail`、`/urls` 的 `engine`/`q`/`mine` 参数，以及 records 的 `citedDomain`。类型已于 2026-10-23 对 5260 重新生成。
- **夹具**：launch 配置 `jogeoai-web-fixture-domain-detail`（3013/5283）。`sohu.com` 有 4 个平台和若干我的文章。
- **验证**：
  - 定向测试 `tests/domain-detail.test.ts`、`tests/model-answer-logic.test.ts`、`tests/overview-view.test.ts` 等 7 个文件，113 项通过；`npm run build` 通过。
  - 夹具预览核对过芯片、搜索、仅看我的、分享链接打开和回答记录跳转。
  - 3001 真实 API 预览：iesdouyin.com 显示 389 次 / 233 篇；在引用来源页打开 szulink.com.cn，显示 103 次，与榜单行一致，我的引用 46 次，覆盖 5 个平台。
- **已知限制**：
  - 抽屉组件没有组件级挂载测试（项目没有 DOM 测试环境），关闭、重开、切换只靠静态断言加人工走查。
  - 无效的 `domain` query 不会打开抽屉，但会一直留在 URL 里。

## 目录

- `src/api/`、`src/utils/request.ts`、`src/stores/`、`src/router/guards.ts`、`src/composables/`：从旧工程逐字迁入的基础设施。
- `src/components/ui/`：shadcn-vue 生成的组件，只通过 `npx shadcn-vue@latest add` 增减。
- `src/components/layout/`：`AppShell`、`AppSidebar`、`AppTopbar`、`TenantBrandSwitcher`、`UserCard`、`SidebarNav`。
- `src/router/routes.ts`：路由表（测试直接引用，不创建 history）；`src/router/navigation.ts`：侧边栏分组。
