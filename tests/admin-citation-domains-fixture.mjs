// 后台「来源域名审核」浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载；数据为测试夹具，不连接业务库。
// 契约按 Jogeoai.Api 的 AdminCitationDomainCandidatesController / CitationDomainCandidateModels.cs（2026-12-12，迁移 078）复刻，
// 前缀 /admin/citation-domain-candidates，7 个接口：
//   GET  /overview              各状态数量与最近一次运行
//   GET  /?status&q&cursor&limit 列表（引用数降序、域名升序）
//   GET  /{domain}              单个候选
//   POST /{domain}/approve      通过（expectedVersion，可选 ruleDomain / includeSubdomains / websiteCategory / siteType）
//   POST /batch-approve         批量通过 { items: [{ domain, expectedVersion }] }
//   POST /{domain}/reject       驳回（expectedVersion，可选 reason）
//   POST /{domain}/requeue      退回待识别（expectedVersion）
// 权限先于一切（非管理员 403 ADMIN_REQUIRED），需要 SUBSCRIPTION_FIXTURE_ADMIN=1。版本不一致 409 CITATION_DOMAIN_VERSION_CONFLICT；
// 状态不允许 409 CITATION_DOMAIN_INVALID_STATE。规则域名校验只做「本域名或上级域名」，其余校验以后端为准。
// 环境变量：CITATION_DOMAINS_FIXTURE_FAIL=schema 全部接口 503 CITATION_DOMAIN_CANDIDATE_SCHEMA_NOT_MIGRATED。

const PREFIX = '/admin/citation-domain-candidates'
const failSchema = process.env.CITATION_DOMAINS_FIXTURE_FAIL === 'schema'
const fail = (status, code, message) => ({ status, body: { error: { code, message } } })
const ok = (body) => ({ status: 200, body })
const now = () => new Date().toISOString()
const seen = '2026-12-12T19:00:00.000Z'
const classified = '2026-12-12T19:04:00.000Z'

const SITE_TYPES = {
  corporate: 'brand_site',
  ecommerce: 'ecommerce_b2b',
  news_media: 'media_platform',
  community_forum: 'media_platform',
  reference: 'media_platform',
  blog_personal: 'media_platform',
  video: 'media_platform',
  social_media: 'media_platform',
}
const siteType = (category) => SITE_TYPES[category] ?? 'other'

function candidate(domain, answers, status, suggestion, evidence, extra = {}) {
  return {
    domain,
    status,
    citationAnswers: answers,
    firstSeenAt: seen,
    lastSeenAt: seen,
    attempts: suggestion ? 1 : (extra.attempts ?? 0),
    lastErrorCode: extra.lastErrorCode ?? null,
    existingRuleDomain: extra.existingRuleDomain ?? null,
    suggestion: suggestion
      ? {
          ruleDomain: suggestion.ruleDomain ?? domain,
          includeSubdomains: suggestion.includeSubdomains ?? true,
          siteType: siteType(suggestion.category),
          websiteCategory: suggestion.category,
          confidence: suggestion.confidence,
          reason: suggestion.reason,
          model: 'gpt-fixture',
          classifiedAt: classified,
        }
      : null,
    evidence: {
      pageTitle: null,
      pageExcerpt: null,
      fetchErrorCode: null,
      citedTitles: [],
      ...evidence,
    },
    review: extra.review ?? null,
    version: extra.version ?? 2,
    updatedAt: classified,
  }
}

const rows = [
  candidate(
    'mono.ipros.com',
    12,
    'pending_review',
    {
      category: 'ecommerce',
      ruleDomain: 'ipros.com',
      confidence: 0.88,
      reason: '日本制造业产品信息与采购平台',
    },
    {
      pageTitle: '製造業向け情報検索サイト イプロスものづくり',
      citedTitles: ['超声波测厚仪 选型指南'],
    },
  ),
  candidate(
    'insize.cn',
    7,
    'pending_review',
    { category: 'corporate', confidence: 0.95, reason: '测量工具厂商英示测量的官网' },
    { pageTitle: 'INSIZE 英示测量 | 专业测量领域一站式解决方案提供商' },
  ),
  candidate(
    'bozhou.cn',
    6,
    'pending_review',
    { category: 'news_media', confidence: 0.42, reason: '首页无法读取，只能从被引用标题判断' },
    { fetchErrorCode: 'SOURCE_DNS_FAILED', citedTitles: ['亳州中药材市场行情周报'] },
  ),
  candidate(
    'vis350.cn',
    6,
    'pending_review',
    { category: 'corporate', confidence: 0.9, reason: 'WÖHLER 工业视频内窥镜产品站' },
    { pageTitle: 'WÖHLER VIS 工业视频内窥镜系列 | 管道检测与生命搜索视觉辅助' },
  ),
  candidate(
    'news.qq.com',
    5,
    'pending_review',
    { category: 'news_media', confidence: 0.97, reason: '腾讯网新闻频道' },
    { pageTitle: '腾讯网-要闻' },
  ),
  candidate(
    'm.100lbj.com',
    4,
    'pending_review',
    {
      category: 'ecommerce',
      ruleDomain: '100lbj.com',
      confidence: 0.86,
      reason: '零部件行业 B2B 平台',
    },
    { pageTitle: '百分零部件网-零部件产品-零部件商城-零部件行业B2B平台' },
  ),
  candidate(
    'tbc.yiwugo.com',
    4,
    'pending_review',
    {
      category: 'ecommerce',
      ruleDomain: 'yiwugo.com',
      confidence: 0.83,
      reason: '义乌小商品批发平台的子站',
    },
    { pageTitle: '义乌购' },
  ),
  candidate(
    'china-mcc.com',
    4,
    'unresolved',
    null,
    { fetchErrorCode: 'SOURCE_UNREADABLE' },
    { attempts: 3, lastErrorCode: 'NO_EVIDENCE' },
  ),
  candidate(
    'a.pending-media.cn',
    3,
    'pending_review',
    {
      category: 'reference',
      ruleDomain: 'pending-media.cn',
      confidence: 0.7,
      reason: '行业资料库',
    },
    { pageTitle: '行业资料库' },
    { existingRuleDomain: 'pending-media.cn' },
  ),
  candidate('aztc.in', 3, 'queued', null, {}, { version: 1 }),
  candidate(
    'lilai17.com',
    5,
    'approved',
    null,
    { pageTitle: '大连利莱仪器有限公司' },
    {
      review: {
        reviewedAt: '2026-12-12T06:00:00Z',
        reviewerUserId: 'user-qa',
        reviewerName: '夹具管理员',
        note: null,
        ruleDomain: 'lilai17.com',
        websiteCategory: 'corporate',
        supersededBy: null,
      },
    },
  ),
]
const lastRun = {
  runDate: '2026-12-13',
  status: 'completed',
  startedAt: '2026-12-12T19:00:00Z',
  finishedAt: '2026-12-12T19:06:00Z',
  providerConfigured: true,
  discovered: 14,
  newlyQueued: 11,
  superseded: 0,
  classified: 8,
  failed: 1,
  unresolved: 1,
  errorCode: null,
}
const STATUSES = ['queued', 'pending_review', 'unresolved', 'approved', 'rejected', 'superseded']
const OPEN = ['queued', 'pending_review', 'unresolved']

const encode = (row) => Buffer.from(`${row.citationAnswers}|${row.domain}`).toString('base64url')
const sorted = () =>
  [...rows].sort(
    (a, b) => b.citationAnswers - a.citationAnswers || a.domain.localeCompare(b.domain),
  )
const find = (domain) => rows.find((row) => row.domain === decodeURIComponent(domain).toLowerCase())

function approveRow(row, body, actor) {
  if (!OPEN.includes(row.status))
    return fail(
      409,
      'CITATION_DOMAIN_INVALID_STATE',
      `${row.domain} 不是待识别、待审核或无法识别状态，不能通过。`,
    )
  const category = body.websiteCategory ?? row.suggestion?.websiteCategory
  if (!category)
    return fail(400, 'CITATION_DOMAIN_INVALID_INPUT', '该域名没有模型建议，请选择类别。')
  const ruleDomain =
    row.existingRuleDomain ?? body.ruleDomain ?? row.suggestion?.ruleDomain ?? row.domain
  const include = body.includeSubdomains ?? row.suggestion?.includeSubdomains ?? true
  if (ruleDomain !== row.domain && !row.domain.endsWith(`.${ruleDomain}`))
    return fail(400, 'CITATION_DOMAIN_INVALID_INPUT', '规则域名必须是该域名本身或它的上级域名。')
  Object.assign(row, {
    status: 'approved',
    version: row.version + 1,
    updatedAt: now(),
    review: {
      reviewedAt: now(),
      reviewerUserId: actor,
      reviewerName: '夹具管理员',
      note: null,
      ruleDomain,
      websiteCategory: category,
      supersededBy: null,
    },
  })
  for (const other of rows)
    if (
      other !== row &&
      OPEN.includes(other.status) &&
      include &&
      other.domain.endsWith(`.${ruleDomain}`)
    )
      Object.assign(other, {
        status: 'superseded',
        version: other.version + 1,
        review: { reviewedAt: now(), supersededBy: ruleDomain },
      })
  return null
}

export function handleAdminCitationDomains(method, path, url, body, context) {
  if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return null
  if (!context.isAdmin) return fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')
  if (failSchema)
    return fail(
      503,
      'CITATION_DOMAIN_CANDIDATE_SCHEMA_NOT_MIGRATED',
      '未分类域名审核尚未部署（缺少迁移 078）。',
    )
  const rest = path.slice(PREFIX.length)

  if (rest === '/overview' && method === 'GET')
    return ok({
      counts: STATUSES.map((status) => ({
        status,
        count: rows.filter((row) => row.status === status).length,
      })),
      lastRun,
    })
  if (rest === '' && method === 'GET') {
    const status = url.searchParams.get('status')
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
    const limit = Number(url.searchParams.get('limit') ?? 50)
    const cursor = url.searchParams.get('cursor')
    let list = sorted().filter(
      (row) => (!status || row.status === status) && (!q || row.domain.includes(q)),
    )
    if (cursor) {
      const index = list.findIndex((row) => encode(row) === cursor)
      if (index < 0) return fail(400, 'INVALID_CURSOR', '游标无效。')
      list = list.slice(index + 1)
    }
    const items = list.slice(0, limit)
    return ok({ items, nextCursor: list.length > limit ? encode(items.at(-1)) : null })
  }
  if (rest === '/batch-approve' && method === 'POST') {
    const items = body.items ?? []
    if (!items.length || items.length > 100)
      return fail(400, 'CITATION_DOMAIN_INVALID_INPUT', '一次批量通过 1–100 条。')
    for (const item of items) {
      const row = find(item.domain)
      if (!row) return fail(404, 'RESOURCE_NOT_FOUND', `候选域名 ${item.domain} 不存在。`)
      if (row.status === 'superseded') continue
      if (row.version !== item.expectedVersion)
        return fail(
          409,
          'CITATION_DOMAIN_VERSION_CONFLICT',
          `${row.domain} 已被其他管理员或每日任务修改，请刷新后重试。`,
        )
      const error = approveRow(row, {}, context.userId)
      if (error) return error
    }
    return ok({ items: items.map((item) => find(item.domain)) })
  }
  const match = /^\/([^/]+)(?:\/(approve|reject|requeue))?$/.exec(rest)
  if (!match) return fail(404, 'RESOURCE_NOT_FOUND', '资源不存在。')
  const row = find(match[1])
  if (!row) return fail(404, 'RESOURCE_NOT_FOUND', '候选域名不存在。')
  if (!match[2] && method === 'GET') return ok(row)
  if (method !== 'POST') return fail(404, 'RESOURCE_NOT_FOUND', '资源不存在。')
  if (body.expectedVersion == null)
    return fail(400, 'CITATION_DOMAIN_INVALID_INPUT', '缺少 expectedVersion。')
  if (body.expectedVersion !== row.version)
    return fail(
      409,
      'CITATION_DOMAIN_VERSION_CONFLICT',
      `${row.domain} 已被其他管理员或每日任务修改，请刷新后重试。`,
    )
  if (match[2] === 'approve') return approveRow(row, body, context.userId) ?? ok(row)
  if (match[2] === 'reject') {
    if (!OPEN.includes(row.status))
      return fail(
        409,
        'CITATION_DOMAIN_INVALID_STATE',
        '只有待识别、待审核或无法识别的域名可以驳回。',
      )
    Object.assign(row, {
      status: 'rejected',
      version: row.version + 1,
      review: {
        reviewedAt: now(),
        reviewerUserId: context.userId,
        reviewerName: '夹具管理员',
        note: body.reason ?? null,
      },
    })
    return ok(row)
  }
  if (!['pending_review', 'unresolved', 'rejected'].includes(row.status))
    return fail(
      409,
      'CITATION_DOMAIN_INVALID_STATE',
      '只有待审核、无法识别或已驳回的域名可以重新识别。',
    )
  Object.assign(row, {
    status: 'queued',
    attempts: 0,
    suggestion: null,
    review: null,
    lastErrorCode: null,
    version: row.version + 1,
  })
  return ok(row)
}
