import type { RouteLocationNormalized, RouteRecordRaw } from 'vue-router'
declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    description?: string
    requiresAuth?: boolean
    requiresBrand?: boolean
    guestOnly?: boolean
    /** 注册回跳的公开报告在引导完成前也可读。 */
    allowDuringOnboarding?: boolean
    skipSession?: boolean
    /** 仅系统管理员（GET /auth/me 的 isSystemAdmin）；否则转无权限页。 */
    requiresSystemAdmin?: boolean
    group?: string
    /** 'team'：左侧主导航整体替换为团队管理二级侧栏（父路由声明，子路由由 vue-router 合并继承）。 */
    sidebar?: 'team' | 'admin'
    /** 页面级 Tab（父路由声明）：顶栏在标题右侧渲染，每个 Tab 对应一个子路由名。 */
    tabs?: readonly { name: string; title: string }[]
  }
}
// 占位视图：/onboarding、/overview（含 /overview/citations）、/prompts、/insights（可见度分析）、/reputation、/model-answer、/content、/knowledge、/team 已实现，其余页面后续阶段实现；路由名与 meta 键沿用旧工程。
const Placeholder = () => import('@/views/Placeholder.vue')
/** 文章管理的列表页 Tab（编辑页不显示）。 */
const ARTICLE_TABS = [
  { name: 'AdminArticles', title: '文章' },
  { name: 'AdminArticleCategories', title: '分类' },
] as const

/**
 * 旧产品子路由的重定向目标。显式给出空的 params / query / hash：对象形式的 redirect 默认沿用原地址的
 * 这三项，会把 productId 与旧查询带到 /knowledge。
 */
const KNOWLEDGE_HOME = { name: 'Knowledge', params: {}, query: {}, hash: '' } as const

/** 旧版品牌信息页的 `?tab=files|products` 已无对应页签：进入时去掉，其余查询（如 `dimension`）保留。 */
export function stripLegacyKnowledgeTab(to: RouteLocationNormalized) {
  if (!('tab' in to.query)) return true
  const query = { ...to.query }
  delete query.tab
  return { name: 'Knowledge', query, hash: to.hash, replace: true }
}
export const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'Home',
    component: () => import('@/views/Home/index.vue'),
    meta: { title: 'AI 搜索品牌可见度监测', guestOnly: true },
  },
  {
    path: '/free-check',
    name: 'FreeCheckEntry',
    component: () => import('@/views/FreeCheck/Entry.vue'),
    meta: { title: '免费品牌体检' },
  },
  {
    path: '/check/:token',
    name: 'FreeCheckReport',
    component: () => import('@/views/FreeCheck/Report.vue'),
    meta: { title: 'AI 搜索品牌可见度体检简报', allowDuringOnboarding: true },
  },
  {
    path: '/onboarding',
    name: 'Onboarding',
    component: () => import('@/views/Onboarding/index.vue'),
    meta: { title: '设置工作空间', requiresAuth: true },
  },
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/Login.vue'),
    meta: { title: '登录', guestOnly: true, skipSession: false },
  },
  {
    path: '/register',
    name: 'Register',
    component: () => import('@/views/Login.vue'),
    meta: { title: '注册', guestOnly: true },
  },
  {
    // 重置邮件里的链接 /reset-password#token=…（管理员发起或用户在 /forgot-password 自助申请）。不读会话、不走引导检查：已登录用户也能停留在此页。
    // 片段里的令牌由 guards.ts 最先注册的 captureResetToken 收进内存并从地址栏清掉。
    path: '/reset-password',
    name: 'ResetPassword',
    component: () => import('@/views/ResetPassword/index.vue'),
    meta: { title: '设置新密码', skipSession: true },
  },
  {
    // 忘记密码：申请重置邮件（免登录）。与 /reset-password 一样不读会话、不走引导检查，已登录用户也能停留在此页。
    // 登录页带来的邮箱放在 history state（{ email }），不进地址栏。
    path: '/forgot-password',
    name: 'ForgotPassword',
    component: () => import('@/views/ForgotPassword/index.vue'),
    meta: { title: '忘记密码', skipSession: true },
  },
  {
    // 跨租户只读视角的交接地址 /admin-view/enter#av=…（后台「只读查看」在新标签页打开）。片段由 guards.ts 的
    // captureAdminViewHandoff 收进本标签页的 sessionStorage 并转到概览；只有片段无效时才停在这个落地页。
    path: '/admin-view/enter',
    name: 'AdminViewEnter',
    component: () => import('@/views/AdminViewEnter.vue'),
    meta: {
      title: '只读查看',
      requiresAuth: true,
      requiresSystemAdmin: true,
      allowDuringOnboarding: true,
    },
  },
  {
    path: '/session-unavailable',
    name: 'SessionUnavailable',
    component: () => import('@/views/SessionUnavailable.vue'),
    meta: { title: '连接服务', skipSession: true },
  },
  {
    path: '/',
    component: () => import('@/components/layout/AppShell.vue'),
    meta: { requiresAuth: true },
    children: [
      {
        // 嵌套：引用来源页是概览的兄弟子路由，不进侧边栏；空路径子路由的激活规则让「概览」在该页仍保持高亮。
        path: 'overview',
        component: () => import('@/views/Overview/OverviewRoot.vue'),
        meta: { requiresAuth: true, requiresBrand: true, group: '品牌' },
        children: [
          {
            path: '',
            name: 'Overview',
            component: () => import('@/views/Overview/index.vue'),
            meta: {
              title: '概览',
              description: '一览品牌在大模型中的曝光、排名与趋势等核心监控指标',
            },
          },
          {
            path: 'citations',
            name: 'OverviewCitations',
            component: () => import('@/views/Overview/Citations/index.vue'),
            meta: {
              title: '引用来源',
              description: '所选时间与模型范围内，大模型回答引用的外部域名与文章排行',
            },
          },
        ],
      },
      {
        path: 'prompts',
        name: 'Prompts',
        component: () => import('@/views/Prompts/index.vue'),
        meta: {
          title: '用户提问管理',
          description: '管理用于监测的用户提问与分组',
          requiresAuth: true,
          requiresBrand: true,
          group: '品牌',
        },
      },
      {
        path: 'insights',
        name: 'Insights',
        component: () => import('@/views/Insights/index.vue'),
        meta: {
          title: '可见度分析',
          description: '各监测问题在每个 AI 平台上的曝光分与排名，点击格子查看当天的回答',
          requiresAuth: true,
          requiresBrand: true,
          group: '数据',
        },
      },
      {
        path: 'reputation',
        name: 'Reputation',
        component: () => import('@/views/Reputation/index.vue'),
        meta: {
          title: '品牌口碑',
          description: '查看 AI 回答对品牌的正面、中性与负面评价，定位口碑风险并下钻到原始回答',
          requiresAuth: true,
          requiresBrand: true,
          group: '数据',
        },
      },
      {
        path: 'model-answer',
        name: 'ModelAnswer',
        component: () => import('@/views/ModelAnswer/index.vue'),
        meta: {
          title: '回答记录',
          description: '查看各大模型对品牌相关提问的回答内容与引用详情',
          requiresAuth: true,
          requiresBrand: true,
          group: '数据',
        },
      },
      {
        // 品牌知识库（单页）。父记录不带组件，只用于收纳旧的产品子路由：旧链接 /knowledge/products/* 与
        // /knowledge?tab=files|products 一律回到 /knowledge（PRD §4.6），侧边栏「品牌信息」保持高亮。
        path: 'knowledge',
        meta: { requiresAuth: true, requiresBrand: true, group: '优化' },
        children: [
          {
            path: '',
            name: 'Knowledge',
            component: () => import('@/views/Knowledge/index.vue'),
            meta: {
              title: '品牌信息',
              description:
                '按维度维护品牌介绍、卖点、人群与常见问题，作为 AI 推荐监测问题和写稿的事实来源',
            },
            beforeEnter: stripLegacyKnowledgeTab,
          },
          { path: 'products/new', redirect: KNOWLEDGE_HOME },
          { path: 'products/:productId', redirect: KNOWLEDGE_HOME },
        ],
      },
      {
        // 嵌套：详情是列表的兄弟子路由，侧边栏「内容管理」在详情页仍保持高亮（空路径子路由的激活规则）。
        path: 'content',
        component: () => import('@/views/Content/ContentRoot.vue'),
        meta: { requiresAuth: true, requiresBrand: true, group: '优化' },
        children: [
          {
            path: '',
            name: 'Content',
            component: () => import('@/views/Content/index.vue'),
            meta: {
              title: '内容管理',
              description: '文章生成、发布、追踪可在此处全链路闭环，优化您的 GEO 分数',
            },
          },
          {
            // 文章创作（智能学习）两步页；静态 studio 必须排在 :articleId 之前。query：promptId / articleId / taskId。
            path: 'studio',
            name: 'ContentStudio',
            component: () => import('@/views/Content/studio/index.vue'),
            meta: { title: '文章创作' },
          },
          {
            path: ':articleId',
            name: 'ContentDetail',
            component: () => import('@/views/Content/detail/index.vue'),
            meta: { title: '内容管理' },
          },
        ],
      },
      {
        // 信源管理：被追踪的自有链接（含平台生成文章的发布链接）与自有域名；?tab=list|domains 与清单筛选写进 query。
        path: 'sources',
        name: 'Sources',
        component: () => import('@/views/Sources/index.vue'),
        meta: {
          title: '信源管理',
          description: '集中查看被 AI 引用的自有信源与自有域名',
          requiresAuth: true,
          requiresBrand: true,
          group: '优化',
        },
      },
      {
        // 嵌套：团队管理工作区。父记录声明 sidebar:'team' 与 requiresBrand:false，子路由只补标题与描述；
        // 空路径子路由承担 Team 路由名并重定向到团队视图。三个占位子路由复用 Placeholder。
        path: 'team',
        component: () => import('@/views/Team/TeamRoot.vue'),
        meta: {
          title: '团队管理',
          description: '团队级的管理工作区',
          requiresAuth: true,
          requiresBrand: false,
          group: '工作空间',
          sidebar: 'team',
        },
        children: [
          { path: '', name: 'Team', redirect: { name: 'TeamOverview' } },
          {
            path: 'overview',
            name: 'TeamOverview',
            component: () => import('@/views/Team/Overview/index.vue'),
            meta: {
              title: '团队视图',
              description: '汇总团队内各品牌的提问、文章与排名表现',
            },
          },
          {
            path: 'metering',
            name: 'TeamMetering',
            component: () => import('@/views/Team/Metering/index.vue'),
            meta: {
              title: '计量中心',
              description: '订阅状态、积分消耗与操作记录',
            },
          },
          {
            path: 'settings',
            name: 'TeamSettings',
            component: () => import('@/views/Team/Settings/index.vue'),
            meta: {
              title: '团队设置',
              description: '查看团队配置状态，快速进入各设置模块',
            },
          },
          {
            path: 'brands',
            name: 'TeamBrands',
            component: () => import('@/views/Team/Brands/index.vue'),
            meta: {
              title: '品牌管理',
              description: '管理团队品牌与竞品信息',
            },
          },
          {
            path: 'brands/new',
            name: 'TeamBrandCreate',
            component: () => import('@/views/Team/Brands/CreateBrand.vue'),
            meta: {
              title: '添加品牌',
              description: '填写品牌信息，可智能识别补全',
              requiresBrand: false,
            },
          },
          {
            path: 'brands/:siteId',
            name: 'TeamBrandDetail',
            component: () => import('@/views/Team/Brands/index.vue'),
            meta: {
              title: '品牌管理',
              description: '管理团队品牌与竞品信息',
            },
          },
          {
            path: 'monitoring',
            name: 'TeamMonitoring',
            component: () => import('@/views/Team/Monitoring/index.vue'),
            meta: {
              title: '大模型监控配置',
              description: '为团队默认或单个品牌配置监测模型、频率与积分预估',
            },
          },
          {
            path: 'api-keys',
            name: 'TeamApiKeys',
            component: Placeholder,
            meta: { title: 'OpenAPI Key' },
          },
          {
            path: 'members',
            name: 'TeamMembers',
            component: Placeholder,
            meta: { title: '成员&邀请' },
          },
          {
            path: 'logs',
            name: 'TeamLogs',
            component: Placeholder,
            meta: { title: '团队日志' },
          },
        ],
      },
      {
        path: 'subscription',
        name: 'Subscription',
        component: () => import('@/views/Subscription/index.vue'),
        meta: {
          title: '套餐与积分',
          description: '查看各套餐能力与上限、当前套餐与本周期额度使用情况',
          requiresAuth: true,
          requiresBrand: false,
          group: '工作空间',
        },
      },
      {
        path: 'subscription/redeem',
        name: 'SubscriptionRedeem',
        component: () => import('@/views/Subscription/Redeem.vue'),
        meta: {
          title: '卡密兑换',
          description: '输入卡密升级或续期当前团队的套餐',
          requiresAuth: true,
          requiresBrand: false,
          group: '工作空间',
        },
      },
      {
        path: 'admin',
        component: () => import('@/views/Admin/AdminRoot.vue'),
        meta: {
          title: '后台管理',
          requiresAuth: true,
          requiresBrand: false,
          requiresSystemAdmin: true,
          group: '工作空间',
          sidebar: 'admin',
        },
        children: [
          { path: '', name: 'Admin', redirect: { name: 'AdminPlanCodes' } },
          {
            path: 'plan-codes',
            name: 'AdminPlanCodes',
            component: () => import('@/views/Admin/PlanCodes/index.vue'),
            meta: { title: '兑换码管理', description: '系统管理员生成、查询与作废套餐卡密' },
          },
          {
            path: 'plans',
            name: 'AdminPlans',
            component: () => import('@/views/Admin/Plans/index.vue'),
            meta: { title: '套餐配置', description: '系统管理员修改付费套餐的金额与积分额度' },
          },
          {
            path: 'citation-domains',
            name: 'AdminCitationDomains',
            component: () => import('@/views/Admin/CitationDomains/index.vue'),
            meta: {
              title: '来源域名审核',
              description: '审核每日识别的未分类引用域名，通过后写入全局来源域名字典',
            },
          },
          {
            path: 'alerts',
            name: 'AdminSystemAlerts',
            component: () => import('@/views/Admin/SystemAlerts/index.vue'),
            meta: { title: '系统告警', description: '系统管理员查看并处理系统故障' },
          },
          {
            path: 'audit-logs',
            name: 'AdminAuditLogs',
            component: () => import('@/views/Admin/AuditLogs/index.vue'),
            meta: { title: '审计日志', description: '系统管理员查看后台写操作的留痕' },
          },
          {
            path: 'users',
            name: 'AdminUsers',
            component: () => import('@/views/Admin/Users/index.vue'),
            meta: { title: '用户管理', description: '系统管理员查询与处置用户账号' },
          },
          {
            path: 'login-providers',
            name: 'AdminLoginProviders',
            component: () => import('@/views/Admin/LoginProviders/index.vue'),
            meta: {
              title: '登录方式',
              description: '系统管理员配置谷歌登录的开关、客户端凭据与回调地址',
            },
          },
          {
            path: 'system-settings',
            name: 'AdminSystemSettings',
            component: () => import('@/views/Admin/SystemSettings/index.vue'),
            meta: {
              title: '系统设置',
              description: '系统管理员修改全平台设置：每日监控的轮次时刻',
            },
          },
          {
            path: 'tenants',
            name: 'AdminTenants',
            component: () => import('@/views/Admin/Tenants/index.vue'),
            meta: { title: '租户管理', description: '系统管理员查看租户、冻结团队与调整成员' },
          },
          {
            path: 'sites',
            name: 'AdminSites',
            component: () => import('@/views/Admin/Sites/index.vue'),
            meta: { title: '品牌目录', description: '系统管理员查看全部租户的品牌与今日检测' },
          },
          {
            path: 'devices',
            name: 'AdminDevices',
            component: () => import('@/views/Admin/Devices/index.vue'),
            meta: { title: '设备管理', description: '采集终端、模拟器状态与授权码' },
          },
          {
            // 模型配置按模块分 Tab：父路由是布局（统一加载、离开保护），子路由各管一个模块。
            path: 'models',
            component: () => import('@/views/Admin/ModelConfig/index.vue'),
            meta: {
              title: '模型配置',
              description: '管理每日监控采集模型与功能模型',
              tabs: [
                { name: 'AdminModelConfig', title: '总控' },
                { name: 'AdminModelDomestic', title: '国内大模型' },
                { name: 'AdminModelCloro', title: '国外大模型' },
                { name: 'AdminModelArticle', title: '文章写作' },
                { name: 'AdminModelFunctions', title: '功能模型' },
              ],
            },
            children: [
              {
                path: '',
                name: 'AdminModelConfig',
                component: () => import('@/views/Admin/ModelConfig/tabs/OverviewTab.vue'),
              },
              {
                path: 'domestic/:engine?',
                name: 'AdminModelDomestic',
                component: () => import('@/views/Admin/ModelConfig/tabs/DomesticTab.vue'),
              },
              {
                path: 'cloro',
                name: 'AdminModelCloro',
                component: () => import('@/views/Admin/ModelConfig/tabs/CloroTab.vue'),
              },
              {
                path: 'article',
                name: 'AdminModelArticle',
                component: () => import('@/views/Admin/ModelConfig/tabs/ArticleTab.vue'),
              },
              {
                path: 'functions',
                name: 'AdminModelFunctions',
                component: () => import('@/views/Admin/ModelConfig/tabs/FunctionsTab.vue'),
              },
            ],
          },
          {
            // 任务监控（只读）：父路由是外壳（顶部状态条、系统租户开关），三个子路由各是一个页签。
            path: 'monitoring',
            component: () => import('@/views/Admin/Monitoring/index.vue'),
            meta: {
              title: '任务监控',
              description: '全平台采集排队与执行、成功率与失败原因、轮次与计划时隙',
              tabs: [
                { name: 'AdminMonitoring', title: '任务大盘' },
                { name: 'AdminMonitoringRuns', title: '轮次' },
                { name: 'AdminMonitoringSlots', title: '计划时隙' },
              ],
            },
            children: [
              {
                path: '',
                name: 'AdminMonitoring',
                component: () => import('@/views/Admin/Monitoring/tabs/OverviewTab.vue'),
              },
              {
                path: 'runs',
                name: 'AdminMonitoringRuns',
                component: () => import('@/views/Admin/Monitoring/tabs/RunsTab.vue'),
              },
              {
                path: 'slots',
                name: 'AdminMonitoringSlots',
                component: () => import('@/views/Admin/Monitoring/tabs/SlotsTab.vue'),
              },
            ],
          },
          {
            // 官网文章（/blog 由后端输出）；编辑页挂在同一父路由下，侧栏「文章管理」保持选中。
            path: 'articles',
            component: () => import('@/views/Admin/AdminRoot.vue'),
            meta: { title: '文章管理' },
            children: [
              {
                path: '',
                name: 'AdminArticles',
                component: () => import('@/views/Admin/Articles/index.vue'),
                meta: {
                  title: '文章管理',
                  description: '维护官网 /blog 文章：草稿、发布与下线',
                  tabs: ARTICLE_TABS,
                },
              },
              {
                path: 'categories',
                name: 'AdminArticleCategories',
                component: () => import('@/views/Admin/Articles/Categories.vue'),
                meta: {
                  title: '文章分类',
                  description: '维护官网文章分类：名称、地址、排序与是否显示',
                  tabs: ARTICLE_TABS,
                },
              },
              {
                path: 'new',
                name: 'AdminArticleNew',
                component: () => import('@/views/Admin/Articles/Edit.vue'),
                meta: { title: '新建文章' },
              },
              {
                path: ':id',
                name: 'AdminArticleEdit',
                component: () => import('@/views/Admin/Articles/Edit.vue'),
                meta: { title: '编辑文章' },
              },
            ],
          },
          {
            // 公开行业品牌榜（/rankings 由后端输出）；榜单配置与一期详情挂在同一父路由下，侧栏「榜单管理」保持选中。
            path: 'rankings',
            component: () => import('@/views/Admin/AdminRoot.vue'),
            meta: { title: '榜单管理' },
            children: [
              {
                path: '',
                name: 'AdminRankings',
                component: () => import('@/views/Admin/Rankings/index.vue'),
                meta: {
                  title: '榜单管理',
                  description: '维护公开品牌榜的名单与问题集，确认并发布每一期',
                },
              },
              {
                path: ':rankingId',
                name: 'AdminRankingDetail',
                component: () => import('@/views/Admin/Rankings/Detail.vue'),
                meta: { title: '榜单管理' },
              },
              {
                path: ':rankingId/editions/:editionId',
                name: 'AdminRankingEdition',
                component: () => import('@/views/Admin/Rankings/Edition.vue'),
                meta: { title: '榜单一期' },
              },
            ],
          },
        ],
      },
      {
        // 账号与安全（修改密码）：只涉及本人账号，不要求品牌，引导未完成时也可进入；不在只读视角的路由清单内。
        path: 'account/security',
        name: 'AccountSecurity',
        component: () => import('@/views/Account/Security.vue'),
        meta: {
          title: '账号与安全',
          description: '查看登录账号并修改登录密码',
          requiresAuth: true,
          requiresBrand: false,
          allowDuringOnboarding: true,
        },
      },
      {
        path: 'forbidden',
        name: 'Forbidden',
        component: () => import('@/views/Forbidden.vue'),
        meta: { title: '无权限', requiresAuth: true },
      },
      {
        // 旧占位入口：积分与消耗记录统一由团队管理下的计量中心承载。
        path: 'credits',
        name: 'Credits',
        redirect: { name: 'TeamMetering' },
      },
      {
        path: ':pathMatch(.*)*',
        name: 'NotFound',
        component: () => import('@/views/NotFound.vue'),
        meta: { title: '页面不存在', requiresAuth: true },
      },
    ],
  },
]
