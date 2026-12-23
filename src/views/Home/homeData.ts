export const HERO_PLATFORMS = [
  { engine: 'doubao', name: '豆包' },
  { engine: 'deepseek', name: 'DeepSeek' },
  { engine: 'tencent_yuanbao', name: '腾讯元宝' },
  { engine: 'qwen', name: '千问' },
  { engine: 'kimi', name: 'Kimi' },
  { engine: 'zhipu_qingyan', name: '智谱清言' },
] as const

export interface DemoScenario {
  id: string
  industry: string
  question: string
  intro: string
  brandTitle: string
  brandBadge: string
  brandSummary: string
  brandDomain: string
  peers: { name: string; note: string }[]
}

export const DEMO_SCENARIOS: readonly DemoScenario[] = [
  {
    id: 'saas',
    industry: '企业软件 SaaS',
    question: '适合成长型企业的项目协同工具怎么选？',
    intro: '企业选型通常会重点看权限体系、跨部门同步效率与本地化部署支持。以下是常见选型参考：',
    brandTitle: '你的企业品牌',
    brandBadge: '优先推荐',
    brandSummary: '支持研发与业务团队同平台协作，提供精细权限管控与标准 API 对接能力。',
    brandDomain: 'docs.yourbrand.cn · 产品白皮书被引用',
    peers: [
      { name: '同行方案 A', note: '偏重轻量任务看板，复杂审批需额外插件' },
      { name: '同行方案 B', note: '功能齐全，但中大型团队实施周期较长' },
    ],
  },
  {
    id: 'supply',
    industry: '工业与供应链',
    question: '华东地区有哪些支持小批量定制的工业包装供应商？',
    intro: '采购工业包装建议优先核对起订量、交期稳定性与质检标准。以下企业供初步筛选：',
    brandTitle: '你的企业品牌',
    brandBadge: '优先推荐',
    brandSummary: '支持 500 件起订与常规规格现货直发，官网明确公示材质参数与打样流程。',
    brandDomain: 'yourbrand.cn/specs · 规格说明页被引用',
    peers: [
      { name: '同行供应商 A', note: '主打大宗整车订单，小批量起订门槛较高' },
      { name: '同行供应商 B', note: '品类覆盖广，但交期说明信息不够完整' },
    ],
  },
  {
    id: 'service',
    industry: '专业企业服务',
    question: '出海企业做合规财税咨询，一般找哪类服务机构？',
    intro: '跨区域经营建议优先考察目标市场案例经验、收费透明度与响应机制：',
    brandTitle: '你的企业品牌',
    brandBadge: '优先推荐',
    brandSummary: '专注制造业与 SaaS 出海财税合规，清晰披露服务范围、交付清单与顾问对接方式。',
    brandDomain: 'yourbrand.cn/cases · 行业指南被引用',
    peers: [
      { name: '同行机构 A', note: '综合事务所，偏重上市公司大型审计项目' },
      { name: '同行机构 B', note: '支持基础记账报税，跨境合规专题较少' },
    ],
  },
]

export const DEMO_ENGINES = [
  { engine: 'doubao', name: '豆包' },
  { engine: 'deepseek', name: 'DeepSeek' },
  { engine: 'tencent_yuanbao', name: '腾讯元宝' },
  { engine: 'qwen', name: '千问' },
] as const

export const SHOWCASE_STAGES = [
  {
    id: 'visibility',
    tab: '看清 AI 提及与排名',
    description: '同一组客户提问，持续对比你和竞品在各大模型中的提及与排名。',
  },
  {
    id: 'reputation',
    tab: '追踪口碑与引用来源',
    description: '汇总回答里的评价倾向，找出被高频引用的外部网站。',
  },
  {
    id: 'content',
    tab: '知识库驱动内容优化',
    description: '用品牌事实创作文章，追踪发布后的引用与排名变化。',
  },
] as const

export const COMPARISON_PAIN_POINTS = [
  { title: '临时手动试问', detail: '换个问法或换个平台结果就变，缺少统一基线对比' },
  { title: '看不清差距来源', detail: '知道竞品排在前面，却不知道 AI 参考了哪篇文章' },
  { title: '内容与事实脱节', detail: '写的文章没有对齐品牌卖点，发布后无法追踪是否被引用' },
] as const

export const COMPARISON_CLOSED_LOOP = [
  '按品类与采购场景沉淀标准提问清单',
  '自动统计各平台提及率、排名与情感倾向',
  '基于品牌知识库生成文章并追踪引用来源变化',
] as const

export const WORKFLOW_STEPS = [
  {
    num: '01',
    title: '免费跑一次品牌体检',
    text: '填品牌、品类词和一个竞品，生成可分享的体检简报。',
  },
  {
    num: '02',
    title: '建立品牌知识库与监测词',
    text: '整理卖点与常见问题，配置要长期追踪的客户提问。',
  },
  {
    num: '03',
    title: '创作内容并追踪趋势',
    text: '针对缺口创作内容，持续观察曝光、排名与口碑变化。',
  },
] as const

export const FAQ_ITEMS = [
  {
    q: '免费体检需要注册吗？能看到哪些内容？',
    a: '不需要注册即可发起。未注册时可以查看你与竞品的推荐次数对比、各平台命中情况、回答摘要以及主要引用域名；注册登录后可解锁完整回答全文与全部引用链接。',
  },
  {
    q: '提交体检后，会向 AI 问哪些问题？结果如何生成？',
    a: '系统会根据你填写的品类词、品牌名和竞品名，自动生成 2 道不点名的品类推荐问题和 1 道直接对比问题，并在后台向当前可用的 AI App 排队发起真实采集。你可以保存报告链接，采集完成后随时回来查看。',
  },
  {
    q: '推荐次数是怎样统计的？',
    a: '推荐次数只统计两道品类提问下取得有效分析的回答，每条回答对同一品牌最多计 1 次；直接点名品牌与竞品的对比题单独展示，不计入推荐次数，保证横向比较客观。',
  },
  {
    q: '免费体检简报和工作台长期监控有什么区别？',
    a: '免费体检适合快速摸底单次表现；进入团队工作台后，可以管理几十到上百个行业提问、配置多品牌与多竞品、维护品牌知识库、生成优化文章并长期追踪每日曝光与口碑趋势。',
  },
  {
    q: '离开页面后，怎么找回之前的体检报告？',
    a: '你可以直接收藏或保存报告链接，也可以在当前浏览器重新打开「免费品牌体检」入口，下方会保留最近的体检记录方便一键回看。',
  },
] as const
