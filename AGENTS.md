# Jogeo AI 前端约定（Jogeoai.web）

- 项目现状和启动入口见 README.md；历史验收见 `docs/frontend-history.md`，不作为当前部署或功能状态。后端位于相邻的 Jogeoai.Api，真实契约以当前 Controller、Domain 模型及运行中的接口文档为准。重建规划在 `../Jogeoai.Api/.trellis/tasks/archive/2026-12/10-15-frontend-rebuild`；后续任务按 ID 在该 tasks 目录或 archive 中检索。现役说明就地更新，不向 README 追加增量流水账。
- 技术栈：Vue 3 Composition API、TypeScript、Pinia、Vue Router、Tailwind CSS 4、shadcn-vue（reka-ui，lucide-vue-next 图标）、ECharts。不引入 Element Plus 或其他 UI 框架；UI 基础组件只放在 `src/components/ui/`，由 shadcn CLI 生成。
- 浏览器通过同源 `/api/v1` 和 HttpOnly Cookie 认证。不能把 `sessionToken` 写入浏览器存储；团队与品牌偏好按用户和团队隔离。
- 业务请求只能经过 `src/api/` 与 `src/utils/request.ts`。成功响应无 `data` 外壳，分页使用 `items` / `nextCursor`，分析翻页保留 `snapshotToken`。
- 切换团队或品牌必须清空旧数据并取消请求，忽略迟到响应；未加载、空数据、失败和数字零分别展示。
- `src/types/generated/api.ts` 由 `npm run api:generate` 生成，不手改。
- 业务页面和写入操作必须以真实接口为准。无后端支撑的入口只能做禁用/「即将上线」占位，不能使用假成功提示、虚构路径或把测试数据引入 `src/`。
- 设计方向见 `docs/prd-visual-refresh-olive.md`：白底浅灰背景、深橄榄绿主色（只用于主操作、选中态和「我的品牌」数据）、1px 浅边框圆角卡片、无渐变无重阴影；数字使用 `tabular-nums`。主题变量集中在 `src/style.css`，图表色值集中在 `src/components/charts/theme.ts`，其他文件不写十六进制色值（`src/utils/citationDomains.ts` 的引用来源类别色是已校验的身份色，保持原样），也不用 `indigo` / `violet` 等色板类代替主色；浅色选中底用 `bg-primary-soft`。字号只用 12 / 14 / 16 / 20 / 28（`text-figure`）/ 36px 六档，阅读文字不小于 12px；标签用 `src/components/common/tag.ts`，分类标签用中性色，颜色只表达状态；圆角：卡片 `rounded-xl`、控件 `rounded-lg`、标签 `rounded-sm`。只带断点列数的网格要同时写 `grid-cols-1`，否则窄屏会被内容撑宽。
- 只验证新增或修改功能及直接受影响行为，优先定向测试（`test:foundation`、`test:onboarding`、对应 `tests/*.test.ts`），构建验证为 `npm run build`；不默认运行全局套件，不运行后端测试或修改业务数据库。
- 路由表在 `src/router/routes.ts`，测试引用它而不是 `src/router/index.ts`（后者创建浏览器 history）。
