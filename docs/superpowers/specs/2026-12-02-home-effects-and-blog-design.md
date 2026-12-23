# 设计文档：官网首页特效与极简化 + 官网文章（SEO）规划

- 日期：2026-12-02
- 关联工程：`Jogeoai.web`（首页、文章管理后台）、`Jogeoai.Api`（文章数据、公开文章页 HTML 输出）
- 参照站点：https://getfoundup.com/
- 前置文档：[2026-12-02-home-and-auth-redesign-design.md](2026-12-02-home-and-auth-redesign-design.md)（首页结构、免费体检弹窗、登录注册已按该文档落地）。本文在其基础上补特效、精简文案，并新增文章系统规划；与之冲突处以本文为准。
- 分期：**P1 首页特效与极简化（本期开发）**；**P2 官网文章（本期只规划，后续开发）**。

---

## 1. 意图

1. **首页缺少「活」的感觉**：结构已对齐参照站，但全部是静态排版。参照站靠标题平台名轮换、Hero 鼠标水波、滚动钉住切换等动效建立第一印象，我们需要同等级别的动效。
2. **首页提示语偏多**：每个区块有徽标行、长副标题、按钮下的补充说明、示例切换提示等，读起来啰嗦。目标是极简：一个区块只留标题、最多一行副标题和一个动作。
3. **需要官网文章做获客**：文章的目的是被**百度和各家 AI 搜索**收录并带来访问。因此文章页必须让爬虫直接拿到含正文的 HTML。现有 SPA 做不到这一点：多数 AI 爬虫不执行 JS，百度执行 JS 也不稳定。文章由系统管理员在后台维护。

---

## 2. 目标、非目标与反目标

### 2.1 目标

- **G1**：首页实现第 5.3 节列出的动效，观感对齐参照站，色调统一为深橄榄绿体系。
- **G2**：首页文案按第 5.1 节的规则精简，删除第 5.2 节列出的提示语。
- **G3**：首页 `/` 打包时预渲染为静态 HTML，爬虫不执行 JS 也能读到全部文字。
- **G4**（P2）：后端直接输出 `/blog`、`/blog/{slug}`、`/sitemap.xml`、`/robots.txt`，文章页 HTML 完整可收录。
- **G5**（P2）：系统管理员在 `/admin/articles` 新建、编辑、发布、下线和删除文章。

### 2.2 非目标

- 不做中英文切换，不做多市场页面（参照站的 Markets、Knowledge、Guides 分栏都不做，文章只有一个栏目）。
- 不做评论、点赞、订阅、作者主页。
- 不改动已登录工作台页面。
- 不引入 Node 服务端渲染运行时（已在方案选型中否决）。
- 不做参照站的询盘弹窗（「Tell us about your business」）：没有后端接口，按 AGENTS.md 不能做假成功提交。

### 2.3 反目标（做到了也算失败）

- **动效让内容不可见**：初始隐藏必须由 JS 在运行时设置，不能写在 CSS 或预渲染 HTML 里。否则 JS 失败、爬虫抓取或用户开启「减少动态效果」时会出现空白区块。
- **动效拖慢首屏**：GSAP 和 WebGL 都必须在首屏渲染之后按需加载，不能阻塞首屏主标题出现。
- **违反视觉规范**：不用渐变、不用重阴影、不写十六进制色值（着色器颜色运行时从 CSS 变量读取），字号只用 12 / 14 / 16 / 20 / 28 / 36 六档。
- **文章页对爬虫是空壳**：如果在不执行 JS 的情况下 `curl /blog/{slug}` 拿不到标题和正文，P2 就算失败。
- **虚构内容**：首页「最新文章」区块只展示真实已发布的文章，没有文章时整块隐藏，不放示例文章。延续前置文档的禁词约束：不承诺等待时长，不放客户评价。

---

## 3. 约束

1. **视觉**：遵循 AGENTS.md 和 `docs/prd-visual-refresh-olive.md`。主色 `--primary`、浅选中底 `--primary-soft`、页面底色 `--background`，都定义在 `src/style.css`。现有 `src/views/Home/index.vue` 的 `.hero-surface` 用了 `radial-gradient`，违反「无渐变」，本次去掉，改由水波画布承担 Hero 背景。现有 Hero 标题的 `text-3xl` / `sm:text-5xl` 不在六档字号内，改为 28px / 36px。
2. **认证与接口**：浏览器业务请求只经过 `src/api/` 与 `src/utils/request.ts`。后端 `/api/v1` 默认要求会话，匿名入口需显式加 `[AllowAnonymous]`，并加入 `SessionAuthorizationEndpointTests` 的白名单。系统管理员校验沿用 `SystemAdministratorAccess.RequireAsync`（参考 `ModelVisibilityController`）。
3. **路由**：`/` 保持 `guestOnly`（已登录用户在客户端被重定向到 `/overview`）。预渲染 HTML 对所有人相同，重定向仍由客户端路由守卫完成。
4. **部署**：仓库里没有前端反向代理配置。P2 需要在生产反代上新增按路径转发规则（见 6.8），**需要运维确认**。
5. **数据库**：迁移按 `Jogeoai.Api/db/migrations` 顺序编号，当前最新是 `060`，文章表从 `061` 起（以开发时实际编号为准）。
6. **测试**：保留 `tests/home-free-check.test.ts:264` 和 `tests/auth-form.test.ts:49` 对时长承诺和客户评价的禁词断言。

---

## 4. 方案选型

### 4.1 文章页如何输出可收录的 HTML（已选 A）

| 方案 | 做法 | 优点 | 代价 |
| --- | --- | --- | --- |
| **A. 后端直接出页（已选）** | .NET 后端渲染 `/blog`、`/blog/{slug}`、`sitemap.xml`、`robots.txt`，反代把这几条路径转给后端，其余仍是 SPA | 发布即可收录；不新增运行时；页面最轻，对爬虫最友好 | 文章页的页头、页脚和排版要在后端模板里写一份，样式引用前端打包出的 CSS |
| B. Node SSR 服务 | Vite SSR 渲染首页和文章 | 同一套 Vue 组件 | 生产环境多一个常驻 Node 进程；请求层和 Cookie 会话需要改造成服务端可运行 |
| C. 发布时生成静态文件 | 后端发布时写出 HTML 文件，由 nginx 直接返回 | 与 A 效果相同 | 多一套文件生成、更新和删除的管理 |

**选 A 的原因**：文章页是纯阅读页，交互极少，后端模板的成本最低，运维也不新增进程。选型由用户确认。

### 4.2 首页 SEO（我的决定）

首页内容固定，打包时把 `/` 预渲染为**单独的** `dist/home.html`，`dist/index.html` 保持空壳 SPA 不变。反向代理只对 `/` 精确匹配返回 `home.html`，其余路径照旧回退到 `index.html`。浏览器加载后照常挂载 SPA，不需要任何服务端渲染运行时。

**为什么不直接写进 `index.html`**：SPA 回退会让 `/login`、`/overview`、`/check/:token` 都返回首页的正文、标题和 `canonical=/`，搜索引擎会把这些页面当成首页的重复页；已登录用户在被 `guestOnly` 重定向前也会先闪一下首页。因此 **P1 同样依赖反代新增一条 `/` 精确匹配规则**（见 6.8）。反代暂时改不了时，P1 仍可上线动效和精简部分，`home.html` 先不启用，首页 SEO 等反代就绪后再生效。

站点绝对地址（canonical、`og:url`、JSON-LD）通过构建时环境变量 `VITE_SITE_URL` 注入，后端使用同一个值作为配置项。

### 4.3 动效实现（我的决定）

- **GSAP 3 + ScrollTrigger**：负责滚动钉住、时间线编排和弹簧式切换。参照站用的就是它，GSAP 自 2025 年起全部插件免费商用。只在首页动态 `import()`，不进入工作台的打包产物。
- **手写 WebGL 片元着色器**：负责 Hero 水波，大约 150 行，不引入 three.js。
- **否决纯 CSS + IntersectionObserver 方案**：它能做淡入，但做不了滚动钉住、按滚动进度切换和弹簧宽度动画，达不到参照站的观感。

---

## 5. P1：首页设计

### 5.1 文案精简规则

- 每个区块只保留：**标题**（1 行）+ **副标题**（最多 1 行，可省略）+ **一个动作**（链接或按钮）。
- 示意卡片里的文字只保留让画面成立的最小数据（品牌名、数字、状态），去掉解释性句子。
- 删除所有「告诉用户可以怎么操作」的提示，例如「点击切换」「切换示例」「重播演示」。能点的东西靠悬停态表达。
- 导航只保留 `文章`（P2 上线后显示，之前隐藏）、`常见问题`、`登录`、主按钮 `免费体检`。

### 5.2 删除与合并清单

| 位置 | 处理 |
| --- | --- |
| Hero 顶部徽标「面向 B2B 企业的 AI 搜索品牌可见度平台」 | 删除 |
| Hero 主标题 | 保留两行：「让 AI 找到并推荐你的品牌」/「当客户询问 [平台]」 |
| Hero 副标题 | 缩为一句，不超过 24 个字，例如「持续追踪大模型如何提及、评价与引用你的品牌」 |
| Hero 平台图标列表（`支持的 AI App`） | 删除，与标题里的轮换重复 |
| Hero「登录工作台」次按钮 | 删除，页头已有登录入口 |
| Hero「查看上次体检」 | 保留，有记录时才显示，缩成一行小字链接 |
| `HeroDemo` 底部的行业切换栏和提示 | 删除切换提示文字，改为自动轮播（见 E5），点击标签仍可切换 |
| `FeatureShowcase` 每阶段的 2 句说明 | 每阶段只留 1 句 |
| `CapabilityGrid` 整个区块 | **删除**，内容与 `FeatureShowcase` 三阶段重复 |
| `WorkflowComparison` 的「切换创作闭环示例 / 切换监测视图示例」 | 删除切换按钮和提示，左右两栏都静态展示 |
| `HowItWorks` 每步说明 | 每步只留标题 + 1 句 |
| `FaqSection` 左侧引导语 | 删除，只留标题「常见问题」 |
| 导航锚点「能力演示 / 核心优势 / 使用流程」 | 删除 |

最终区块顺序：**Hero（含 HeroDemo）→ FeatureShowcase（滚动钉住）→ WorkflowComparison → HowItWorks → 最新文章（P2 上线后显示）→ FAQ → 收口 CTA → 页脚**。

### 5.3 动效清单

所有动效遵守统一的降级规则：
- `prefers-reduced-motion: reduce`：全部关闭，内容直接完整显示。
- 触屏（`pointer: coarse`）：关闭水波。
- 视口宽度 ≤ 600px：关闭滚动钉住，改为普通纵向排列和淡入。
- 页面不可见或区块离开视口时，暂停循环动画。
- `navigator.connection.saveData` 为真时，不加载 WebGL。

| 编号 | 名称 | 位置 | 行为 | 参数（实现可微调） |
| --- | --- | --- | --- | --- |
| E1 | 平台名轮换 | Hero 标题第 2 行的平台胶囊 | 每 3s 切到下一个平台：旧图标缩小、旋转并淡出；新图标从 0.4 倍弹到 1.2 倍再回 1，同时带 ±16° 回摆；旧文字上移 12px 淡出，新文字用 `clip-path` 从左到右擦出；胶囊宽度用弹簧过渡到新文字宽度。点击胶囊立即切换。 | 间隔 3s；图标 0.6s；文字擦出 0.5s；宽度弹簧约 0.24s、轻微回弹 |
| E2 | Hero 鼠标水波 | Hero 背景整块 | 全屏 WebGL 画布，底图为运行时绘制的细点阵（颜色取 `--border`）。鼠标移动留下最多 18 个「水滴」，每个水滴让底图产生位移和环形波纹，约 1.5s 衰减；波峰处叠加极淡的 `--primary` 色（不超过 12%）。WebGL 不可用时只显示静态点阵。 | 水滴上限 18；寿命 1.5s；低功耗上下文，不开抗锯齿 |
| E3 | 滚动钉住切换 | `FeatureShowcase` | 桌面端区块进入视口顶部 128px 处时钉住，继续滚动约 1.5 屏（至少 1200px）。按滚动进度依次激活三个阶段：左侧阶段标题高亮并展开那 1 句说明，右侧示意卡片里的元素依次上浮淡入（约 0.55s，交错 0.09–0.16s），连接线用 `clip-path` 从左到右画出。点击阶段标题会把页面滚到对应进度。 | 钉住长度 `max(1.5 × 视口高, 1200px)` |
| E4 | 区块进场 | `WorkflowComparison`、`HowItWorks`、最新文章、FAQ、收口 CTA | 区块进入视口 15% 时，标题和卡片上移 18px 淡入，卡片之间交错约 0.1s。只播放一次。 | `power3.out`，0.65s |
| E5 | 演示对话打字 | `HeroDemo` | 当前标签的用户提问逐字出现；AI 回答先显示 2–3 条骨架闪烁条约 0.8s，再淡入回答和「你的品牌」卡片。播完停 4s 后自动切到下一个标签，鼠标悬停时暂停。 | 打字每字约 40ms |
| E6 | 步骤连线与数字 | `HowItWorks` | 进场时 01→02→03 之间的连线依次画出，步骤编号依次淡入。 | 连线每段 0.35s |

**实现要求**：
- 动效代码集中在 `src/views/Home/motion/`（目录名由实现者决定），每个效果导出 `setup(el) → dispose()`，在组件 `onMounted` / `onBeforeUnmount` 时调用，路由离开时全部销毁。
- 着色器和 GSAP 用到的颜色一律在运行时通过 `getComputedStyle(document.documentElement)` 读取 CSS 变量，不在 JS 里写颜色值。
- 预渲染 HTML 中所有内容默认可见。E3 和 E4 的初始隐藏在 JS 执行时设置。

### 5.4 首页 SEO 与 meta

- 打包后的 `/` HTML 里包含 Hero、各区块标题、副标题和 FAQ 的问答全文。
- `<title>`：`AI 搜索品牌可见度监测 · Jogeo AI`，与路由 `meta.title` 一致，挂载后标题不变；补充 `description`、`canonical`、Open Graph 标签。
- FAQ 输出 `FAQPage` 类型的 JSON-LD。

---

## 6. P2：官网文章（规划，后续开发）

### 6.1 页面与地址

| 地址 | 由谁输出 | 内容 |
| --- | --- | --- |
| `/blog` | 后端 HTML | 已发布文章列表，按发布时间倒序，每页 12 篇，用 `?page=2` 翻页。每项显示标题、摘要、发布日期、封面（可选） |
| `/blog/{slug}` | 后端 HTML | 文章详情：标题、发布日期、更新日期、正文、底部「免费体检」CTA，再加 3 篇最近文章 |
| `/sitemap.xml` | 后端 | 包含 `/`、`/blog`、全部已发布文章，带 `lastmod` |
| `/robots.txt` | 后端 | 允许抓取，指向 sitemap，禁止 `/api/`、`/admin`、`/check/` |
| `/admin/articles`、`/admin/articles/new`、`/admin/articles/:id` | SPA | 文章管理（6.6 节） |

- slug 只允许小写字母、数字和连字符，3–80 个字符，全局唯一。中文标题由管理员手动填写拼音或英文 slug。
- 不存在或未发布的 slug 返回 **404 页**（后端 HTML，状态码 404），不能返回 200 空页。

### 6.2 文章页 HTML 要求

- 一篇文章一个 `<h1>`，正文为语义化 HTML（`h2` / `h3` / `p` / `ul` / `table` / `img`）。
- `<head>` 包含：`title`（SEO 标题，没填则用文章标题，后缀「 - Jogeo AI」）、`meta description`（SEO 描述，没填则用摘要）、`link rel=canonical`（绝对地址）、Open Graph 标签，以及 `Article` + `BreadcrumbList` 两段 JSON-LD（含 `datePublished` / `dateModified`）。
- 图片带 `alt`、宽高，使用懒加载。
- 页面不依赖 JS 即可完整阅读。页头只放 Logo（链接到 `/`）、`文章`、`登录`、`免费体检`（链接到 `/free-check`），页脚与首页一致。
- 响应头带 `Cache-Control`，例如 `public, max-age=300`。文章更新后最多 5 分钟生效。

### 6.3 文章页样式

- 前端新增一个独立 CSS 入口，例如 `src/blog/blog.css`，使用 Tailwind 和 `src/style.css` 的设计令牌，打包为固定文件名或带版本参数的 `blog.css`，由后端模板引用。
- 排版规则：正文 16px、行宽 ≤ 720px、标题 20 / 28 / 36px、白底、1px 浅边框；遵循视觉规范，不写十六进制色值。
- 后端模板只写 HTML 结构和类名，不写内联样式。

### 6.4 数据模型（`blog_articles`）

| 字段 | 说明 |
| --- | --- |
| `id` | 主键 |
| `slug` | 唯一。**发布后不可修改**（我的决定：避免旧地址失效，也省掉 301 映射表；需要改地址时下线后新建） |
| `title` | 标题，≤ 80 字 |
| `summary` | 摘要，≤ 160 字，用于列表和默认 description |
| `seo_title` / `seo_description` | 可选，留空时回退到标题和摘要 |
| `cover_image_url` | 可选 |
| `body_markdown` | 正文 Markdown 原文 |
| `body_html` | 保存时由后端渲染并做白名单清洗，页面直接输出该字段 |
| `status` | `draft` / `published` / `unpublished` |
| `published_at` / `updated_at` / `created_at` | `published_at` 在首次发布时写入，再次发布不变 |
| `created_by` / `updated_by` | 系统管理员用户 ID |

- 物理删除只允许删除草稿；已发布的文章只能下线，下线后 `/blog/{slug}` 返回 404。是否改为 410 由实现者决定。

### 6.5 接口

**系统管理员**（`/api/v1/admin/blog-articles`，未登录返回 401，非管理员返回 403）：
- `GET` 列表：按状态筛选，按更新时间倒序，用 `items` / `nextCursor` 分页
- `GET /{id}`、`POST`（新建草稿）、`PUT /{id}`（保存）
- `POST /{id}/publish`、`POST /{id}/unpublish`、`DELETE /{id}`（仅草稿）
- `POST /images`：上传正文图片和封面。校验规则沿用 `ContentImagesController`：仅 PNG/JPEG/WebP/GIF，按文件头识别，最大 5 MB。存在平台对象存储的独立前缀（例如 `blog/`）中，与租户内容图片隔离。返回地址为 **`/blog/images/{imageId}.{ext}`**（我的决定）：由后端匿名读取并输出，带 `Cache-Control: public, max-age=31536000, immutable`。这样图片落在已转发给后端的 `/blog/*` 路径下，爬虫可抓取，不受 `robots.txt` 中 `Disallow: /api/` 的影响，也不需要把 MinIO 对公网开放

**匿名公开**：
- `GET /api/v1/public/blog-articles?limit=3`：首页「最新文章」区块使用，只返回已发布文章的标题、摘要、slug、发布日期和封面
- HTML 路由（`/blog`、`/blog/{slug}`、`/sitemap.xml`、`/robots.txt`）不在 `/api/v1` 下，需要从 `RequireJogeoaiSession` 中排除

写完接口后运行 `npm run api:generate` 更新前端类型。

### 6.6 管理后台（`/admin/articles`）

- 挂在现有 `/admin` 侧栏，与「兑换码管理」「设备管理」「模型配置」并列，路由 `meta.requiresSystemAdmin`。
- **列表页**：标题、状态标签（中性色，已发布用主色）、slug、发布时间、更新时间；按状态筛选；顶部「新建文章」。
- **编辑页**：左侧 Markdown 编辑区，右侧实时预览；评估复用 `src/views/Content/detail/components/ArticleEditor.vue`，它和站点内容耦合较深时就另写一个轻量版本，前端预览用已有的 `marked`。字段包括标题、slug（发布后只读）、摘要、封面、SEO 标题和描述（可折叠，默认收起）。操作有「保存草稿」「发布」「下线」「删除（仅草稿）」「查看线上页面」（仅已发布时可用）。
- 离开有未保存内容的页面时给出确认。
- 首页「最新文章」区块：调用公开接口；加载中显示骨架，失败或返回空列表时整块隐藏。

### 6.7 收录加速（可选，建议做）

- 发布或更新时调用**百度普通收录 API 推送**。需要在百度搜索资源平台验证站点并拿到 token，通过配置注入；未配置时跳过。
- 同时推送 IndexNow（Bing 及接入它的 AI 搜索）。
- 推送失败只记录日志，不影响发布结果。

### 6.8 反向代理规则（需运维确认）

```
/blog、/blog/*（含 /blog/images/*）、/sitemap.xml、/robots.txt  → 后端（P2）
/api/*、/internal/collector/app/*                              → 后端（已有）
/（精确匹配）                                                    → dist/home.html（P1）
其他                                                             → dist/index.html 回退（已有）
```

开发环境在 `vite.config.ts` 的代理里补上前四条路径。

---

## 7. 验收标准

**P1**
- 桌面 Chrome 下 E1–E6 全部可见并符合 5.3 节描述；开启「减少动态效果」后无动画且内容完整；375px 宽度下没有钉住、没有水波、没有横向滚动条。
- 禁用 JS 访问 `/`，能看到 Hero 主标题、各区块标题和 FAQ 全文。
- 5.2 节清单中标为删除的文案全部消失；`CapabilityGrid` 不再渲染。
- 首页没有渐变；Hero 标题字号为 28 / 36px。
- `npm run build` 通过；`tests/home-free-check.test.ts` 通过，并按新结构更新。

**P2**
- 用 `curl` 访问 `/blog/{slug}`（不执行 JS），能拿到 `<h1>`、正文、canonical 和 JSON-LD。
- 草稿和下线文章在 `/blog`、`/sitemap.xml`、公开接口中都不出现，直接访问返回 404。
- 非系统管理员访问 `/admin/articles` 进入无权限页，调用管理接口返回 403。
- 发布文章后，`/blog`、`/sitemap.xml` 和首页「最新文章」在缓存时间内都出现该文章。

---

## 8. 留给实现者的决定

1. 首页预渲染的具体手段（构建脚本中用 `@vue/server-renderer` 渲染 Home，或用无头浏览器截取 HTML），前提是产物满足 5.4 节。
2. 动效时长、缓动、交错间隔的微调；E2 点阵的密度和波纹强度，以「看得出、不抢内容」为准。
3. 后端模板技术（Razor Pages / Razor 视图 / 字符串模板），以及 Markdown 渲染和 HTML 清洗库（例如 Markdig + HtmlSanitizer）。
4. `blog.css` 的打包方式，以及后端如何获取它的地址（固定文件名 + 版本参数，或读取构建清单）。
5. 首页 `<title>` 和 description 的最终文案；Hero 副标题的具体措辞。

## 9. 部署与域名（已确认）

1. **反向代理**：生产环境使用 Ubuntu 服务器上的 nginx，可以按 6.8 节添加转发规则（用户确认）。部署计划在网站完善后进行，因此 P1、P2 都按 nginx 规则设计，开发期在 `vite.config.ts` 的代理里模拟同样的路径分流。
2. **正式域名**：`jogeoai.com`（用户确认）。`https://jogeoai.com` 是唯一的 canonical 地址，`www.jogeoai.com` 和 `http://` 一律 301 跳转过去（我的决定）。`VITE_SITE_URL` 和后端配置项都取 `https://jogeoai.com`。
3. **仍待处理**：百度搜索资源平台的站点验证和推送 token，等部署上线后再申请，仅在做 6.7 节时需要；未配置时自动跳过推送。

nginx 规则示意（实际以部署时为准）：

```nginx
server {
  listen 443 ssl;
  server_name jogeoai.com;
  root /var/www/jogeoai/dist;

  location = / { try_files /home.html =404; }
  location ~ ^/(blog(/.*)?|sitemap\.xml|robots\.txt)$ { proxy_pass http://127.0.0.1:5260; }
  location /api/ { proxy_pass http://127.0.0.1:5260; }
  location /internal/collector/app/ { proxy_pass http://127.0.0.1:5260; }
  location / { try_files $uri $uri/ /index.html; }
}
server { listen 80; server_name jogeoai.com www.jogeoai.com; return 301 https://jogeoai.com$request_uri; }
server { listen 443 ssl; server_name www.jogeoai.com; return 301 https://jogeoai.com$request_uri; }
```
