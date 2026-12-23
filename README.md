# Jogeo AI 前端

Jogeoai.Api 的 Vue 3 前端。技术栈：TypeScript、Vite 8、Pinia、Vue Router、Tailwind CSS 4、shadcn-vue（reka-ui + lucide）、Axios、ECharts。相邻的 Jogeoai.vue 仅作旧工程参考。

本文描述当前源码与开发入口，不等同于上线验收。开发约定见 [AGENTS.md](AGENTS.md)；后端启动与真实接口契约见 [Jogeoai.Api README](../Jogeoai.Api/README.md)及当前 Controller、Domain 模型与运行中的接口文档。

## 启动

需要 Node.js 22.18+ 与 npm。先按后端说明启动 API，再执行：

```bash
npm ci
npm run dev
```

默认地址为 http://127.0.0.1:3000，端口被占用时会报错。需要并行预览时使用 `npm run dev -- --port 3001`。Vite 将浏览器接口 `/api` 和采集端接口 `/internal/collector/app` 转发到同一个后端。浏览器使用 HttpOnly Cookie 认证。

设备管理页标题显示当前控制面地址。使用相对的 `VITE_API_BASE_URL=/api/v1` 时，激活命令默认取当前页面的源。在同一台电脑上用 3001 预览时，保留该地址即可通过开发代理激活。采集电脑部署在另一台机器时，把命令中的 API 地址改为那台机器可访问的服务地址。生产环境使用同源部署时，反向代理也需要转发 `/internal/collector/app`。

变量示例见 [.env.example](.env.example)，本地覆盖写入已忽略的 `.env.local`，不将密钥写入任何 `VITE_*` 变量。

| 变量                                     | 用途                              |
| ---------------------------------------- | --------------------------------- |
| `VITE_API_BASE_URL=/api/v1`              | 浏览器请求入口，保持同源          |
| `API_PROXY_TARGET=http://localhost:5260` | Vite 开发代理目标，不暴露到浏览器 |
| `VITE_APP_TITLE=Jogeo AI`                | 页面标题与 Logo 文案              |

连接远端 HTTPS 后端时只改代理目标，例如 `API_PROXY_TARGET=https://<后端域名>[:端口] npx vite --port 3021 --strictPort`。目标为 `https://` 时 `vite.config.ts` 自动开启 `changeOrigin`，否则 TLS 会用 `localhost` 校验证书导致 502；本机 http 后端仍保留原 Host。远端为非开发环境，会话 Cookie 带 `Secure`，请用 `http://localhost` 或 `127.0.0.1` 访问（Chrome 视为安全上下文）。

`npm run build` 生成 `dist/`，并预渲染首页为 `dist/home.html`（[prerender-home.mjs](scripts/prerender-home.mjs)，绝对地址取 `VITE_SITE_URL`）。生产 nginx 对 `/` 精确匹配返回 `home.html`，其余前端路由回退 `index.html`，规则见 [官网设计文档](docs/superpowers/specs/2026-12-02-home-effects-and-blog-design.md) 第 9 节；构建同时输出固定文件名的 `dist/blog.css`（[src/blog/blog.css](src/blog/blog.css)），供后端输出的 `/blog`、`/blog/{slug}` 页面引用（后端配置 `Blog:StylesheetUrl`；开发服务器同时响应 `/blog.css` 与 `/src/blog/blog.css`，后端用哪种配置都能加载样式）；nginx 需把 `/blog`、`/blog/*`、`/sitemap.xml`、`/robots.txt` 和 `/llms.txt` 转给后端，`/blog.css` 仍由静态目录提供。构建也输出固定文件名的 `dist/rankings.css`（[src/rankings/rankings.css](src/rankings/rankings.css)），供后端输出的 `/rankings` 公开榜单页引用（后端配置 `PublicRanking:StylesheetUrl`，页面同时引用 `/blog.css`）；nginx 需把 `/rankings` 及其子路径转给后端，`/rankings.css` 由静态目录提供。开发代理的具体路径见 `vite.config.ts`。`npm run preview` 仅用于预览构建产物。当前 `vite.config.ts` 没有单独声明 `preview.proxy`；实际托管必须核对同源 API 转发、Cookie 与前端路由回退，不能把构建成功当作部署完成。

## 验证与接口类型

只验证本次修改及其直接影响；纯文档或规则修改不运行代码测试，不默认运行全局测试或后端测试，不修改业务数据库。

| 命令                                       | 作用                                     |
| ------------------------------------------ | ---------------------------------------- |
| `npm run build`                            | 类型检查与生产构建                       |
| `npm run test:foundation`                  | 请求、会话、品牌、分页、路由守卫         |
| `npm run test:onboarding`                  | 引导逻辑及相关会话、品牌、路由           |
| `npx vitest run tests/<对应文件>.test.ts`  | 按改动选择定向测试                       |
| `npm run api:generate`                     | 从 API 重新生成类型，不手改生成文件      |
| `npx prettier --check README.md AGENTS.md` | 仅检查指定文档格式；其他修改文件按需加入 |

类型生成脚本 [generate-api.mjs](scripts/generate-api.mjs) 默认读取 `http://localhost:5260/openapi/v1.json` 与同源 `/swagger/v1/swagger.json`，合并字符串枚举与补充参数后生成 `src/types/generated/api.ts`。自定义来源：

```bash
node scripts/generate-api.mjs http://127.0.0.1:5260/openapi/v1.json
# 离线时必须同时传入两个真实文件
node scripts/generate-api.mjs /path/to/openapi.json /path/to/swagger.json
```

测试运行环境为 Node（`vitest.config.ts`），不是浏览器 DOM；纯函数和静态断言不能替代交互走查。

## 内存夹具预览

分别在两个终端运行：

```bash
node tests/dashboard-smoke-server.mjs
```

```bash
npm run dev -- --mode smoke --port 3002
```

[.env.smoke](.env.smoke) 将代理指向 5271。夹具登录账号为 `qa@example.test`，密码为 `FixturePassword2026!`（仅测试数据）。改端口时同时修改 `SMOKE_PORT` 与前端 `API_PROXY_TARGET`。夹具修改或场景变量变化后需重启对应夹具进程。

冒烟入口挂载团队、订阅、内容、知识库、口碑、回答记录与提问创建夹具；各场景开关以 `tests/*-fixture.mjs` 为准，不能将夹具导入 `src/`。常用场景：

- `FREE_CHECK_FIXTURE=1 SMOKE_PORT=5293` 开启公开首页与体检夹具，Vite 使用 `API_PROXY_TARGET=http://127.0.0.1:5293`、端口 3023。新建报告先生成后就绪；`FREE_CHECK_FIXTURE_STATE=daily-limit|ip-limit|disabled|unavailable|schema` 可预览首页禁用原因。注册验证码在此夹具内为 `123456`。
- 在该夹具的 `/check/{token}` 页面，可用 64 个 `1` 查看含未采集项的报告，用 64 个 `7` 查看 18 条回答全部采集成功的报告。
- `SUBSCRIPTION_FIXTURE_ROLE=owner|admin|member|viewer`：会话角色；团队夹具还会与 `TEAM_FIXTURE_ROLE` 取较低权限。
- `MODEL_CONFIG_FIXTURE=1 SUBSCRIPTION_FIXTURE_ADMIN=1` 开启后台模型配置及监控目录联动预览。另加 `MODEL_FIXTURE_EMPTY=1` 可从全部 12 个采集模型均不可用开始配置。另加 `MODEL_FIXTURE_DISABLED=ernie,...` 让指定模型初始为「全系统隐藏」，`MODEL_FIXTURE_VISIBILITY_UNMIGRATED=1` 模拟后端未执行 057（显示开关接口 503）。`MODEL_FIXTURE_CHANNELS_DISABLED=api,app,cloro_android` 可按渠道预置关闭状态，`MODEL_FIXTURE_CHANNELS_UNMIGRATED=1` 模拟未执行 060。文章写作模型列表默认带一条「DeepSeek（默认）」；`MODEL_FIXTURE_ARTICLE_EMPTY=1` 从空列表开始，`MODEL_FIXTURE_ARTICLE_UNMIGRATED=1` 模拟未执行 058（列表接口 503）。「补采今日」接口对有品牌的模型返回 8 个虚构品牌的混合结果（含新排队 + 重新下发、只重新下发、正在采集中、平台暂停提示、处理失败 `BACKFILL_FAILED` 与未知原因码；与全局补采共用 [admin-backfill-fixture.mjs](tests/admin-backfill-fixture.mjs)），换新的 `Idempotency-Key` 再查只剩当时还缺的，同一个键按重放返回，延迟 1.5 秒；`MODEL_FIXTURE_BACKFILL_FAIL=<错误码>` 模拟失败（如 `MODEL_DISABLED`、`HTTP_500`）。
- `ONBOARDING_FIXTURE_STEP=prompts`：恢复到引导第 3 步。
- `TEAM_FIXTURE_MONITORING_UNSAVED=1`、`TEAM_FIXTURE_MONITORING_CONFLICT=1`、`TEAM_FIXTURE_MONITORING_ESTIMATE_FAIL=1`：团队默认配置未保存、冲突、预估失败（夹具仍模拟后端团队默认接口；2026-12-01 起页面不再调用团队默认的保存与预估）。
- `TEAM_FIXTURE_CLORO_ANDROID=1` 让目录与品牌目标仍返回两个 Google 模型的安卓行（模拟后端遗留数据），用来验证前端忽略这些行、保存时不提交 `device`。
- `TEAM_FIXTURE_APP=1` 为监控配置加入 App 目录、品牌和分渠道预估。启动项 `jogeoai-web-fixture-monitoring-app` 使用 3020 / 5291。`TEAM_FIXTURE_ALL_UNAVAILABLE=1` 关闭全部 API，`TEAM_FIXTURE_NO_SELECTED=1` 清空初始选择；两个开关一起用可查看空态，加开 App 可验证只选 App 的保存。
- `REPUTATION_FIXTURE_SCENARIO=normal|low|partial|empty|expired|not_migrated`：口碑状态。
- 信源管理用内容夹具（[content-fixture.mjs](tests/content-fixture.mjs)）的 `/sources`、`/source-imports/*`、`/owned-domains`，字段与错误码按后端 OpenAPI；`CONTENT_FIXTURE_ROLE=viewer`（或 `SUBSCRIPTION_FIXTURE_ROLE=viewer`）预览只读角色。`CONTENT_FIXTURE_DOMAIN_CONFLICT_ONCE=1` 让第一次增删自有域名返回 409 `CONFIG_VERSION_CONFLICT`；`CONTENT_FIXTURE_NOTES_UNMIGRATED=1` 模拟后端未执行 089（备注为空、改备注 503）；`CONTENT_FIXTURE_SOURCES_TOO_LARGE=1` 让清单返回 422 `SOURCE_LIST_TOO_LARGE`。有意偏差：模板下载返回占位字节（不是真正的 xlsx）；`parse-excel` 不解析内容，只按文件名判定——非 .xlsx 返回 `INVALID_EXCEL`，文件名含 `empty` 返回 0 行、含 `many` 返回 400 `IMPORT_LIMIT`，其余返回 4 行固定示例；自有域名只在内容夹具内维护，不同步团队夹具的品牌附加域名。
- `DEVICES_FIXTURE=1 SUBSCRIPTION_FIXTURE_ADMIN=1` 开启设备管理页夹具（[devices-fixture.mjs](tests/devices-fixture.mjs)），启动项 `devices-api` / `devices-web` 使用 5294 / 3024（后端仓库的预览启动项为 `jogeoai-web-fixture-devices`）。提供终端与模拟器列表和「采集参数」：三台在线终端分别演示自报间隔跟随设置、固定 45 秒（「尚未生效」）和旧版采集端，另有一台离线终端；`DEVICES_FIXTURE_RUNTIME_CONFLICT=1` 让第一次保存返回 409，`DEVICES_FIXTURE_RUNTIME_UNMIGRATED=1` 模拟后端未执行 068（两个采集参数接口返回 503）。
- `BLOG_FIXTURE=1 SUBSCRIPTION_FIXTURE_ADMIN=1` 开启官网文章夹具（[blog-fixture.mjs](tests/blog-fixture.mjs)）：后台 `/admin/articles` 带两篇已发布、一篇草稿、一篇已下线文章，首页「最新文章」读取其中已发布的文章。另有两个分类（一个隐藏，均有文章引用，可增删改）；上传的图片存在进程内存并由 `/blog/images/…` 返回，视频上传返回 503。`/blog` 页面本身由后端输出，夹具不提供。`.claude/launch.json` 的 `blog-api` + `blog-web` 即这套组合。
- 密码自助服务夹具（[password-reset-fixture.mjs](tests/password-reset-fixture.mjs)）不需要开关，新启动的夹具进程都带；重启进程恢复初始密码与计数。
  - 设置新密码：打开 `/reset-password#token=<令牌>`：`fixture-expired` 链接失效，`fixture-weak` 后端拒绝密码，`fixture-limited` 返回 429，`fixture-down` 返回 503；其余令牌成功一次，把夹具登录密码改成新密码并吊销全部夹具会话，再用同一令牌即失效。
  - 忘记密码 `/forgot-password`：格式不对返回 400 `INVALID_EMAIL`，`limited@example.test` 返回 429（`Retry-After: 90`），`down@example.test`、`unmigrated@example.test` 返回 503，其他邮箱一律 202（不发信）。
  - 修改密码 `/account/security`：当前密码就是夹具登录密码；输错返回 `INVALID_CURRENT_PASSWORD`，连续 5 次后锁定 120 秒（429 + `Retry-After`）；新密码 `Conflict2026!` 返回 409，`Unmigrated2026!` 返回 503；成功后夹具登录密码随之改变，并吊销其他夹具会话。
- 后台用户管理夹具（[admin-users-fixture.mjs](tests/admin-users-fixture.mjs)）不需要单独开关，只要带 `SUBSCRIPTION_FIXTURE_ADMIN=1`（否则返回 403）。2026-12-11 借用 `jogeoai-web-fixture-audit-logs`（3025 / 5295）走查，专用启动项尚未加入。
  - 数据：共 59 个账号，分两页，包括待激活、已禁用、登录锁定和会话超过 100 个的账号。夹具账号 `user-qa` 的会话就是浏览器登录会话，踢掉「当前会话」会真的退出登录。
  - 并发和配置类错误由以下种子账号模拟：`race-last-admin@` 禁用或撤销时返回 `LAST_SYSTEM_ADMIN`；`race-disabled@` 第一次写操作前被「另一名管理员」禁用，授予或发重置邮件返回 `USER_NOT_ACTIVE`；`reset-superseded@` 第一次发重置邮件返回 `PASSWORD_RESET_SUPERSEDED`；`mail-fail@` 发重置邮件总是返回 `EMAIL_SEND_FAILED`。
  - 60 秒内对同一账号重发返回 `PASSWORD_RESET_RATE_LIMITED`。加 `ADMIN_USERS_FIXTURE_RESET_UNCONFIGURED=1` 后，所有重置邮件都返回 `PASSWORD_RESET_NOT_CONFIGURED`。
- 后台租户管理与品牌目录夹具（[admin-tenants-fixture.mjs](tests/admin-tenants-fixture.mjs)）同样不需要单独开关，只要带 `SUBSCRIPTION_FIXTURE_ADMIN=1`（否则返回 403）。2026-12-11 借用 `jogeoai-web-fixture-audit-logs`（3025 / 5295）走查，专用启动项（拟用 3029 / 5299）尚未加入。
  - 数据：63 个租户、64 个品牌，各分两页。账号取自用户管理夹具，所以抽屉里的成员能在用户管理页打开同一个人；成员关系以本夹具为准，写操作不回写用户管理夹具。
  - 每个错误码由固定的种子团队触发（系统租户、已冻结、已到期、成员已满、历史状态、缺迁移 024、已删除的团队等），对照表在夹具文件头的注释里。
  - 会话团队 `tenant-a`（优联）被冻结后，登录与 `/auth/me` 的成员关系返回 `tenantStatus=frozen`，租户侧写请求返回 403 `TENANT_FROZEN`（豁免范围与后端一致），恢复后放行。加 `ADMIN_TENANTS_FIXTURE_FROZEN=1` 后它启动即冻结。
  - 夹具的团队 ID `tenant-a` 和账号 ID `user-qa` 不是 GUID，夹具照常接受；真实后端的路径只匹配 GUID。
- 后台任务监控夹具（[admin-monitoring-fixture.mjs](tests/admin-monitoring-fixture.mjs)）同样只要带 `SUBSCRIPTION_FIXTURE_ADMIN=1`，覆盖三个渠道、成功率为空的分组、9 种执行结果、正常与异常的跳过原因、逾期计划和超过 50 个的异常租户。`POST /admin/monitoring/backfill-today`（全局补采）必须带 `Idempotency-Key`，第一次返回 8 个虚构品牌的混合结果，换新键只剩当时还缺的，同一个键按重放返回，延迟 1.5 秒。`MONITORING_FIXTURE_FAIL=pool,capacity,live,backfill`（逗号分隔）让 key 池、App 容量返回 503、`part=live` 轮询返回 500、全局补采返回 500。2026-12-12 借用 3025 / 5295 走查；全局补采可用 `smoke-api-models`（5271）+ `smoke-web-3041` 或 `system-settings-api`（5298）+ `system-settings-web`（3028）。
- 后台榜单管理夹具（[admin-rankings-fixture.mjs](tests/admin-rankings-fixture.mjs)）同样只要带 `SUBSCRIPTION_FIXTURE_ADMIN=1`：一张榜单、10 个品牌（含已移出、零提及、并列）、14 个问题，以及采集中（无轮次）、待发布、已发布、已下线、采集失败、已放弃各状态的期，写操作做真实的版本、冲突与状态校验。`RANKINGS_FIXTURE_FAIL=schema` 返回 503 未迁移，`RANKINGS_FIXTURE_CONTACT=missing` 让发布返回缺申诉邮箱，`RANKINGS_FIXTURE_CONFLICT=1` 让第一次写操作返回版本冲突。2026-12-12 借用 3025 / 5295 走查。
- 跨租户只读视角夹具（[admin-view-fixture.mjs](tests/admin-view-fixture.mjs)）同样只要带 `SUBSCRIPTION_FIXTURE_ADMIN=1`，挂在登录校验之后、冻结拦截之前：提供两个视图会话接口，按后端的判定顺序处理带 `X-Admin-View-Tenant-Id` 的请求，放行清单是从后端 `[AdminViewReadable]` 抄录的 58 个 GET（2026-12-16 加入回答长截图读图）；进入、退出各向审计夹具追加一条记录。`ADMIN_VIEW_FIXTURE_TTL_SECONDS` 设会话时长（默认 3600 秒），`ADMIN_VIEW_FIXTURE_UNMIGRATED=1` 模拟后端未执行 077（503）。启动项 `jogeoai-web-fixture-admin-view`（3028 / 5298）和 `jogeoai-web-fixture-admin-view-expiry`（3030 / 5300，会话 90 秒）。
  - 有意偏差（文件头有完整说明）：不论进入哪个租户，看到的都是 `tenant-a` 的夹具数据，横幅和切换器里的租户名来自视图会话响应；非 GUID 的租户 ID 照常接受；不模拟对 viewer 隐藏的字段；冒烟服务器自己的 `brand-*` 对任何租户都算属于该租户，所以从品牌目录进入时切换器落在 `brand-a`，而不是目录里那个品牌。
- 后台「系统设置」夹具（[system-settings-fixture.mjs](tests/system-settings-fixture.mjs)）：租户只读 `GET /monitoring/round-times` 对任何夹具会话可用，后台 `GET / PUT /admin/system-settings/monitoring-round-times` 要 `SUBSCRIPTION_FIXTURE_ADMIN=1`；校验顺序与后端一致，保存写一条 `monitoring_round_times.update` 审计。团队夹具按这里的当前时刻计算下一轮时隙。`SYSTEM_SETTINGS_FIXTURE_TIMES=10:30`（每日监控时刻）设非默认初始值，`_UNMIGRATED=1` 模拟 087 未执行，`_CONFLICT=1` / `_LOCKED=1` / `_INVALID=1` 分别让第一次保存得到「他人已修改」的 409、「与计划冲突」的 409 和后端 400。团队夹具 brand-a 的豆包深度为 3天1次（与其他档位混合，用于看「频率不一致」提示）。启动配置 `system-settings-api`（5298）+ `system-settings-web`（3028）。

夹具不连接业务库、不调用真实模型；登录成功、模拟写入或页面展示不能证明真实计费、模型调用、Worker 与数据库链路成功。

## 当前功能入口

- **国内模型监控配置增加网页端（网页采集重做 T5，2026-12-21；后端迁移 091，Trellis `12-21-web-channel-monitoring-frontend`；源码、定向测试与构建完成，本机真实后端走查一次，夹具全量走查未做，未发布）**：契约以后端 README「国内模型监控配置增加网页端采集」为准。
  - 监控配置页：国内卡片在「手机 App」行下增加「网页端」行（`web_collector`，「网页」标签、说明、「启用」开关、「基础 10 积分/次」，只有快速，没有深度思考）；新增文心卡片，只有网页端行；国外卡片不变。行身份 `web:<engine>`，卡片内顺序 官方接口 → 手机 App → 网页端；旧 `domestic_collector` 仍被 `monitoringEligible` 过滤。「已选 N 项」「全选可用」「全部关闭」、保存（网页端行显式提交 `enabled`，`answerMode` 只有 fast）、回显、409、viewer 只读都包含网页端行，只选网页端也能保存。逻辑在 `src/views/Team/monitoringMatrix.ts`、`monitoringCards.ts`，标签 `WEB_TAG`（`src/components/common/tag.ts`）。
  - 预计消耗：明细按渠道三行「官方接口与国外大模型 / 国内手机 App / 国内网页端」（读 `channels.web`），网页端产能不足时提示未采到的不扣积分；保存错误 `TARGET_NOT_ALLOWED` 文案改为「App 或网页入口当前不可用」。
  - 后台：`/admin/models`「采集渠道」增加「网页采集」（顺序 API → App → 网页）；按模型「补采今日」与「全局补采」的结果弹窗增加「网页结果」列与「网页新排队 / 网页重新下发」汇总；任务监控 provider `web_collector` 显示「网页端采集」，渠道 `web` 显示「网页」（旧 `domestic_collector` 仍为「桌面网页采集」），计划类型 `web` 为「网页端计划」；设备管理列表标出 App / 网页绑定。
  - 其他标签：回答记录与详情、提问平台范围、品牌管理已启用模型把网页端标为「网页端」/「网页」（如「DeepSeek · 网页 · 快速」）。
  - 类型：按后端新构建的 OpenAPI 重新生成 `src/types/generated/api.ts`（不手改）。
  - 核对：定向 vitest 15 个文件 441 项与 `npm run build` 通过。2026-12-21 在 3029（`jogeoai-web-real-3029` → 5260，后端已执行 091 并重建）真实走查：后台打开「网页采集」，两个品牌勾选网页端（预估三行明细），采集完成后回答记录显示「网页」标签与「DeepSeek · 网页 · 快速」。未做：夹具全量走查（3020 / 3019）、补采结果弹窗与任务监控网页端在真实后端上的显示、viewer 真实会话。
  - 发布：后端 091 → 同时发布 API / Worker 之后，重新生成类型并发布前端；回滚先在后台关闭「网页采集」再回退前端。

- **邀请好友（2026-12-14，未发布，后端 082 未在任何库执行）**：`/subscription` 对 owner / admin（任意套餐）显示「邀请好友」卡片（`src/views/Subscription/components/ReferralCard.vue`、`useReferralCard.ts`，接口封装 `src/api/referrals.ts`），读 `GET /api/v1/referrals/me` 与 `/referrals/invitations`：邀请链接 `{origin}/register?invite=邀请码` 与复制按钮、每位奖励积分、已获次数与累计积分、已邀请人数、邀请记录（邮箱已脱敏，「加载更多」翻页）。注册页从 `invite` 查询参数读邀请码（规范化规则与后端一致，见 `src/utils/referral.ts`），合法时提示「通过好友的邀请链接注册」并随 `POST /auth/register` 提交 `inviteCode`；无效码后端静默忽略。切换团队清空并取消请求；未迁移（503 `REFERRAL_SCHEMA_NOT_MIGRATED`）显示「即将上线」，与失败、空记录分开。奖励规则（2026-12-14 修订：注册成功即发、不限次数、不限套餐、只发给新 IP、被邀请人不加送）以后端 README「邀请注册奖励」为准。类型已按新构建的 OpenAPI 重新生成（只新增邀请相关定义）。核对：定向 vitest（`tests/referral.test.ts`、`tests/auth-form.test.ts` 等）与 `npm run build` 通过；内存夹具（`REFERRAL_FIXTURE=unmigrated|empty`）走查了卡片、加载更多、窄屏表格、503 提示与注册请求体；未在真实后端页面上走查。
- **系统管理员跨租户只读视角（2026-12-12，未发布，本机真实后端走查过一次）**：系统管理员在后台租户详情抽屉的「操作」区，或品牌目录行「只看该租户的品牌」旁点「只读查看」，填写原因后在新标签页以 viewer 口径查看该租户的租户侧页面，原标签页留在后台。后端依赖迁移 077，契约、判定顺序与放行清单以后端 `docx/admin-cross-tenant-view.md` 为准。
  - 进入：对话框显示租户名（从品牌目录进入时加品牌名），原因必填、最多 500 字，快捷选项「排查采集异常」「客户咨询」「例行巡检」点选即填入，仍可修改。确认时先同步打开空白标签页，再创建 60 分钟的视图会话（`POST /api/v1/admin/view-sessions`，封装在 `src/api/adminView.ts`），成功后跳到交接地址；浏览器拦截新标签页时，对话框给出「在新标签页打开」链接。有效品牌带 `siteId`，已归档品牌只带租户。
  - 状态与请求头：只读状态只放在本标签页的 sessionStorage（`jogeoai:admin-view`），由 `/admin-view/enter#av=…` 交接，进入后片段立即从地址栏清除。不写 localStorage 里的当前团队和品牌偏好，关闭只读标签页后重新打开应用回到自己的团队。业务请求只发 `X-Admin-View-Tenant-Id`、不发 `X-Tenant-Id`；`/auth/*` 和两个视图会话接口两个头都不发。交接片段里的会话已过期 30 秒以上时，停在「这个只读视角链接已失效」页，提供「回到后台」。
  - 界面：顶栏下方固定一条深色横幅，不可关闭，显示「只读管理员视角」、租户名、「系统租户」或「该团队已冻结」标签、每秒递减的剩余时间和「退出」；倒计时到 0 显示「已到期」与「续期」。只读视角下不显示冻结横幅。向页面提供的当前角色是 viewer，现有的 viewer 处理照常生效。切换器只列该租户的品牌，没有团队列表和「新建品牌」；用户卡只有「退出只读视角」。
  - 可进入的页面：概览、引用来源、用户提问、洞察分析、品牌口碑、回答记录、团队管理各页、套餐与积分（积分按 viewer 口径显示角色受限说明）。文章、知识库（二期）、引导、添加品牌、免费体检和全部后台页面不显示入口，直接输入地址时回到概览；只读视角下不跳转引导。可进入路由集合只在 `src/router/adminView.ts` 维护，守卫和导航共用。
  - 错误：`ADMIN_VIEW_READ_ONLY`、`ADMIN_VIEW_NOT_AVAILABLE` 由请求层换成固定文案，显示在页面原有的错误位置，不跳转；`ADMIN_VIEW_SESSION_REQUIRED` 弹出遮罩和 Esc 都关不掉的「续期 / 退出」，原因预填上次的内容。带只读头的请求收到 403 `ADMIN_REQUIRED`、404 `TENANT_NOT_FOUND` 或 503 `ADMIN_VIEW_SCHEMA_NOT_MIGRATED` 时，弹出只能「退出」的「无法继续查看」。「退出」结束会话，整页回到 `/admin/tenants`；结束请求失败也照常退出。
  - 审计日志页：目标类型 `impersonation` 显示「只读视角」，动作显示「进入只读视角」「退出只读视角」（续期也记为进入）。
  - 提问页随本功能改了可写判断，对真实 viewer 成员同样生效，见路由表 `/prompts`。
  - 类型：2026-12-12 按本机 5260（303 个路径）运行 `npm run api:generate` 重新生成，`src/api/adminView.ts` 与 `src/utils/adminView.ts` 的请求、响应类型改为引用生成类型（`Schema<'AdminViewSession…'>`）。
  - 核对情况：15 个定向测试文件 353 条与 `npm run build` 通过；内存夹具走查了进入、请求头、横幅、逐页查看、提问页、路由拦截、刷新保持、退出与审计、到期续期、未迁移等 20 项，范围见「已知边界与待验证项」；类型重新生成后复跑同一组测试和构建仍通过。2026-12-12 在 3001 连本机 5260（开发库已执行 077，15:37 重建）走查了一次：从后台租户详情进入一个真实团队，横幅正常；11 个页面（提问、洞察、口碑、回答记录、引用来源、团队概览、团队设置、品牌管理、监控配置、套餐与积分、概览）共 65 个请求全部 200，只带 `X-Admin-View-Tenant-Id`，没有「暂不提供」；`prompt-monitoring` 只有 GET；控制台带只读头请求 `/credits` 得 403 `ADMIN_VIEW_NOT_AVAILABLE`，带不存在的租户 ID 得 404 `TENANT_NOT_FOUND`（证明本机 vite 代理透传请求头）；退出后回到 `/admin/tenants`、sessionStorage 清空，后端审计有进入、退出两条；走查前后该团队的业务数据计数不变。真实后端上没有发带只读头的写请求。
  - 发布：先执行 077 并发布 API；在目标环境以系统管理员会话带 `X-Admin-View-Tenant-Id` 请求一个放行接口，没有视图会话时应得 403 `ADMIN_VIEW_SESSION_REQUIRED`（得到 200 说明网关丢了这个请求头，不能发布前端）；重新生成类型后发布前端。只回退前端即可关闭入口。

- **后台榜单管理与公开品牌榜样式（2026-12-12，未发布）**：`/admin/rankings`（`src/views/Admin/Rankings/`，接口封装 `src/api/adminRankings.ts`），侧栏「榜单管理」排在「文章管理」之后。后端依赖迁移 076，契约、口径和错误码以后端 `docx/public-geo-brand-ranking.md` 为准；未迁移时整页显示「榜单功能尚未启用」。
  - 页面：只有一张榜单时 `/admin/rankings` 直接进入它的详情（`?all=1` 看列表）；详情页维护品牌与别名、排除词、问题集（启用数上限 200、示例上限 6）和启用 / 暂停，并列出各期；一期详情（`/admin/rankings/:rankingId/editions/:editionId`）预览「全部」与 6 个平台的排名表、质量提示，按品牌抽查命中片段，按状态提供发布、下线（必填原因）、重新计算、重新采集、放弃。
  - 各期列表接口不带各平台合格回答数和发布人：前端为最近 12 期逐个读取详情补齐，更早的期这两列显示「—」；发布人只显示「我」或「管理员 + 标识前 8 位」。
  - 公开页面 `/rankings` 由后端输出，样式在 [src/rankings/rankings.css](src/rankings/rankings.css)，只写 `ranking-*` 类，依赖先加载的 `/blog.css` 提供基础层。首页入口「AI 品牌榜」只有构建变量 `VITE_PUBLIC_RANKINGS_ENABLED=true` 时显示，默认关闭。
  - 核对情况：夹具预览在 1440px 与 375px 下走查了详情、待发布一期的预览与抽查、发布成功、样本不足时发布被拒；公开页面用后端测试数据渲染的 HTML 在两种宽度下核对过样式。没有连接真实后端。

- **全渠道统计与模型筛选（2026-12-12 起）**：概览、可见度分析、口碑、提问表现、团队概览、回答列表及引用报表一律按全渠道口径查询（请求固定带 `collectionScope=all`，不再发送 `device`），页面上没有「采集渠道」「设备」筛选。旧链接里的 `collectionScope`、`device` 被忽略并从地址栏移除，范围可能比原来宽。模型只按「国内大模型 / 国外大模型」区分，判定集中在 `src/utils/modelGroup.ts`（名单与后端 `ModelCatalog` 一致）；多选的「模型」控件是 `components/common/ModelFilter.vue`（可整组勾选，点「应用」生效），团队视图与内容管理用单选的 `ModelSelect.vue`，概览与可见度分析的分组、标签、具体提问合并为 `PromptScopeFilter.vue`「提问范围」。口碑的平台卡片、热力图列和趋势分线仍按后端的「接入方 + 模型 + 采集方式」拆分，同一模型多条时加「· 官方接口」「· App」「· 其他」后缀；从卡片下钻到回答记录时带接入方和采集方式作为隐藏条件。统计下钻携带原快照，收窄条件时由服务端派生子快照，旧令牌按签发范围读取至过期。回答详情区分已确认零搜索词、未公开与读取失败，没有采集到搜索词状态时不显示搜索词一栏；整行带引号的搜索词（豆包 App「“词”、“词”」）在展示时拆成多个并去掉引号（`displaySearchQueries`）。非 App 回答没有来源时同样区分无引用来源、平台未公开来源与来源状态未知。仅有标题或站点的来源标注「无链接」，可计入有来源回答数。摘要行只显示展示出来的来源条数；模型引用的来源总量多于取得的条数时，展开后说明总数与已取得条数。本地 Chrome 夹具已核对 App 单流列表、真实搜索词字段、仅标题来源，以及从原洞察口碑卡（已随可见度分析改版移除）打开独立页后沿用同一快照。生产历史补算的验收要求见[后端任务](../Jogeoai.Api/.trellis/tasks/archive/2026-12/12-03-all-channel-analytics/prd.md)。
- **后台模型配置（2026-12-01）**：`/admin/models` 的采集模型分为「国内大模型」（7 个，含无 API 接入的文心一言）与「国外大模型」（共享接入 + 6 个模型，接入表单与密钥池里保留供应商名 Cloro）。每行「全系统显示」开关调用 `GET/PUT /api/v1/admin/model-visibility`（后端迁移 057），关闭前会确认受影响品牌数。停用后该模型从可配置的采集目标中移除。已采历史继续计入新版指标，报表保留窗口内有回答的历史模型，套餐模型图标按目录过滤。已用夹具预览核对，未在真实 API 页面核对。启用中的模型在「国内大模型」详情头与「国外大模型」各行另有「补采今日」按钮（`POST /api/v1/admin/model-visibility/{engine}/backfill-today`，2026-12-15，Trellis `12-15-model-reenable-admin-backfill`）：确认后同步等待服务端逐个品牌处理（期间结果弹窗不可关闭，显示开关同时禁用），结果弹窗给出汇总与逐品牌 API / App 结果；总控页的模型行不放此按钮。只有定向测试、构建与夹具，未在真实 API 页面核对。2026-12-17（Trellis `12-17-backfill-today-regardless-collector`）起不限次数、按当前周期判断：每次确认生成一个 `Idempotency-Key`，结果弹窗里的「重试」沿用同一个键（超时 / 网络失败后不会重复下发）；文案去掉「今天已发起 / 重复提交」与 `APP_PLATFORM_PAUSED`，单元格显示「新排队 N 个组合」「重新下发 N 个」「正在采集中 N 个」「平台暂停中：…，恢复后才会采集」，汇总增加「App 重新下发」「正在采集中」（按组合计），「重试返回」只在大于 0 时显示。结果弹窗与展示逻辑移到 `src/views/Admin/backfill/`，与全局补采共用。
- **官网文章**：后台 `/admin/articles/:id` 是 Tiptap 所见即所得编辑器（`src/views/Admin/Articles/editor/`），正文仍以 Markdown 保存：[markdown.ts](src/views/Admin/Articles/editor/markdown.ts) 负责 Markdown 与编辑器文档的双向转换，只产出后端 Markdig 认可的语法（H2–H6、列表、引用、代码、管道表格、`:::tip/note/warning` 提示框、顶层 `::video{…}` 视频块、图片 `![alt](url "图注")`）；打开文章时按编辑器写法规范化（一级标题降为二级、软换行变空格、混排图片独立成段、嵌套视频移到顶层）。标题即 H1，编辑区左侧标出 H2/H3；图片在正文里直接填写 alt 和图注。右栏为设置（地址、摘要、分类、作者、封面与封面 alt）、SEO（搜索结果预览、SEO 标题/描述、关键词）、检查（[seo.ts](src/views/Admin/Articles/editor/seo.ts) 的 SEO/内容/GEO 建议与得分，不阻止发布）和大纲。管理 API 依赖迁移 061、065；保存按完整替换处理，表单回传关键词、分类、封面 alt 和署名。视频上传走 `POST /api/v1/admin/blog-articles/videos`（MP4/WebM，100 MiB），图片分类型限额（GIF 10 MiB，其余 5 MiB）。分类在 `/admin/articles/categories`（与文章列表共用「文章 | 分类」Tab）新建、编辑、排序、切换显示和删除，接口为 `/api/v1/admin/blog-categories`；有文章引用的分类不能删除，可改为隐藏，分类内有已发布文章时地址锁定。首页从 `GET /api/v1/public/blog-articles?limit=3` 读取最新文章，可选返回分类和封面 alt。文章、分类、RSS、Markdown、llms.txt 和 sitemap 由后端输出。
- **后台审计日志（2026-12-10）**：`/admin/audit-logs` 列出系统管理员的后台写操作，详情抽屉按字段对比变更前后；只出现在一侧摘要里的字段标为「仅变更前 / 仅变更后记录」，不算新增或删除。时间一律按北京时间显示和筛选，`from`/`to` 带 `+08:00`。后端没有用户、团队搜索接口，所以按操作人、团队筛选只能在列表里点选，或用「只看我的操作」。兑换码页的生成批次和作废对话框新增可选的「操作原因」，只写入审计记录，不会显示在卡密列表里。在 3025 夹具（`jogeoai-web-fixture-audit-logs`，`AUDIT_FIXTURE_UNMIGRATED=1` 时返回 503）和 3001 真实 API 上核对过，真实环境里也通过页面带原因生成并作废过 1 张卡密；在预览窗格里复制按钮提示失败（应为剪贴板权限限制），未在普通浏览器中验证。
- **采集渠道开关**：系统管理员可在 `/admin/models` 按渠道停启采集，页面只列「国内 API 提问」与「App 采集」两行（迁移 060）；2026-12-21 起另有「网页采集」（091，见上文网页端一条）。后端仍有 062 的 `cloro_android` 开关，前端不再展示；发布本版前必须先在旧版前端关闭它（见下条）。
- **监控配置与提问平台范围（2026-12-12 起）**：模型卡片分「国内大模型」「国外大模型」两组；国内卡片只有「官方接口」「手机 App」两行（2026-12-21 起另有「网页端」行，见上文），国外卡片不显示行名。执行时间与积分估算里非 App 采集合称「标准采集」。目录或已有配置返回的安卓行（`device=android`）一律忽略，保存不提交 `device`；后端在 `cloro_android` 渠道关闭时对省略的安卓目标保持原状，渠道开着时省略会停用。安卓回答在报表里与桌面合并统计。**发布前置条件**：先在旧版前端的后台总控关闭「Cloro 手机 App（安卓）」并核对目录不再返回安卓行，否则安卓目标会在界面消失后继续采集扣费（[源需求 §7](../Jogeoai.Api/docx/frontend-remove-web-collection-filter-slim-prd.md)）。2026-12-12 在本机 3001 预览连 5260 真实 API（系统管理员会话，只读、未保存）核对：概览默认请求与改动前相同（`collectionScope=all`、无 `device`），整组勾选国外大模型后 brand-dashboard、口碑、引用域名均 200；回答记录带 `collectionScope=web&device=android&status=pending` 的旧链接打开后参数被移除、列表与任务状态 200，详情「采集详情」按 App / 官方接口正确显示；监控配置分两组、国外卡片无行名、「标准采集」文案正确。当时本机 `cloro_android` 开关为开启，目录返回两个 Google 安卓行，页面未显示；所核品牌没有已启用的安卓目标。
- **后台用户管理（2026-12-11）**：`/admin/users`（`src/views/Admin/Users/`，接口封装 `src/api/adminUsers.ts`，后端迁移 073）。
  - 列表：按注册时间倒序，每页 50 个，「加载更多」翻页。支持搜索邮箱或显示名（输入 300ms 后生效，回车立即生效）、按状态和是否系统管理员筛选。筛选和打开的详情（`?user=`，仅 GUID）写入 URL。时间与审计日志页一样按北京时间显示。
  - 详情抽屉：分区展示账号信息、有效 MCP 令牌数、登录频控、有效会话、成员关系和最近一次重置请求。有效会话显示总数，超过 100 个时注明只列出 100 个；操作者当前使用的会话标为「当前会话」。成员关系包含已停用、已删除的团队。
  - 操作：禁用 / 启用、踢下线（全部或单个会话）、解除登录锁定、发送重置密码邮件、授予 / 撤销系统管理员，都先弹确认框。禁用、启用、授予、撤销必须填写原因，其余选填，最多 500 字（按字符计）。后端错误码就地以中文显示在确认框里。
  - 预先禁用的按钮：对自己禁用或撤销系统管理员、待激活账号切换状态、给非启用账号授权或发重置邮件。按钮下方显示与后端错误码相同的说明。
  - 刷新：操作成功或因数据已变化而失败（409 / `SESSION_NOT_FOUND`）时重新读取详情，并同步列表这一行。踢掉自己的当前会话后，下一次请求返回 401，页面回到登录页。
  - 核对情况：夹具预览覆盖了全部操作和 8 个错误码。`CANNOT_MODIFY_SELF` 与 `USER_STATUS_NOT_SWITCHABLE` 在界面上被预先拦下，只核对了说明文字和夹具接口返回；其余 6 个在确认框里显示过。真实 API（5260）只做了只读核对：列表、搜索、筛选、游标、`INVALID_STATUS` / `INVALID_CURSOR` 和 4 个账号的详情。没有对真实账号执行任何写操作。
  - 已知限制：浏览器前进、后退不会重新打开或关闭抽屉，这与审计日志页的筛选行为一致。
- **后台租户管理与品牌目录（2026-12-11）**：`/admin/tenants`（`src/views/Admin/Tenants/`，接口封装 `src/api/adminTenants.ts`）和 `/admin/sites`（`src/views/Admin/Sites/`，`src/api/adminSites.ts`）。后端没有迁移，审计依赖 072；规则、口径和错误码以后端 `docx/admin-tenant-directory.md` 为准。
  - 租户列表：按创建时间倒序，每页 50 个，「加载更多」翻页。搜索团队名或完整的租户 ID（输入 300ms 后生效，回车立即生效），按状态、套餐、到期状态（「即将到期」可改天数）、App 渠道筛选，按成员的完整邮箱反查。筛选和打开的详情（`?tenant=`）写入 URL。每行显示所有者、套餐与到期标记、积分、品牌 / 提问 / 成员的用量和上限（超限标黄）、近 7 天检测数，以及冻结、系统租户标记。
  - 详情抽屉：分区展示基础信息、冻结信息（时间、原因、操作人，查不到审计记录时注明）、订阅与配额、积分与最近流水、成员、旗下品牌和特性。成员可以跳到用户管理页，「在品牌目录中查看」跳到按该租户筛选的品牌目录。
  - 操作：冻结 / 恢复团队、调整成员角色、停用 / 恢复成员、按邮箱或用户 ID 加入成员，都先弹确认框，原因必填，最多 500 字。后端错误码就地以中文显示在确认框里。系统租户和历史状态的团队预先禁用按钮，按钮下方说明原因。
  - 成员超限：加入成员或恢复已停用成员遇到 409 `PLAN_LIMIT_EXCEEDED` 时，确认框保留已填内容，显示套餐上限和现有人数。勾选「我确认允许该团队超出成员上限」后才能再次提交，成功后列表的成员数标黄。
  - 品牌目录：跨租户列出品牌，只读。搜索品牌名或域名，按租户、品牌状态、是否开启日常监控、近 24 小时是否有失败筛选，筛选写入 URL。每行显示有效提问数、启用的采集目标数、监控状态、最近采集时间、今日 5 个检测数字（北京时间自然日）和失败标记。不套用模型显示开关。点租户名打开该租户的详情抽屉。
  - 团队已冻结：会话成员关系带 `tenantStatus`。当前团队冻结时，租户侧页面顶部显示只读横幅（`TenantFrozenBanner.vue`，后台管理页不显示），团队切换器在团队名后标「已冻结」。任何写请求返回 403 `TENANT_FROZEN` 时，请求层（`src/utils/request.ts`）把这个团队就地标为冻结，横幅随即出现，页面不重置、已填内容保留；失败的操作在各页原有的位置显示「团队已被冻结，暂时无法进行修改，请联系客服」。横幅上的「重新检查」重新读取会话。各页的写按钮没有逐个禁用。管理员冻结或恢复自己所在的团队后，会话里的状态立即同步。
  - 核对情况：三块界面在夹具预览里逐项操作过，定向测试和 `vue-tsc -b` 通过。按任务要求没有连接真实后端（5260），未核对的范围见「已知边界与待验证项」。
  - 没有做：指派套餐和发放积分的入口；用户管理抽屉到租户详情的链接。
  - 发布：后端 API 和 Worker 同时发布，之后再发布前端。两者都发布完成之前不要冻结任何租户，原因见后端文档。
- **后台任务监控（2026-12-12）**：`/admin/monitoring`（`src/views/Admin/Monitoring/`，接口封装 `src/api/adminMonitoring.ts`），侧栏「任务监控」排在「品牌目录」之后。后端没有迁移；口径、执行结果与「正常跳过」名单以后端 `docx/admin-monitoring-overview.md` 为准。
  - 三个页签：任务大盘（`/admin/monitoring`，实时计数与今天 / 24 小时 / 7 天窗口，分组表默认按 API / App / 桌面网页折叠，失败原因 Top 10 可跳到轮次页）、轮次（`/admin/monitoring/runs`，筛选写入 URL，「加载更多」）、计划时隙（`/admin/monitoring/slots`，日期、汇总矩阵、原因分布、异常租户、逾期计划抽屉）。顶部状态条显示 Cloro key 池与 App 队列容量，任一接口失败只在自己的位置显示「暂时无法获取」；「包含系统租户」开关三个页签共用（URL `system=1`）。
  - 实时部分每 15 秒请求 `overview?part=live`，页面隐藏时暂停、可见时立即刷新，失败按 15 / 30 / 60 秒退避，401 / 403 停止；轮次与时隙页只手动刷新。「只读查看」入口未做（等只读视角上线）。
  - 类型：2026-12-12 按本机 5260 运行 `npm run api:generate` 重新生成，`src/api/adminMonitoring.types.ts` 的响应类型改为生成类型的别名（`Schema<'AdminMonitoring…'>`）；查询参数在生成类型里只是宽泛的字符串，仍用该文件手写的收窄类型。定向测试与构建已补跑通过。
  - 「全局补采」（2026-12-17，Trellis `12-17-backfill-today-regardless-collector`，后端无迁移、只发布 API；`useGlobalBackfill.ts`、`adminMonitoringApi.backfillToday`）：页头按钮 → 确认框（全部品牌全部启用平台；当前周期没有结果的组合重新下发，设备正在采的跳过，暂停平台照常排队，业务限制照常，采到才按每日监控口径扣费）→ 结果弹窗（请求中不可关闭；汇总检查品牌、API 已发起、App 新排队、App 重新下发、正在采集中、积分不足、其他跳过，逐品牌两个渠道结果与暂停平台提示）。`POST /api/v1/admin/monitoring/backfill-today` 每次确认生成一个 `Idempotency-Key`，长超时 10 分钟；失败后「重试」沿用同一个键，错误只显示固定文案。审计页动作 `collection.global_backfill_today` 显示「全局补采」。类型按临时 5280 API（隔离库）重新生成。已验证：`npx vitest run tests/admin-global-backfill.test.ts tests/model-config-logic.test.ts tests/model-config-page.test.ts tests/audit-logs-logic.test.ts tests/team-app-fixture.test.ts` 与 `npm run build`；未验证：夹具走查、真实后端页面，未发布。发布顺序：先发布 API，再发布前端。
  - 核对情况：`npx vitest run tests/admin-monitoring-logic.test.ts tests/admin-navigation.test.ts`（27 项）与 `npm run build` 通过，内存夹具走查通过。2026-12-12 在 3001 连本机 5260（15:37 已用新代码重建）以管理员会话核对过一次：四个请求（概览 today / 7d、轮次、时隙）都是 200，任务大盘页签正常渲染，概览数字（不含系统租户）与品牌目录逐项相等，打开系统租户开关后出现系统租户的轮次。轮次、时隙两个页签在真实后端上的渲染与筛选没有单独核对。发布顺序：后端 API 先发布，再发布前端。
- **系统设置：每日监控时刻（2026-12-16 改为单轮，后端依赖 087（单列版）与 088，Trellis `12-16-monitoring-three-rounds-frontend`；源码与定向测试完成，夹具走查与真实后端未做，未发布）**：`/admin/system-settings`（`src/views/Admin/SystemSettings/`，接口封装 `src/api/monitoringRoundTimes.ts`），侧栏「系统设置」排在「登录方式」之后，仅系统管理员。
  - 每天只有一轮监控：「每日监控时刻」卡片只有一个 `HH:mm` 输入（文本框，避免浏览器按 12 小时制显示；默认 12:01），显示默认值与作用范围（主计划与国内手机 App 计划共用、同一轮合并判断积分），下方列规则（整分钟、每天只有这一轮）；契约里已没有 `nightLocalTime` / `appEveningLocalTime` 与 `constraints`。「恢复默认时刻」；可选原因写入审计。本地只校验格式（`logic.ts` 的 `validateForm`），通过后弹确认框列出改动与影响（从下一个时隙起生效；在途 App 周期截止随之移到新时刻），确认后 `PUT` 带 `expectedUpdatedAt`。
  - 结果：成功提示对齐的计划数与调整的任务数；409 时重新读取，别人改过则用新值覆盖表单并提示「设置已被他人修改，已刷新」，值没变（与正在执行的计划冲突）则保留输入、提示稍后重试；400 `MONITORING_ROUND_TIMES_INVALID` 显示后端说明；503 显示「数据库未迁移 087……采集按默认时刻 12:01 运行」。审计页动作 `monitoring_round_times.update` 显示「每日监控时刻」。
  - 租户侧不写死时刻：`src/composables/useMonitoringRoundTimes.ts` 读 `GET /api/v1/monitoring/round-times`（只有 `mainLocalTime`；模块内共享、会话内缓存 1 分钟，失败退回默认值；后台保存成功后直接更新），用于监控配置「② 监测设置」的执行时间说明（`monitoringCards.ts` 的 `scheduleTime` / `scheduleDescription` / `scheduleNote`，「每天 / 从保存当天起每 3 天的 / 从保存当天起每周同一天的 HH:mm」，官方接口与手机 App 不再分开写）、预估的下一轮时刻（`monitoringMatrix.ts` 的 `estimateCredits`；`nextSlotKind` 只会是 `main`，吸底条的「下一轮积分缺口」不再带渠道限定词），以及后台任务监控的计划名后缀（`variantLabel(variant, times, localSlotKey)`：主计划 / App 计划在「逾期计划」里附当前时刻；已停用的 `night` / `app_evening` 显示「凌晨计划（已停用）」「App 晚间计划（已停用）」，只在计划时隙列表里附时隙键中的实际时刻，从不读设置；手写的 `src/api/adminMonitoring.types.ts` 变体联合保留这两个历史值）。
  - 类型：2026-12-16 对临时 API（5280，按 Jogeoai.Api 新源码启动、连隔离库，未用 5260）运行 `npm run api:generate -- http://127.0.0.1:5280/openapi/v1.json` 重新生成（319 个路径）：`MonitoringFrequency` 只剩三值，`MonitoringSlotKind` 为 `main` / `app`，轮次时刻三个 DTO 只剩 `mainLocalTime`，`MonitoringRoundTimesConstraints` 删除。
  - 核对情况见 Api 仓库 `.trellis/tasks/12-16-monitoring-three-rounds-frontend/verification.md`（定向 vitest 与 `npm run build`）。
  - 发布：后端先完成（未执行过 087 的库：新版 087 → 同时发布 API / Worker → 088；已执行旧版 087 的库：旧版 087 回滚 → 同时发布 API / Worker → 新版 087 → 088，见 Api 仓库 `docx/monitoring-round-times.md`），最后发布前端；后端发布到前端发布之间旧前端仍显示五档，选已取消的档位保存会得到 400，窗口应尽量短。
- **来源域名审核（2026-12-12，未发布）**：`/admin/citation-domains`（`src/views/Admin/CitationDomains/`，接口封装 `src/api/adminCitationDomains.ts`），侧栏「来源域名审核」排在「任务监控」之后。后端 Worker 每天北京时间 03:00 识别一次「引用来源」里的未分类域名（近 30 天被 2 个及以上回答引用），模型给出建议类别；**审核通过后才写入全局来源域名字典**，对所有团队的引用来源生效。后端依赖迁移 078，契约与口径以后端 Trellis 任务 `12-12-citation-domain-daily-classify` 为准；未迁移时整页提示「尚未启用」。
  - 页面：按状态分页签（待审核 / 待识别 / 无法识别 / 已通过 / 已驳回 / 已被覆盖 / 全部，筛选写入 URL），搜索域名，「加载更多」。每行显示近 30 天引用回答数、建议类别与置信度、规则范围、模型理由、首页标题与被引用文章标题。审核弹窗可改类别、站点粗类、规则域名（本域名或上级域名）与是否覆盖子域；命中「无类别字典行」的域名只补类别。可以驳回（可填原因，90 天内不再推荐）、退回重新识别；勾选置信度 ≥ 80% 的建议后一键批量通过。通过上级域名时，同域名下其他待处理条目会变为「已被覆盖」。
  - 类型暂为手写（`src/api/adminCitationDomains.types.ts`），`src/types/generated/api.ts` 没有重新生成；后端本机 API 用新代码重建后运行 `npm run api:generate`，把该文件改成生成类型的别名。
  - 核对情况：`npx vitest run tests/admin-citation-domains-logic.test.ts tests/admin-navigation.test.ts tests/audit-logs-logic.test.ts` 与 `npm run build` 通过；内存夹具（[admin-citation-domains-fixture.mjs](tests/admin-citation-domains-fixture.mjs)，带 `SUBSCRIPTION_FIXTURE_ADMIN=1`，`CITATION_DOMAINS_FIXTURE_FAIL=schema` 模拟未迁移）用 `smoke-api-models` + `smoke-web-3041` 走查过单条通过、规则域名校验、批量通过、驳回、为无法识别的域名定类和窄屏。**没有连接真实后端**。发布顺序：先执行 078，同时发布 API 与 Worker，再发布前端。
- **谷歌登录（2026-12-15）**：登录 / 注册页在 `GET /api/v1/auth/providers` 返回启用时显示「使用谷歌账号登录 / 注册」，整页跳转到 `/api/v1/auth/google/start`（带 `redirect` 与邀请码）；后端回调完成后 302 回站内，失败时落到 `/login?authError=代码`，`Login.vue` 显示中文提示并从地址栏移除。账号与安全页读取 `google` 查询参数显示绑定结果。夹具见 `tests/google-login-fixture.mjs` 文件头（`jogeoai-web-fixture` 默认启用，`GOOGLE_FIXTURE_DISABLED=1` / `GOOGLE_FIXTURE_UNMIGRATED=1` / `GOOGLE_FIXTURE_ACCOUNT=linked|google-only`）。依赖后端迁移 085，规则见后端 `docx/google-login.md`。
- **设置新密码（2026-12-11）**：`/reset-password` 与 `/login` 同级、免登录，接收重置邮件里的链接 `#token=…`（管理员发起，或 2026-12-15 起用户在 `/forgot-password` 自助申请）。`guards.ts` 最先注册的守卫把令牌收进内存，并以 replace 重定向清掉片段，地址栏、当前路由和 `history.state` 都不留令牌，也不写浏览器存储或日志；刷新页面后令牌即丢失，需要重新打开邮件里的链接。路由带 `skipSession`，不读会话、不做引导检查，已登录用户同样停在此页；`safeRedirect` 不会回跳到这里。
  - 新密码与确认密码 8–128 个字符且一致，提交 `POST /api/v1/auth/password-reset/confirm`。204 后停在本页显示「密码已更新」与「去登录」按钮（2026-12-15 起不再自动跳转），不自动登录；本浏览器若已登录，先刷新会话状态，免得登录页按旧状态跳回工作空间。
  - `PASSWORD_RESET_TOKEN_INVALID` 显示「链接无效或已过期」，提供「重新申请」（`/forgot-password`）与「返回登录」；`INVALID_PASSWORD` 只标在新密码字段，令牌仍可用；429、503 在表单上方提示，保留输入。
  - 已在夹具预览中核对全部状态。2026-12-11 经用户同意，在本机 3000 + 5260 上用其指定的账号真实跑通一次：管理员在后台发信，约 2 秒送达，邮件链接打开本页并改密成功，链接标为已使用。用新密码重新登录未做（用户决定）；账号当时没有有效会话，所以改密吊销会话没有触发。
- **忘记密码与修改密码（2026-12-15，后端依赖 084）**：源码与定向测试完成，只在内存夹具上核对过接口，浏览器走查与真实后端验收未做。
  - `/forgot-password` 与 `/reset-password` 同级、免登录（`skipSession`），已登录用户也能停留；`safeRedirect` 不会回跳到这里。登录页「忘记密码？」跳到本页，已输入的邮箱经路由 `history.state` 带过来（不进地址栏）。提交 `POST /api/v1/auth/password-reset/request`，202 后不论邮箱是否注册都只显示统一提示，并按 `resendAfterSeconds`（缺省 60 秒）锁住重发按钮；400 `INVALID_EMAIL` 标在字段下，429 按 `Retry-After` 计时，503 一律「暂时无法发送重置邮件，请联系管理员。」。
  - `/account/security`（AppShell 内，需要登录、不要求品牌、引导未完成也可进入；不在只读视角路由清单内，用户菜单在只读视角下也不显示「账号与安全」）：当前密码 / 新密码 / 确认新密码，本地校验 8–128 个字符、两次一致、新旧不同；提交 `POST /api/v1/auth/password/change`，204 清空表单并提示「密码已修改，其他设备已退出登录。」。`INVALID_CURRENT_PASSWORD` 标在当前密码下，`INVALID_PASSWORD` / `PASSWORD_UNCHANGED` 标在新密码下，429 按 `Retry-After` 暂停提交，409 `PASSWORD_CHANGED_CONCURRENTLY` 与 503 在表单上方提示。
  - 请求层的 `ApiError` 新增 `retryAfterSeconds`（由响应头 `Retry-After` 换算，秒数或 HTTP 日期）。
- **采集完成度复核与一键补采（2026-12-07，仅类型）**：`src/types/generated/api.ts` 已含两个新接口。
  - `GET /api/v1/sites/{siteId}/collection-coverage`：返回 API、App 两个渠道当前周期的应采、已采、进行中、失败、未生成、未到采集时间计数和缺失清单。查看者的 `estimatedBackfillCredits` 为 null。
  - `POST /api/v1/sites/{siteId}/collection-runs`：必须带 `Idempotency-Key` 请求头（8–191 字符）。查看者返回 403；业务结果一律 200，按渠道给出 `status` 与 `reasonCode`。
  - 页面尚未接入。类型从 2026-12-07 的新构建 API（临时端口）生成，`npm run build` 通过。后端说明见[品牌监控配置 §10](../Jogeoai.Api/docx/brand-monitoring-config.md#10-复核与一键补采)。
- **采集状态（接口名「任务透视」，2026-12-07；2026-12-09 改为右上角精简版）**：`/model-answer` 卡片顶部筛选栏右上角的状态组件（`TaskStatusBar.vue`），已选品牌时显示，读取 `GET /api/v1/sites/{siteId}/monitoring/task-status`（`monitoringApi.taskStatus`）。
  - 接口只接受 `engine`、`provider`、`captureMode`、`evidenceClass`、`device`、`collectionScope`、`from`、`to`、`timeZone`，其他参数返回 400 `INVALID_FILTER`。前端与列表首页使用同一组来源筛选和窗口（模型、口碑下钻的接入方与采集方式、`collectionScope=all`），不传 `device`、快照、搜索、提及或标签（`ModelAnswer/useTaskStatus.ts`）。
  - 页面只显示排队中、执行中、解析中三项实时数量，只随模型和采集范围变化；悬浮提示中，解析中拆为「提及与排名解析 / 口碑判定」。接口返回的已完成、失败、未采集不展示，已完成只用于计算「新回答」条数。请求失败时保留上一份数字并显示警示图标。
  - 三项都为 0（没有活跃任务）时，按 `GET /api/v1/sites/{siteId}/collection-coverage`（`collectionApi.coverage`，2026-12-15 起）收起三项，只显示一枚结论标签（`ModelAnswer/useTodayCollection.ts` 的 `coverageConclusion`，判定顺序如下）。
    1. 当天主轮（默认 12:01，后台「系统设置」可改）主时隙 `skipped/CREDIT_INSUFFICIENT`，或 API / App 缺失清单的原因码含 `CREDIT_INSUFFICIENT`：红色「积分不足，影响数据采集」。
    2. API 渠道 `not_started` 且没有 App 平台：灰色「监控未开启」，提示到「提问」页开启。
    3. API 与 App 应采合计为 0：灰色「暂无可采集的模型」，提示联系管理员。
    4. 失败与未生成合计 N > 0：琥珀色「今日有 N 项未采到」，提示到提问页的采集完成度补采。
    5. 只剩未到采集时间的组合：中性「等待下一轮采集」。
    6. 应采全部已采：绿色「今日任务采集已完成」。只有这一种情况显示完成。
    - 完成度尚未返回、请求失败，或仍有进行中的组合时，不显示结论，保留三项（显示 0）。
    - 只在任务透视空闲时请求：首次空闲、活跃转空闲时立即请求，持续空闲时最多每 5 分钟复查一次，点击刷新按钮时也立即复查。切换品牌或团队时清空。
    - 冒烟夹具用 `COVERAGE_FIXTURE_CASE`（`done` / `credit` / `not_started` / `no_models` / `missing` / `waiting`，默认 `done`）选择场景。
    - 2026-12-15 只有单测与构建，尚未做夹具走查或真实 API 核对。
  - 页面可见且有活跃任务时每 15 秒轮询，空闲时 60 秒；页面隐藏时不请求，重新可见时立即请求。失败时保留上一份数字并显示「状态暂不可用」，按 15/30/60 秒退避。切换品牌、团队或筛选时清空数字（显示「–」）并立即重新请求，迟到的响应会被丢弃。
  - 列表首页按新快照加载后，取第一份在首页请求之后发出的任务透视结果，以其已完成数作为基线。切换品牌、团队或筛选时，任务透视与列表同时请求，直接采用这一份，不再补请求。点击刷新、快照重建或只改搜索、提及等列表筛选时，才补请求一次（`useTaskStatus.settleBaseline`）。状态组件右侧常驻刷新按钮；已完成数超过基线时按钮显示「N 条新回答」，不会自动重载。点击后丢弃快照，保留筛选和选中项，重新加载第 1 页（`useAnswerList.reloadFresh`）。
  - 冒烟夹具 `answerTaskStatus`（`tests/answer-records-fixture.mjs`）按模型返回不同的实时数：豆包 API / App 与 DeepSeek 网页为活跃，元宝、ChatGPT、Gemini 全为 0。已完成随日期变化。采集失败落在 10 天前，App 未采集分别在 2 天前和 12 天前。有排队或执行中任务时，冒烟服务每 30 秒模拟 1 条新到达，用来演示刷新提示。类型从 2026-12-07 的新构建 API（临时端口 5280）生成；尚未在真实 API 页面核对。
- **采集参数（2026-12-09）**：`/admin/devices` 头部的「采集参数」按钮打开弹窗，只对系统管理员显示。弹窗读写 `GET / PUT /api/v1/admin/collector-runtime-settings`（后端迁移 068），设置全局的心跳间隔（默认 60 秒，15–300），范围和默认值取自接口返回。安卓网页采集下线后（2026-12-11），接口里的网页探测间隔只为兼容保留：页面不展示，保存时不提交（后端保留库内原值）。
  - 保存时把读取到的最后修改时间原样作为 `expectedUpdatedAt` 传回。409 表示别人先改了：弹窗提示并重新读取，表单换成最新值，确认后再保存。越界或非整数在页面上直接提示，不发请求。后端未执行 068 时两个接口返回 503 `COLLECTOR_RUNTIME_SCHEMA_NOT_MIGRATED`，弹窗提示后端尚未完成升级，终端和模拟器列表不受影响。
  - 终端头显示终端自报的间隔（`GET admin/collector-app/nodes` 的 `reportedHeartbeatSeconds`、`reportedWebProbeSeconds`）：与当前设置不一致时标「尚未生效」；已上报过但没有自报值的终端显示「旧版采集端，按 60 秒上报」。设置读不到时不显示这一项。
  - 模拟器行的「近期未上报此模拟器」阈值为 max(90, 3 × 心跳间隔) 秒，读不到设置时按 60 秒心跳计算。
  - 保存后服务端最长 30 秒内生效，采集端在下一个周期读到新值。发布顺序：后端先迁移 068 并同时发布 API 与 Worker，再发布前端，最后升级采集端。后端说明见 [App 渠道说明第 2 节「采集参数」](../Jogeoai.Api/docx/app-channel.md#2-配置项)。
  - 验证范围：单测（`tests/devices-runtime-settings.test.ts` 等）和夹具预览通过；2026-12-09 在本机真实 API 预览里用系统管理员会话核对了读取、保存、409 和 400。非管理员不可见只有渲染测试覆盖，503 场景未在浏览器里核对。采集端尚未升级，真实终端目前都没有自报间隔，「尚未生效」的真实表现未验证。
- **发布**：先迁移 062，同时发布兼容的 API 和 Worker，再从新 API 生成类型并发布前端。两个 Google 引擎的安卓请求完成真实冒烟后，先通知用户启用当天的检测数、积分和指标分母会变化，再执行 063 补齐既有配置和提问范围。（2026-12-12 起前端已去掉设备筛选、安卓行与安卓联动，见上方「监控配置与提问平台范围」。）真实设备返回、共享库迁移、积分结算及发布状态见 [后端模块说明](../Jogeoai.Api/docx/cloro-device.md)。

以下按当前路由与组件核对，表示源码实现，不代表本次完成端到端验收。

| 路由                                                                                          | 当前实现                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`、`/check/:token`                                                                          | 公开首页提供品牌、品类、竞品表单与上次体检入口。报告页生成期间轮询，完成后显示提及对比、平台明细、已有情感与引用域名。注册或登录后返回同一报告并解锁全文，可以将品牌、竞品与提问带入引导。已登录访问首页进入工作空间或未完成的引导。依赖后端迁移 059 及免费体检开关。                                                                                                                                                                                                                               |
| `/login`、`/register`                                                                         | 邮箱密码登录、验证码注册；注册页读 `?invite=` 邀请码随注册提交（后端 082）                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/admin-view/enter`                                                                           | 跨租户只读视角的交接地址（仅系统管理员）：守卫把 `#av=` 片段收进本标签页的 sessionStorage 后转到 `/overview`，片段不留在地址栏。片段无效时显示「链接无效」，会话已过期时（`?expired=1`）显示「这个只读视角链接已失效」，都提供「回到后台」。依赖后端迁移 077                                                                                                                                                                                                                                        |
| `/reset-password`                                                                             | 免登录设置新密码：令牌只从 URL 片段 `#token=` 读入内存，成功后显示「去登录」；链接失效时引导到 `/forgot-password` 重新申请；已登录用户也可访问。依赖后端迁移 073                                                                                                                                                                                                                                                                                                                                    |
| `/forgot-password`                                                                            | 免登录申请重置邮件：统一提示、60 秒重发倒计时，429 按 `Retry-After`；邮箱经 `history.state` 从登录页带入。依赖后端迁移 084                                                                                                                                                                                                                                                                                                                                                                          |
| `/onboarding`                                                                                 | 创建团队 → 创建品牌 → 选择提问 → 选择竞品 → 完成；官网可空                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/overview`、`/overview/citations`                                                            | 七格 KPI、趋势、竞品与分组统计；引用域名/文章排行及域名详情                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/prompts`                                                                                    | 分组与提问管理；AI 推荐、核心词拓展、批量导入；平台范围与积分预估。可写判断只有一份（owner / admin / member）：2026-12-12 起 viewer 成员和只读视角下，「创建提问」「新建分组」「批量选择」与行内启用开关禁用，「分组操作」菜单与提问菜单里的编辑、移动到分组、删除不显示（只剩「查看回答记录」）；监控状态只用 `GET prompt-monitoring` 读取，不再先发启动用的 POST。有写权限的成员不变，进入页面仍先 POST 一次                                                                                      |
| `/insights`、`/reputation`                                                                    | 可见度分析：提及率 / 首位率 / 曝光分 / 平均排名，监测问题 × 平台矩阵（`analytics/prompt-matrix`，曝光分与排名切换，格子跳到回答记录当天的回答）；口碑 KPI、趋势、平台对比、因子与回答下钻                                                                                                                                                                                                                                                                                                           |
| `/model-answer`                                                                               | 卡片顶部筛选栏（日期、模型多选下拉、渠道、采集状态、标签、提及、搜索；URL 的 `engine` 可重复）与右上角采集状态，左栏只有列表与分页，右栏回答详情、安全 Markdown、引用与分享恢复；默认列表合并 App 渠道回答                                                                                                                                                                                                                                                                                          |
| `/knowledge`                                                                                  | 六维度品牌知识库、资料导入、网址识别候选审阅；旧产品路由重定向至此                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/content`                                                                                    | 只列平台生成（`sourceKind=ai_generated`）的未归档文章：来源引用表格、行菜单、域名详情与自有 URL 标记；没有「导入链接」，导入已发布文章改在信源管理                                                                                                                                                                                                                                                                                                                                                  |
| `/sources`                                                                                    | 信源管理（「优化」组，内容管理之后）：「信源清单」（每行一条有效发布链接，含平台生成文章的发布链接与手动导入 / 自动发现的链接；统计、筛选、排序、勾选批量移除、数据详情、文本 / Excel 导入预览与确认）与「自有域名」（复用品牌主域名 + 附加域名，增删附加域名、备注、统计）两个标签页，`?tab=` 与清单筛选写进 URL；viewer 看不到导入、移除和增删域名入口。依赖后端 Trellis `12-18-source-management-api`（备注需迁移 089）。**源码完成、未发布，只在内存夹具上验证**                                |
| `/content/studio`、`/content/:articleId`                                                      | 两步文章创作与任务恢复，按问题判定文章类型并可改（依赖后端 092 的接口），写完显示「发布前核对」；详情编辑、发布链接、追踪、Markdown 导出                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/team/overview`、`/team/metering`、`/team/settings`                                          | 团队汇总、订阅与积分用量、团队设置概览；`/team` 和旧 `/credits` 分别重定向至概览和计量中心                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/team/brands`、`/team/brands/:siteId`、`/team/brands/new`                                    | 品牌信息、竞品增改停用、品牌监控配置；新增品牌为独立页，不回首次引导                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/team/monitoring`                                                                            | 每个品牌单独配置（`?siteId=`，缺省打开当前品牌）：模型卡片选择「官方接口 / 手机 App × 快速 / 深度」，监测设置选一档通用频率（1天1次 / 3天1次 / 1周1次 三列，作用于全部已选项，含手机 App；每天只有一轮，两个渠道同一时刻），底部吸底按所选频率周期显示预计消耗。执行时刻取自后台「系统设置」（`GET /monitoring/round-times`），读取失败按默认时刻显示。                                                                                                                                             |
| `/subscription`、`/subscription/redeem`                                                       | API 套餐目录、用量、卡密兑换；额度与价格不在前端硬编码。卡片含体验版，停用套餐只在为当前套餐时显示；价格只显示 `pricing.monthlyPrice` 月付（未定价显示「价格待定」，季付 / 年付折扣字段不展示），依赖后端 081；卡片只显示套餐权益（上限、积分额度），不显示当前用量；额度行体验版红字、付费套餐绿字；大模型图标体验版只列国内大模型、付费套餐列全部（后端按租户剔除体验版的国外大模型，目录、监控配置与采集都不含，依赖同期 API / Worker 发布）；owner / admin 另显示「邀请好友」卡片，依赖后端 082 |
| `/account/security`                                                                           | 账号与安全：修改密码（当前 / 新 / 确认），成功后其他设备退出；谷歌账号卡片（绑定 / 解绑，没有密码时不能解绑）；只用谷歌注册、没有密码时改为「通过邮件设置密码」引导；只读视角下不可进入。依赖后端迁移 084 / 085                                                                                                                                                                                                                                                                                     |
| `/admin`、`/admin/plan-codes`                                                                 | 后台管理二级侧栏，默认进入兑换码管理。系统管理员生成、查询、作废兑换码；明文只在生成后展示                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/admin/plans` | 系统管理员修改启用中付费套餐的月付金额与每月积分额度（`PUT /api/v1/admin/plans/{code}`，写入审计）；改价格时带回原季付 / 年付折扣。新额度对之后开通的团队立即生效，已开通的从下个周期起生效。体验版的赠送积分不在此页修改。依赖后端迁移 081，不需要新的后端发布。2026-12-23 只在内存夹具上走查，未发布 |
| `/admin/audit-logs`                                                                           | 系统管理员查看后台写操作的审计记录（北京时间，按动作、目标、时间、操作人、团队筛选，筛选写入 URL；详情抽屉逐字段对比变更前后）。目标类型含「采集」（网页绑定批量操作与平台暂停，迁移 074）。依赖后端迁移 072                                                                                                                                                                                                                                                                                        |
| `/admin/users`                                                                                | 系统管理员查询、处置用户账号：按搜索词、状态、是否系统管理员筛选，「加载更多」翻页；详情抽屉展示会话、成员关系、登录频控、MCP 令牌数和最近一次重置请求。可以禁用 / 启用账号、踢下线、解除登录锁定、发送重置密码邮件、授予 / 撤销系统管理员，每项操作都先确认并写入审计。依赖后端迁移 073                                                                                                                                                                                                            |
| `/admin/login-providers`                                                                      | 系统管理员配置谷歌登录：开关、客户端 ID、密钥（只写不读，显示末 4 位）、回调地址（「填入当前站点」，站点不一致时警告），生效状态与每项来源（后台 / 配置文件）。依赖后端迁移 085                                                                                                                                                                                                                                                                                                                     |
| `/admin/system-settings`                                                                      | 系统管理员修改全平台设置：每日监控时刻（只有一个，默认 12:01），本地校验、确认框、`expectedUpdatedAt` 并发保护。依赖后端迁移 087                                                                                                                                                                                                                                                                                                                                                                    |
| `/admin/tenants`                                                                              | 系统管理员查询、处置租户：按搜索词、状态、套餐、到期状态、成员邮箱、App 渠道筛选，「加载更多」翻页；详情抽屉展示订阅与配额、积分、成员、旗下品牌、特性和冻结信息。可以冻结 / 恢复团队、调整成员角色、停用 / 恢复成员、加入成员，每项操作都先确认并写入审计；成员超出套餐上限时需要二次确认。后端没有迁移，审计依赖 072                                                                                                                                                                              |
| `/admin/sites`                                                                                | 系统管理员跨租户查看品牌目录：按品牌名或域名搜索，按租户、品牌状态、是否开启日常监控、近 24 小时是否有失败筛选；每行显示有效提问数、启用的采集目标数、监控状态、最近采集时间和今日 5 个检测数字（北京时间自然日）。只读                                                                                                                                                                                                                                                                             |
| `/admin/monitoring`、`/admin/monitoring/runs`、`/admin/monitoring/slots`                      | 系统管理员查看全平台任务监控（除页头「全局补采」外只读）：任务大盘（实时排队 / 执行 / 分析中每 15 秒刷新，窗口成功率与失败原因，按渠道折叠）、轮次列表、计划时隙（9 种执行结果、跳过原因、异常租户、逾期计划）。后端没有迁移；类型已按 OpenAPI 重新生成，本机真实后端核对过任务大盘                                                                                                                                                                                                                 |
| `/admin/citation-domains`                                                                     | 系统管理员审核每日识别的未分类引用域名：按状态与域名筛选，逐条通过（可改类别、站点粗类与规则域名）、批量按建议通过、驳回或退回重新识别；通过后写入全局来源域名字典，每项操作写入审计。依赖后端迁移 078                                                                                                                                                                                                                                                                                              |
| `/admin/devices`                                                                              | 后台管理的设备管理页。系统管理员生成授权码、管控终端与配额、查看模拟器状态与绑定。每 20 秒刷新，按可采集、异常、无法确认筛选。迁移 054 支持详细状态、活动与终端运行时长；旧版上报显示在线或掉线。页面有「终端与模拟器」「授权码记录」两个页签                                                                                                                                                                                                                                                       |
| `/admin/articles`、`/admin/articles/categories`、`/admin/articles/new`、`/admin/articles/:id` | 系统管理员管理官网文章与分类：列表按状态筛选；新建与编辑共用一页（所见即所得编辑、SEO/GEO 检查与大纲），保存草稿（Ctrl/⌘+S）、发布、下线、删除草稿，未保存离开前确认。线上页面为后端输出的 `/blog/{slug}`。                                                                                                                                                                                                                                                                                         |
| `/admin/models`                                                                               | 系统管理员配置每日监控的 12 个模型、管理 Cloro key 池，并维护通用模型、文章联网搜索（DeepSeek）与文章写作模型列表（最多 10 个，按优先级调用、失败自动回退；用于文章写作、结构提取与智能微调）。保存后重新加载监控配置即可看到可用性变化。Cloro 行在 key 池概览给出 `unavailableReason`（额度全部用完或 key 全部失效）时显示「不可用」和同一原因，监控配置表的国外模型行显示相同原因。                                                                                                               |

### 容易混淆的现役行为

- 2026-12-01 起页面只按品牌配置，没有团队默认配置选项和恢复跟随按钮（后端团队默认接口仍在，前端不再调用其保存 / 预估 / 恢复跟随）。只改品牌官方接口频率并保存会保留其已勾选的手机 App。底栏按所选频率的周期显示「约 X 积分/天」（3天1次为 /3天、1周1次为 /周），问号卡片只列官方接口与手机 App 各自的积分（同一周期），2026-12-02 起手机 App 按全部需求预估，设备产能不足的平台在卡片里提示「未采到的不扣积分」；余额缺口与阻断提示直接显示。
- 引导第 3/4 步用同步快速推荐接口（`useOnboardingSuggestions.ts`）；提问管理弹窗的 AI 推荐仍使用 `brand-research` 任务与轮询，两者不是同一流程。后端每个品牌同时只允许一个进行中的研究任务、每团队滚动 24 小时 20 次：弹窗发起新任务前先等上一个任务取消完成；收到 409 `RESEARCH_ALREADY_ACTIVE` 时按 `error.details.jobId` 接管已有任务继续轮询（可取消）；429 `RESEARCH_DAILY_LIMIT` 只展示服务端文案。
- `/team/monitoring` 由 `Team/Monitoring/useMonitoringConfigPage.ts` 管理配置对象（`?siteId=` 指定的品牌；没有时打开顶栏当前品牌，不在列表中取第一个）、未保存拦截与刷新；编辑器是 `Team/useBrandTargetsEditor.ts`，草稿仍是 `Team/monitoringMatrix.ts` 的矩阵，卡片与监测设置是 `Team/monitoringCards.ts` 的投影（2026-11-30 起不再有品牌弹窗）。409 读取最新配置并重置；品牌写入口排除 viewer。频率由 `Monitoring/useFrequencyMode.ts` 统一：加载时显示已选项中占多数的频率（并列取更高频）且不改草稿；已保存配置频率不一致时提示「保存后统一为所选频率」，之后任何修改或保存都统一为所选频率。页面没有状态条；选择器只给未开启监控的品牌加标签。后端契约见[团队监控说明](../Jogeoai.Api/docx/team-monitoring-config.md)与[品牌监控说明](../Jogeoai.Api/docx/brand-monitoring-config.md)。
- 内容列表只请求平台生成的文章（`buildListParams` 固定 `sourceKind=ai_generated`），按是否被引、平台、7/30/90 天区间、域名归属与标题筛选；默认引用次数倒序，当前排序高亮。表格无用户筛选、旧状态页签或发布日期列；右栏排行独立于表格筛选。行菜单可管理链接、追踪、标签、正文与归档，权限按角色和创建人约束。
- 信源管理（`src/views/Sources/`，接口 `src/api/sources.ts`，类型全部取自生成契约）：清单统计不限区间（全部历史），「最近被引」7 / 30 / 90 天只是行筛选；选了「引用平台」后行内次数、平台、最早 / 最近被引和分段计数都只计该平台，「未被引用」恒为 0；顶部「共 N 条 · 已被 AI 引用 N 条 · 命中率」不受任何筛选影响。翻页时 400 `INVALID_CURSOR` 自动从第一页重载，422 `SOURCE_LIST_TOO_LARGE`（有效信源超过 1 万条）显示专门提示。导入每次 1–200 行：文本每行「链接 | 标题 | 日期」，本地只拦空链接，链接与日期（后端接受 YYYY-MM-DD、YYYY/M/D、YYYY.M.D，不能晚于今天或早于 1990-01-01）由预览逐行判定，行号按后端 `index + 1` 显示；Excel 先在本地检查 .xlsx 与 2 MB，再上传 `parse-excel`（字段 `file`）得到行后走同一个预览；确认带 `Idempotency-Key`，409 `IMPORT_PREVIEW_STALE` / `IDEMPOTENCY_CONFLICT` 时自动重新预览并提示核对。「数据详情」复用内容详情的 `CitationEvidenceSheet`，按文章读取后只保留这条链接的回答。「移除信源」调用 `DELETE content/owned-urls/{urlHash}`。自有域名的增删带 `expectedVersion`，409 `CONFIG_VERSION_CONFLICT` 时重读列表；主域名只能改备注。筛选分段与 chip 组件 `ListFilterChip.vue` 已移到 `src/components/common/`，内容管理与信源管理共用。
- 概览的引用域名 Top5 显示类别简称，引用来源页按同一分类显示环形图、筛选和行标签。`ecommerce` 显示为「电商/B2B 平台」，简称「电商」。前端与支持 `website-category-v2` 的 API 同批发布，先在目标库执行引用网站类别迁移 056。审核确认的细分写入字典，依据不足的域名仍可显示「未分类」。旧快照提示规则变化时，点击「刷新域名来源」获取新快照。
- 内容页域名抽屉使用本地状态、不写分享 query；概览/引用来源页的域名抽屉支持 `domain` 分享。自有 URL 标记后重拉当前页并刷新内容列表，排行快照在抽屉关闭后刷新。统计必须保留各自的 `snapshotToken`。
- 口碑详情在口碑页展示；概览保留情感和综合健康度。回答记录保留下钻筛选和来源标签，不再显示旧情感徽标或「口碑判定」面板。
- Cloro 的六种引擎优先保存提供方的原文 `text`，该字段缺失或只有空白时保存 `markdown`。回答详情与复制按钮均取 `answer.originalText ?? answer.text`。旧记录有留存原文且与当时保存的正文不同时，详情会提供 `originalText`；`answer.text` 始终对应当时分析使用的正文。参考资料保留采集时的顺序和重复条目，历史统计沿用当时的分析结果。
- 2026-12-01 起后端回答记录列表不返回采集失败与未采集/已取消的检测。2026-12-12 起回答记录不再有「采集状态」筛选（顶部状态栏显示排队中、执行中、解析中），旧深链里的 `status` 被忽略。列表与详情只对 App 回答显示「App」徽标；「采集详情」只列模型类别和国内回答的采集方式（官方接口 / App），不显示接入方代码。详情页保留失败分支，夹具与后端一致。
- **App 回答长截图存证（2026-12-16，迁移 086；源码、定向测试与夹具走查完成（含 375 宽），「新标签页打开」只核对了 Blob 地址可读；2026-12-23 本机 3012 连生产接口核对了真实截图的加载与显示；未发布）**：采集成功的 App 回答详情在模型回答下方按 `screenshot.status` 显示：`stored` 显示「回答截图」区块并直接显示缩略图（按卡片宽度显示截图顶部；2026-12-23 用户要求，取代点击后才加载），打开回答即经请求库以 Blob 读取 `GET /sites/{siteId}/monitoring/records/{checkId}/screenshot`（`monitoringApi.recordScreenshot`，带租户或只读视角请求头，所以不用 `<img src>` 直连）；点击缩略图在弹窗里看完整大图，图片在限高容器内滚动，可切换「原始尺寸 / 适应宽度」（适应宽度只缩小不放大，窄长图不会被拉宽）、用 Blob URL「新标签页打开」，换回答或离开页面时取消请求并回收 Blob URL。`pending` 只显示「截图上传中或未上传」，`none` 或无该字段不显示。读图 404 显示「截图不存在或无权访问」，503 显示「截图服务暂不可用」，可重试。逻辑在 `ModelAnswer/screenshot.ts`，测试 `tests/answer-screenshot.test.ts`；冒烟夹具 `chk-app-01`（1080 × 2400）、`chk-app-02`（360 × 29800 窄长图）为 stored，`chk-app-03` pending，`chk-app-04` none，`chk-app-05` stored 但读图 404。
- 模型图标由 `ModelMark.vue` 使用本地 SVG/PNG，未知模型才回退首字；[来源记录](src/assets/model-logos/README.md)独立维护。站点图标走同源 API；回答正文中的安全 HTTPS 图片仍可能直连来源站点。

### 已知边界与待验证项

- 跨租户只读视角（2026-12-12）除定向测试和内存夹具外，只在本机真实后端走查过一次（从租户详情进入、11 个页面的读取、清单外读取被拒、退出与审计，本机 3001 → 5260 透传请求头）。没有核对：真实后端上带只读头的写请求被拒、57 个放行接口逐个的真实返回、从品牌目录进入时是否选中目标品牌（夹具里落到 `brand-a`）、续期与到期的真实表现、服务器网关是否透传 `X-Admin-View-Tenant-Id`。普通浏览器里的「新开标签页后原标签页的团队不变、关掉后重开回到自己的团队」和「拦截弹出窗口后点『在新标签页打开』」没有做（预览工具只能操作单个标签页）；到期后选「退出」和复制标签页后在副本里退出没有走查；可写成员在提问页只点了行内开关和分组菜单。打开期间表被回滚（503 弹「无法继续查看」）和结束请求返回 404 `ADMIN_VIEW_SESSION_NOT_FOUND` 只有单元测试。关闭只读标签页不结束服务端会话，审计里只有进入，会话 60 分钟后自动失效；从只读标签页「在新标签页打开链接」得到的是管理员自己的团队，以有没有横幅为准。提问页以外的页面没有逐个禁用写入口，漏掉的由后端 `ADMIN_VIEW_READ_ONLY` 兜底（点了报错）。
- 信源管理与「内容管理只列平台生成文章」（Trellis `12-18-source-management-frontend`）源码完成、未发布：接口类型已按带新接口的临时 API（5280）的 OpenAPI 重新生成，定向测试、构建与内存夹具通过；没有登录真实后端走查页面，真实导入、Excel 模板与解析、增删域名后的重算、大清单性能都未在页面上核对。发布顺序：迁移 089 → 同时发布 API / Worker → 前端。
- 提问页的可写判断收紧（2026-12-12）对真实 viewer 成员立即生效，只在 viewer 成员夹具（3011 / 5282）上走查过；冻结团队里的 viewer 成员因为改用 GET 读取，现在能看到监控状态（与「冻结期间读取照常」的口径一致）。

- 安卓网页采集的前端入口已于 2026-12-11 随后端下线（设备管理页「网页采集」页签、提问管理页「发起网页采集」、`/prompts/web-runs` 列表与详情、采集参数里的网页探测间隔）。2026-12-12 起回答详情也不再显示历史样本的「网页 · 安卓浏览器」与来源读取状态。下线后的页面只在内存夹具中走查，未连新版真实 API；发布顺序见后端 README「安卓网页采集下线」。
- 设置新密码页（2026-12-11）的真实端到端只到改密为止：用新密码重新登录、改密时吊销已有会话，以及真实浏览器里片段被清掉、成功提示与跳转，都只有夹具预览作证。
- 后台租户管理、品牌目录和团队冻结提示（2026-12-11）只在内存夹具中走查，没有连接真实后端：6 个接口的真实返回、真实冻结后租户侧的 403、审计留痕和大数据量下的列表速度都没有核对。`TENANT_PROTECTED` 与 `TENANT_STATUS_NOT_SWITCHABLE` 在界面上被预先拦下，只核对了说明文字和夹具接口返回；`MEMBER_NOT_FOUND` 和「没有变化」的提示只有单测。用户管理抽屉里团队的「已冻结」标记也只有单测（用户夹具里没有冻结的团队）。浏览器前进、后退不会重新打开或关闭抽屉；已在本页时再点侧栏的同一入口，筛选仍保留而地址栏里的条件被清掉。这两点与用户管理页一致。
- `/team/api-keys`、`/team/members`、`/team/logs` 保留占位路由，但当前团队侧栏只显示概览和配置共五项。MCP 令牌有生成接口类型，没有管理页。全局搜索、通知、帮助、品牌成员权限等仍为占位。
- 创作页右栏为只读预览；富文本编辑、图片插入、智能微调与 docx 导出未开放，编辑/发布/Markdown 导出进入文章详情。真实生文、计费、Worker 流程必须另做受控验收。
- 提问排名与团队行业排名没有展示真实数值；回答记录为游标分页，不支持跳页；新版后端按一个快照统一排序与计数，前端按服务端游标加载每一页。
- 旧 `promptsApi.import` 无调用方，其对象请求体与生成契约的行数组及请求头不一致；当前弹窗使用 `createBatch`。不要复用旧封装，接入前须单独修正并定向验证。
- `MonitoringBillingCard.vue` 与 `useMonitoringBilling.ts` 未挂载到内容页，相关计费测试仍在；不是当前可见功能，也不应仅凭未挂载就删除。
- 原记录中的真实 API 验收、未覆盖的 viewer 场景、网址识别与其他交互缺口均是历史证据，本次未重新登录逐页验证；详见[历史开发与验收记录](docs/frontend-history.md)。

## 目录与维护入口

- `src/api/`、`src/utils/request.ts`：业务请求与统一错误处理；生成契约在 `src/types/generated/api.ts`。
- `src/stores/`、`src/composables/`：会话、团队/品牌上下文、可取消资源与分页；偏好按用户及团队隔离。
- `src/router/routes.ts`：路由表与测试入口；`navigation.ts`、`teamNavigation.ts`、`adminNavigation.ts` 分别维护主导航、团队导航和后台管理导航。
- `src/components/ui/`：shadcn-vue 基础组件；`layout/` 为布局，`common/` 为共享业务展示，主题变量在 `src/styles/theme.css`；`src/blog/` 为后端文章页使用的独立样式入口。
- `src/views/`：业务页面与页面逻辑；`tests/`：定向测试和内存夹具。
- 原始重建规划位于 `../Jogeoai.Api/.trellis/tasks/archive/2026-12/10-15-frontend-rebuild`；后续任务按任务 ID 在同一任务目录或其 `archive/` 检索。
- README 只维护现役说明；原验收过程保存在 [frontend-history.md](docs/frontend-history.md)，用于查找历史测试范围、未验项与 Trellis 任务，不继续向首页堆叠增量流水账。

## 本次核对边界（2026-11-12）

- 已核对路由、启动配置、生成脚本、上述关键组件和规则路径；仅修改文档/规则，未运行代码测试、构建或类型重新生成。
- 只读探测：本机 `http://127.0.0.1:3000/` 返回 200 且包含 Vite 开发客户端；前端代理与 5260 API 的 `/api/v1/auth/me` 均对匿名请求返回 401 `AUTHENTICATION_REQUIRED`。未验证登录后的业务、生产部署或其他环境。
- 当前目录无 Git 元数据，不能确认分支、未提交差异、远端集成状态或构建产物对应版本。`dist/`、`node_modules/` 和现有测试/源码均保留；未删除文件、停服、改数据库或修改项目外文档及生成记忆。
