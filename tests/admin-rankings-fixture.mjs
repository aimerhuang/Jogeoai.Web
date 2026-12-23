// 后台「榜单管理」浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载；数据为测试夹具，不连接业务库。
// 契约按 Jogeoai.Api 的 AdminPublicRankingsController / PublicRankingAdminRequests.cs / PublicRankingAdminModels.cs /
// PublicRankingModels.cs（2026-12-12）复刻，前缀 /admin/public-rankings，16 个接口：
//   GET    /                                   榜单列表 { items }
//   GET    /{rankingId}                        完整配置
//   PUT    /{rankingId}/status                 启用 / 暂停（榜单版本）
//   POST   /{rankingId}/brands                 新增品牌（榜单版本）
//   PATCH  /{rankingId}/brands/{brandId}       修改品牌（品牌版本）
//   PUT    /{rankingId}/exclusions             替换排除词（榜单版本）
//   POST   /{rankingId}/questions              新增问题（榜单版本）
//   PATCH  /{rankingId}/questions/{questionId} 修改问题（问题版本）
//   GET    /{rankingId}/editions               各期 { items }
//   GET    /editions/{editionId}               一期详情
//   GET    /editions/{editionId}/brands/{brandId}/mentions   命中片段 offset / limit（1–100）
//   POST   /editions/{editionId}/recompute|publish|recollect|discard|withdraw  （这一期的版本；withdraw 另需 reason）
// 权限先于一切（非管理员 403 ADMIN_REQUIRED），需要 SUBSCRIPTION_FIXTURE_ADMIN=1。缺 expectedVersion 400 PUBLIC_RANKING_INVALID_INPUT；
// 版本不一致 409 PUBLIC_RANKING_VERSION_CONFLICT；状态不允许 409 PUBLIC_RANKING_INVALID_STATE；别名冲突（NFKC + 小写 + 合并空白，
// 含已移出品牌的词与排除词）409 PUBLIC_RANKING_TERM_CONFLICT；问题重复（含已停用）409 PUBLIC_RANKING_QUESTION_DUPLICATE；
// 启用问题达 200 个 409 PUBLIC_RANKING_QUESTION_LIMIT；启用的示例超过 6 个 400 PUBLIC_RANKING_EXAMPLE_LIMIT；启用时缺问题或品牌少于 2 个
// 409 PUBLIC_RANKING_NOT_READY；发布时「全部」样本不足 409 PUBLIC_RANKING_SAMPLE_INSUFFICIENT；下线原因缺失或超过 500 字 400 INVALID_REASON；
// 不存在 404 RESOURCE_NOT_FOUND。
//
// 覆盖的情形（统计周以 2026-12-07 这一周为最新）：
//   - 一张榜单「AI 手机品牌提及榜」（已启用），9 个品牌（1 个已移出、品牌带别名）、2 个排除词、14 个问题（2 个已停用、5 个启用示例）。
//   - 各期各状态一期：2026-12-07 采集中（还没建出轮次，可放弃）、11-30 待发布（缺 Kimi、智谱清言样本不足、失败分布、名次大幅变化、
//     含提及 0 次与并列的品牌）、11-23 已发布、11-16 已下线（「全部」样本不足 → 发布被拒）、11-09 采集失败（CREDIT_INSUFFICIENT）、
//     11-02 已放弃、10-26 已发布（最早）。
//   - 命中片段：按品牌生成，部分命中在回答开头（片段前文不足 40 字），部分命中的是别名；可翻页。
// 环境变量（在冒烟服务器进程上设置）：
//   RANKINGS_FIXTURE_FAIL=schema          全部接口 503 PUBLIC_RANKING_SCHEMA_NOT_MIGRATED（看整页「尚未启用」）
//   RANKINGS_FIXTURE_CONTACT=missing      发布时 409 PUBLIC_RANKING_CONTACT_MISSING
//   RANKINGS_FIXTURE_CONFLICT=1           第一次写请求返回 409 PUBLIC_RANKING_VERSION_CONFLICT，并模拟其他管理员改过（版本 + 1）

const PREFIX = '/admin/public-rankings'
const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const RANKING_ID = 'e01a0760-0000-4000-8000-000000000078'
const SITE_ID = 'e01a0760-0000-4000-8000-000000000077'
const OTHER_ADMIN = '5a000000-0000-4000-8000-0000000000ad'
const PLATFORMS = [
  { slug: 'doubao', provider: 'doubao_api' },
  { slug: 'deepseek', provider: 'deepseek_api' },
  { slug: 'qwen', provider: 'packy_qwen' },
  { slug: 'yuanbao', provider: 'packy_yuanbao' },
  { slug: 'qingyan', provider: 'packy_glm' },
  { slug: 'kimi', provider: 'packy_kimi' },
]
const MIN_PLATFORM = 30
const MIN_ALL = 150
const MAX_ACTIVE_QUESTIONS = 200
const MAX_EXAMPLES = 6
const failSchema = (process.env.RANKINGS_FIXTURE_FAIL ?? '').split(',').includes('schema')
const contactMissing = process.env.RANKINGS_FIXTURE_CONTACT === 'missing'
let conflictPending = process.env.RANKINGS_FIXTURE_CONFLICT === '1'

const fail = (status, code, message) => ({ status, body: { error: { code, message } } })
const ok = (body) => ({ status: 200, body })
const id = (n) => `e01a0760-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const iso = (value) => new Date(value).toISOString()
const now = () => new Date().toISOString()
const normalize = (value) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
const chars = (value) => [...value].length

// ---------- 配置 ----------

const created = iso('2026-10-20T02:00:00Z')
const ranking = {
  id: RANKING_ID,
  slug: 'smartphone',
  name: 'AI 手机品牌提及榜',
  industry: '智能手机',
  summary: '各手机品牌在 6 个国内 AI 平台回答中被提及的情况，每周一期。',
  siteId: SITE_ID,
  providers: PLATFORMS.map((item) => item.provider),
  status: 'active',
  rowVersion: 7,
  createdAt: created,
  updatedAt: iso('2026-12-05T09:12:00Z'),
}
const brandSeed = [
  ['华为', ['HUAWEI', 'Mate', '鸿蒙手机']],
  ['苹果', ['iPhone', 'Apple']],
  ['小米', ['Xiaomi', 'MI']],
  ['vivo', ['维沃']],
  ['OPPO', ['欧珀', 'Find X']],
  ['荣耀', ['HONOR', 'Magic']],
  ['一加', ['OnePlus']],
  ['三星', ['Samsung', 'Galaxy']],
  ['魅族', ['Meizu']],
  ['努比亚', ['nubia', '红魔']],
]
const brands = brandSeed.map(([displayName, aliases], index) => ({
  id: id(0x100 + index),
  displayName,
  aliases,
  status: displayName === '魅族' ? 'removed' : 'active',
  rowVersion: displayName === '华为' ? 3 : 1,
  createdAt: created,
  updatedAt: displayName === '魅族' ? iso('2026-12-01T03:00:00Z') : created,
}))
let exclusions = ['王者荣耀', '荣耀战魂']
const questionSeed = [
  ['3000 元左右拍照好的手机推荐哪款？', '拍照', true, 'active'],
  ['续航最好的国产手机有哪些？', '续航', true, 'active'],
  ['适合老人用的手机推荐', '人群', true, 'active'],
  ['打游戏不发烫的手机推荐', '游戏', true, 'active'],
  ['学生党性价比手机推荐', '人群', true, 'active'],
  ['折叠屏手机哪个牌子好？', '形态', false, 'active'],
  ['影像旗舰手机怎么选？', '拍照', false, 'active'],
  ['小屏旗舰手机推荐', '形态', false, 'active'],
  ['信号最好的手机是哪款？', '通信', false, 'active'],
  ['系统流畅不卡顿的手机推荐', '系统', false, 'active'],
  ['商务人士用什么手机？', '人群', false, 'active'],
  ['充电最快的手机推荐', '续航', false, 'active'],
  ['2025 年最值得买的手机', '综合', false, 'disabled'],
  ['千元机推荐', '价格', false, 'disabled'],
]
const questions = questionSeed.map(([content, category, isExample, status], index) => ({
  id: id(0x200 + index),
  rankingId: RANKING_ID,
  promptId: id(0x300 + index),
  content,
  category,
  isExample,
  status,
  rowVersion: 1,
  createdAt: created,
  updatedAt: created,
}))
let nextSeq = 0x400

function configuration() {
  return {
    ranking: { ...ranking },
    brands: brands.map((brand) => ({ ...brand, aliases: [...brand.aliases] })),
    exclusions: [...exclusions],
    questions: questions.map((question) => ({ ...question })),
    nextCollectAt: ranking.status === 'active' ? iso('2026-12-14T18:00:00Z') : null,
  }
}

// ---------- 各期与结果 ----------

// 每个品牌的基础提及率与平均名次（越靠前越小）；魅族已移出，不在新一期的结果里。
const PROFILE = {
  华为: [0.62, 1.6],
  苹果: [0.55, 1.9],
  小米: [0.48, 2.4],
  vivo: [0.31, 3.2],
  OPPO: [0.31, 3.2],
  荣耀: [0.27, 3.6],
  一加: [0.12, 4.4],
  三星: [0.09, 4.9],
  魅族: [0, 0],
  努比亚: [0, 0],
}
const PLATFORM_FACTOR = {
  doubao: 1.05,
  deepseek: 0.95,
  qwen: 1.1,
  yuanbao: 0.9,
  qingyan: 0.85,
  kimi: 1,
}

function rows(eligible, factor, brandList, shuffle = 0) {
  const data = brandList.map((brand, index) => {
    const [rate, avg] = PROFILE[brand.displayName] ?? [0.05, 5]
    const tweak = shuffle && index % 3 === shuffle % 3 ? 0.5 : 1
    const mentions = Math.max(0, Math.min(eligible, Math.round(eligible * rate * factor * tweak)))
    return {
      brandId: brand.id,
      mentions,
      mentionRate: { numerator: mentions, denominator: eligible },
      averageRank: { sum: Math.round(mentions * avg), count: mentions },
    }
  })
  data.sort((a, b) => {
    const left = a.mentionRate.denominator ? a.mentions / a.mentionRate.denominator : 0
    const right = b.mentionRate.denominator ? b.mentions / b.mentionRate.denominator : 0
    if (right !== left) return right - left
    const la = a.averageRank.count ? a.averageRank.sum / a.averageRank.count : Infinity
    const ra = b.averageRank.count ? b.averageRank.sum / b.averageRank.count : Infinity
    if (la !== ra) return la - ra
    return 0
  })
  let rank = 0
  return data.map((row, index) => {
    const previous = data[index - 1]
    const tie =
      previous &&
      previous.mentions === row.mentions &&
      previous.averageRank.sum === row.averageRank.sum &&
      previous.averageRank.count === row.averageRank.count
    if (!tie) rank = index + 1
    return { ...row, rank }
  })
}

function resultFor(weekStart, eligibleByPlatform, brandList, shuffle = 0) {
  const scopes = []
  let total = 0
  for (const [slug, eligible] of Object.entries(eligibleByPlatform)) {
    total += eligible
    scopes.push({
      platform: slug,
      eligibleAnswers: eligible,
      insufficient: eligible < MIN_PLATFORM,
      rows: rows(eligible, PLATFORM_FACTOR[slug] ?? 1, brandList, shuffle),
    })
  }
  scopes.unshift({
    platform: null,
    eligibleAnswers: total,
    insufficient: total < MIN_ALL,
    rows: rows(total, 1, brandList, shuffle),
  })
  return {
    calcVersion: 'public-ranking-v1',
    mentionVersion: 'mention-v2',
    weekStart,
    collectedFrom: total ? iso(`${weekStart}T18:02:00Z`) : null,
    collectedTo: total ? iso(`${weekStart}T19:41:00Z`) : null,
    questionCount: 12,
    categories: [
      { name: '人群', questionCount: 3 },
      { name: '拍照', questionCount: 2 },
      { name: '续航', questionCount: 2 },
      { name: '形态', questionCount: 2 },
      { name: '游戏', questionCount: 1 },
      { name: '通信', questionCount: 1 },
      { name: '系统', questionCount: 1 },
    ],
    examples: questions.filter((q) => q.isExample && q.status === 'active').map((q) => q.content),
    brands: brandList.map((brand) => ({
      id: brand.id,
      displayName: brand.displayName,
      terms: [brand.displayName, ...brand.aliases].map(normalize),
    })),
    exclusions: exclusions.map(normalize),
    scopes,
  }
}

const activeBrands = () => brands.filter((brand) => brand.status === 'active')
const FULL = { doubao: 50, deepseek: 48, qwen: 50, yuanbao: 47, qingyan: 49, kimi: 50 }

function edition(seq, weekStart, status, extra = {}) {
  return {
    id: id(0xe00 + seq),
    rankingId: RANKING_ID,
    weekStart,
    status,
    collectAttempt: 1,
    runId: id(0xa00 + seq),
    plannedChecks: 300,
    failureCode: null,
    failureMessage: null,
    collectStartedAt: iso(`${weekStart}T18:00:00Z`),
    computedAt: null,
    calcVersion: null,
    mentionVersion: null,
    result: null,
    quality: null,
    publishedAt: null,
    publishedBy: null,
    withdrawnAt: null,
    withdrawnBy: null,
    withdrawReason: null,
    rowVersion: 2,
    createdAt: iso(`${weekStart}T18:00:00Z`),
    updatedAt: iso(`${weekStart}T20:00:00Z`),
    ...extra,
  }
}
function computed(weekStart, eligible, brandList, quality, shuffle = 0) {
  const result = resultFor(weekStart, eligible, brandList, shuffle)
  return {
    computedAt: iso(`${weekStart}T20:05:00Z`),
    calcVersion: result.calcVersion,
    mentionVersion: result.mentionVersion,
    result,
    quality: {
      missingPlatforms: [],
      allInsufficient: result.scopes[0].insufficient,
      insufficientPlatforms: result.scopes
        .filter((scope) => scope.platform && scope.insufficient)
        .map((scope) => scope.platform),
      plannedChecks: 300,
      failedChecks: 300 - result.scopes[0].eligibleAnswers,
      errors: [],
      rankShifts: [],
      ...quality,
    },
  }
}

const allBrands = brands // 往期里魅族还在名单上
const editions = [
  edition(1, '2026-12-07', 'collecting', {
    runId: null,
    plannedChecks: null,
    collectStartedAt: null,
    rowVersion: 1,
  }),
  edition(2, '2026-11-30', 'ready', {
    ...computed(
      '2026-11-30',
      { doubao: 50, deepseek: 46, qwen: 49, yuanbao: 44, qingyan: 21 },
      activeBrands(),
      {
        missingPlatforms: ['kimi'],
        errors: [
          { code: 'PROVIDER_TIMEOUT', count: 12 },
          { code: 'EMPTY_ANSWER', count: 4 },
          { code: null, count: 2 },
          { code: 'NOT_FINISHED', count: 22 },
        ],
        rankShifts: [
          { brandId: brands[3].id, previousRank: 8, rank: 4 },
          { brandId: brands[6].id, previousRank: 3, rank: 7 },
        ],
      },
      2,
    ),
    rowVersion: 4,
  }),
  edition(3, '2026-11-23', 'published', {
    ...computed('2026-11-23', FULL, allBrands, {
      errors: [{ code: 'PROVIDER_TIMEOUT', count: 6 }],
    }),
    publishedAt: iso('2026-11-24T03:20:00Z'),
    publishedBy: 'user-qa',
    rowVersion: 3,
  }),
  edition(4, '2026-11-16', 'withdrawn', {
    ...computed(
      '2026-11-16',
      { doubao: 30, deepseek: 31, qwen: 28, yuanbao: 22, qingyan: 18, kimi: 12 },
      allBrands,
      { errors: [{ code: 'RATE_LIMITED', count: 159 }] },
      1,
    ),
    publishedAt: iso('2026-11-17T02:00:00Z'),
    publishedBy: OTHER_ADMIN,
    withdrawnAt: iso('2026-11-18T08:30:00Z'),
    withdrawnBy: OTHER_ADMIN,
    withdrawReason: '品牌方申诉：「Magic」误匹配到其他产品，核实后重新计算。',
    rowVersion: 5,
  }),
  edition(5, '2026-11-09', 'failed', {
    runId: null,
    plannedChecks: null,
    failureCode: 'CREDIT_INSUFFICIENT',
    failureMessage: '榜单租户的可用积分不足，无法预留本轮采集。',
  }),
  edition(6, '2026-11-02', 'discarded', {
    ...computed('2026-11-02', FULL, allBrands, {}),
  }),
  edition(7, '2026-10-26', 'published', {
    ...computed('2026-10-26', FULL, allBrands, {}),
    publishedAt: iso('2026-10-27T02:10:00Z'),
    publishedBy: OTHER_ADMIN,
  }),
]

function listItem(item) {
  const all = item.result?.scopes.find((scope) => scope.platform === null)
  return {
    id: item.id,
    weekStart: item.weekStart,
    status: item.status,
    collectAttempt: item.collectAttempt,
    plannedChecks: item.plannedChecks,
    eligibleAnswers: all ? all.eligibleAnswers : null,
    allInsufficient: all ? all.insufficient : null,
    failureCode: item.failureCode,
    failureMessage: item.failureMessage,
    collectStartedAt: item.collectStartedAt,
    computedAt: item.computedAt,
    publishedAt: item.publishedAt,
    withdrawnAt: item.withdrawnAt,
    rowVersion: item.rowVersion,
  }
}
function rankingListItem() {
  const latest = editions[0]
  return {
    id: ranking.id,
    slug: ranking.slug,
    name: ranking.name,
    industry: ranking.industry,
    status: ranking.status,
    rowVersion: ranking.rowVersion,
    activeBrandCount: activeBrands().length,
    activeQuestionCount: questions.filter((q) => q.status === 'active').length,
    latestWeekStart: latest?.weekStart ?? null,
    latestStatus: latest?.status ?? null,
    nextCollectAt: ranking.status === 'active' ? iso('2026-12-14T18:00:00Z') : null,
  }
}

// ---------- 命中片段 ----------

const BEFORE = [
  '综合拍照、续航和系统体验来看，目前比较推荐的几款机型里，',
  '如果预算在三千元左右，',
  '',
  '从用户口碑看，',
  '很多评测都提到，在同价位段中',
]
const LONG_BEFORE =
  '在众多国产与进口品牌中，结合近一年的专业评测数据、用户口碑以及售后服务网点的覆盖情况综合判断，比较值得考虑的是'
const AFTER = [
  '的影像系统表现稳定，夜景和人像都比较出色，适合日常记录。',
  '在续航和快充上也有优势，重度使用一天没有问题。',
  '系统更新及时，长期使用也比较流畅，售后网点覆盖广。',
]
function mentionsFor(item, brandId) {
  const brand = item.result?.brands.find((entry) => entry.id === brandId)
  if (!brand) return null
  const all = item.result.scopes.find((scope) => scope.platform === null)
  const row = all.rows.find((entry) => entry.brandId === brandId)
  const total = Math.min(row?.mentions ?? 0, 57)
  const live = brands.find((entry) => entry.id === brandId)
  const words = [brand.displayName, ...(live?.aliases ?? [])]
  const list = []
  for (let i = 0; i < total; i++) {
    const platform =
      item.result.scopes[1 + (i % (item.result.scopes.length - 1))]?.platform ?? 'doubao'
    const matchedText = words[i % words.length]
    // 每 4 条有 1 条命中在回答较后的位置：片段前文正好 40 字；其余命中在回答开头附近，前文就是回答开头（offsetStart = 前文长度）。
    const deep = i % 4 === 3
    const before = deep ? [...LONG_BEFORE].slice(-40).join('') : BEFORE[i % BEFORE.length]
    const after = [...AFTER[i % AFTER.length]].slice(0, 40).join('')
    list.push({
      checkId: id(0xc000 + i),
      platform,
      question: questions[i % 12].content,
      matchedText,
      snippet: `${before}${matchedText}${after}`,
      offsetStart: deep ? 160 + i : before.length,
    })
  }
  return list
}

// ---------- 校验 ----------

const versionOf = (body) => {
  const value = body?.expectedVersion
  return typeof value === 'number' && Number.isInteger(value) ? value : null
}
const missingVersion = () =>
  fail(
    400,
    'PUBLIC_RANKING_INVALID_INPUT',
    '请求缺少 expectedVersion（当前版本号），请刷新后重试。',
  )
const conflict = () =>
  fail(409, 'PUBLIC_RANKING_VERSION_CONFLICT', '已被其他管理员修改，请刷新后重试。')
const notFound = (what) => fail(404, 'RESOURCE_NOT_FOUND', `${what}不存在。`)
const invalid = (message) => fail(400, 'PUBLIC_RANKING_INVALID_INPUT', message)

/** 第一次写请求模拟并发：返回 409，并把榜单版本 + 1（其他管理员改过）。 */
function simulatedConflict() {
  if (!conflictPending) return null
  conflictPending = false
  ranking.rowVersion += 1
  for (const item of [...brands, ...questions, ...editions]) item.rowVersion += 1
  return conflict()
}

function checkTerms(displayName, aliases, selfId) {
  const own = [displayName, ...aliases]
  const seen = new Set()
  for (const term of own) {
    const key = normalize(term)
    if (seen.has(key)) return fail(409, 'PUBLIC_RANKING_TERM_CONFLICT', `词「${term}」重复。`)
    seen.add(key)
    if (exclusions.some((word) => normalize(word) === key))
      return fail(
        409,
        'PUBLIC_RANKING_TERM_CONFLICT',
        `品牌「${displayName}」的词「${term}」与排除词相同。`,
      )
    const owner = brands.find(
      (brand) =>
        brand.id !== selfId &&
        [brand.displayName, ...brand.aliases].some((word) => normalize(word) === key),
    )
    if (owner)
      return fail(
        409,
        'PUBLIC_RANKING_TERM_CONFLICT',
        `词「${term}」已属于品牌「${owner.displayName}」，不能再用于品牌「${displayName}」。`,
      )
  }
  return null
}
function validateBrandInput(displayName, aliases) {
  if (typeof displayName !== 'string' || !displayName.trim() || chars(displayName.trim()) > 60)
    return invalid('品牌显示名必须为 1–60 个字符。')
  if (!Array.isArray(aliases)) return invalid('别名必须是数组。')
  if (aliases.length > 20) return invalid('每个品牌最多 20 个别名。')
  if (
    aliases.some((alias) => typeof alias !== 'string' || !alias.trim() || chars(alias.trim()) > 100)
  )
    return invalid('别名必须为 1–100 个字符。')
  return null
}
function validateQuestionInput(content, category) {
  if (content !== undefined && content !== null) {
    if (
      typeof content !== 'string' ||
      !content.trim() ||
      chars(content.trim()) > 500 ||
      /[\r\n]/.test(content)
    )
      return invalid('问题文本必须为单行 1–500 个字符。')
  }
  if (category !== undefined && category !== null) {
    if (typeof category !== 'string' || !category.trim() || chars(category.trim()) > 32)
      return invalid('分类必须为 1–32 个字符。')
  }
  return null
}
const activeExamples = (excludeId) =>
  questions.filter((q) => q.status === 'active' && q.isExample && q.id !== excludeId).length

// ---------- 分发 ----------

export function handleAdminRankings(method, path, url, body, context) {
  if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return null
  if (!context.isAdmin) return fail(403, 'ADMIN_REQUIRED', '需要系统管理员权限。')
  if (failSchema)
    return fail(503, 'PUBLIC_RANKING_SCHEMA_NOT_MIGRATED', '榜单功能尚未启用（迁移 076 未执行）。')
  const rest = path.slice(PREFIX.length)

  if (rest === '' && method === 'GET') return ok({ items: [rankingListItem()] })

  let match = new RegExp(`^/editions/(${GUID})$`, 'i').exec(rest)
  if (match && method === 'GET') {
    const item = editions.find((entry) => entry.id === match[1])
    return item ? ok(item) : notFound('这一期')
  }
  match = new RegExp(`^/editions/(${GUID})/brands/(${GUID})/mentions$`, 'i').exec(rest)
  if (match && method === 'GET') {
    const offset = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? 20)
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      return invalid('offset 不能为负，limit 必须为 1–100。')
    const item = editions.find((entry) => entry.id === match[1])
    if (!item) return notFound('这一期')
    if (!item.result) return notFound('这一期的计算结果')
    const list = mentionsFor(item, match[2])
    if (!list) return notFound('这一期结果里的品牌')
    return ok({ items: list.slice(offset, offset + limit), total: list.length, offset, limit })
  }
  match = new RegExp(
    `^/editions/(${GUID})/(recompute|publish|recollect|discard|withdraw)$`,
    'i',
  ).exec(rest)
  if (match && method === 'POST') return editionAction(match[1], match[2], body)

  match = new RegExp(`^/(${GUID})(/.*)?$`, 'i').exec(rest)
  if (!match) return null
  if (match[1] !== RANKING_ID) return notFound('榜单')
  const sub = match[2] ?? ''
  if (sub === '' && method === 'GET') return ok(configuration())
  if (sub === '/editions' && method === 'GET') return ok({ items: editions.map(listItem) })

  if (method === 'GET') return null
  const expected = versionOf(body)
  if (expected === null) return missingVersion()
  const simulated = simulatedConflict()
  if (simulated) return simulated

  if (sub === '/status' && method === 'PUT') {
    if (body.status !== 'active' && body.status !== 'paused')
      return invalid('状态只能是 active 或 paused。')
    if (expected !== ranking.rowVersion) return conflict()
    if (body.status === ranking.status) return ok(configuration())
    if (
      body.status === 'active' &&
      (activeBrands().length < 2 || !questions.some((q) => q.status === 'active'))
    )
      return fail(409, 'PUBLIC_RANKING_NOT_READY', '启用榜单至少需要 1 个启用的问题和 2 个品牌。')
    ranking.status = body.status
    touchRanking()
    return ok(configuration())
  }
  if (sub === '/brands' && method === 'POST') {
    const aliases = (body.aliases ?? []).map((alias) =>
      typeof alias === 'string' ? alias.trim() : alias,
    )
    const bad = validateBrandInput(body.displayName, aliases)
    if (bad) return bad
    if (expected !== ranking.rowVersion) return conflict()
    const termConflict = checkTerms(body.displayName.trim(), aliases, null)
    if (termConflict) return termConflict
    brands.push({
      id: id(nextSeq++),
      displayName: body.displayName.trim(),
      aliases,
      status: 'active',
      rowVersion: 1,
      createdAt: now(),
      updatedAt: now(),
    })
    touchRanking()
    return ok(configuration())
  }
  match = new RegExp(`^/brands/(${GUID})$`, 'i').exec(sub)
  if (match && method === 'PATCH') {
    const brand = brands.find((entry) => entry.id === match[1])
    if (!brand) return notFound('品牌')
    const displayName = body.displayName ?? brand.displayName
    const aliases = (body.aliases ?? brand.aliases).map((alias) =>
      typeof alias === 'string' ? alias.trim() : alias,
    )
    const bad = validateBrandInput(displayName, aliases)
    if (bad) return bad
    if (body.status != null && body.status !== 'active' && body.status !== 'removed')
      return invalid('状态只能是 active 或 removed。')
    if (expected !== brand.rowVersion) return conflict()
    const termConflict = checkTerms(displayName.trim(), aliases, brand.id)
    if (termConflict) return termConflict
    const changed =
      displayName.trim() !== brand.displayName ||
      aliases.join('\n') !== brand.aliases.join('\n') ||
      (body.status != null && body.status !== brand.status)
    if (changed) {
      brand.displayName = displayName.trim()
      brand.aliases = aliases
      if (body.status != null) brand.status = body.status
      brand.rowVersion += 1
      brand.updatedAt = now()
    }
    return ok(configuration())
  }
  if (sub === '/exclusions' && method === 'PUT') {
    const list = (body.exclusions ?? []).map((word) =>
      typeof word === 'string' ? word.trim() : word,
    )
    if (list.length > 100) return invalid('每张榜单最多 100 个排除词。')
    if (list.some((word) => typeof word !== 'string' || !word || chars(word) > 100))
      return invalid('排除词必须为 1–100 个字符。')
    if (expected !== ranking.rowVersion) return conflict()
    for (const word of list) {
      const owner = brands.find((brand) =>
        [brand.displayName, ...brand.aliases].some((term) => normalize(term) === normalize(word)),
      )
      if (owner)
        return fail(
          409,
          'PUBLIC_RANKING_TERM_CONFLICT',
          `排除词「${word}」与品牌「${owner.displayName}」的名称或别名相同。`,
        )
    }
    if (list.join('\n') !== exclusions.join('\n')) {
      exclusions = list
      touchRanking()
    }
    return ok(configuration())
  }
  if (sub === '/questions' && method === 'POST') {
    const bad = validateQuestionInput(body.content ?? '', body.category ?? '')
    if (bad) return bad
    if (expected !== ranking.rowVersion) return conflict()
    if (questions.filter((q) => q.status === 'active').length >= MAX_ACTIVE_QUESTIONS)
      return fail(
        409,
        'PUBLIC_RANKING_QUESTION_LIMIT',
        `启用的问题最多 ${MAX_ACTIVE_QUESTIONS} 个。`,
      )
    if (body.isExample && activeExamples() + 1 > MAX_EXAMPLES)
      return fail(400, 'PUBLIC_RANKING_EXAMPLE_LIMIT', `公开的示例问题最多 ${MAX_EXAMPLES} 个。`)
    if (questions.some((q) => normalize(q.content) === normalize(body.content)))
      return fail(409, 'PUBLIC_RANKING_QUESTION_DUPLICATE', '与已有问题重复（含已停用的问题）。')
    questions.push({
      id: id(nextSeq++),
      rankingId: RANKING_ID,
      promptId: id(nextSeq++),
      content: body.content.trim(),
      category: body.category.trim(),
      isExample: !!body.isExample,
      status: 'active',
      rowVersion: 1,
      createdAt: now(),
      updatedAt: now(),
    })
    touchRanking()
    return ok(configuration())
  }
  match = new RegExp(`^/questions/(${GUID})$`, 'i').exec(sub)
  if (match && method === 'PATCH') {
    const question = questions.find((entry) => entry.id === match[1])
    if (!question) return notFound('问题')
    const bad = validateQuestionInput(body.content, body.category)
    if (bad) return bad
    if (body.status != null && body.status !== 'active' && body.status !== 'disabled')
      return invalid('状态只能是 active 或 disabled。')
    if (expected !== question.rowVersion) return conflict()
    const status = body.status ?? question.status
    const isExample = body.isExample ?? question.isExample
    if (
      status === 'active' &&
      question.status !== 'active' &&
      questions.filter((q) => q.status === 'active').length >= MAX_ACTIVE_QUESTIONS
    )
      return fail(
        409,
        'PUBLIC_RANKING_QUESTION_LIMIT',
        `启用的问题最多 ${MAX_ACTIVE_QUESTIONS} 个。`,
      )
    if (status === 'active' && isExample && activeExamples(question.id) + 1 > MAX_EXAMPLES)
      return fail(400, 'PUBLIC_RANKING_EXAMPLE_LIMIT', `公开的示例问题最多 ${MAX_EXAMPLES} 个。`)
    if (
      body.content != null &&
      questions.some(
        (q) => q.id !== question.id && normalize(q.content) === normalize(body.content),
      )
    )
      return fail(409, 'PUBLIC_RANKING_QUESTION_DUPLICATE', '与已有问题重复（含已停用的问题）。')
    const next = {
      content: body.content?.trim() ?? question.content,
      category: body.category?.trim() ?? question.category,
      isExample,
      status,
    }
    if (Object.entries(next).some(([key, value]) => question[key] !== value)) {
      if (next.content !== question.content) question.promptId = id(nextSeq++)
      Object.assign(question, next)
      question.rowVersion += 1
      question.updatedAt = now()
    }
    return ok(configuration())
  }
  return null
}

function touchRanking() {
  ranking.rowVersion += 1
  ranking.updatedAt = now()
}

function editionAction(editionId, action, body) {
  const item = editions.find((entry) => entry.id === editionId)
  if (!item) return notFound('这一期')
  const expected = versionOf(body)
  if (expected === null) return missingVersion()
  const simulated = simulatedConflict()
  if (simulated) return simulated
  if (action === 'withdraw') {
    const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
    if (!reason || chars(reason) > 500)
      return fail(400, 'INVALID_REASON', '原因必填，最多 500 个字符。')
  }
  if (expected !== item.rowVersion) return conflict()
  const allowed = {
    recompute: ['ready', 'withdrawn'],
    publish: ['ready', 'withdrawn'],
    withdraw: ['published'],
    recollect: ['failed', 'ready', 'discarded'],
    discard: ['ready', 'failed'],
  }[action]
  const discardCollecting = action === 'discard' && item.status === 'collecting' && !item.runId
  if (!allowed.includes(item.status) && !discardCollecting)
    return fail(409, 'PUBLIC_RANKING_INVALID_STATE', '这一期当前的状态不允许该操作。')
  const stamp = now()
  switch (action) {
    case 'recompute': {
      const eligible = Object.fromEntries(
        item.result.scopes
          .filter((scope) => scope.platform)
          .map((scope) => [scope.platform, scope.eligibleAnswers]),
      )
      Object.assign(
        item,
        computed(item.weekStart, eligible, activeBrands(), {
          missingPlatforms: item.quality?.missingPlatforms ?? [],
          errors: item.quality?.errors ?? [],
          rankShifts: item.quality?.rankShifts ?? [],
        }),
      )
      item.computedAt = stamp
      item.status = 'ready'
      break
    }
    case 'publish':
      if (item.result?.scopes[0]?.insufficient)
        return fail(
          409,
          'PUBLIC_RANKING_SAMPLE_INSUFFICIENT',
          `「全部」范围的合格回答少于 ${MIN_ALL} 条，不能发布。`,
        )
      if (contactMissing)
        return fail(
          409,
          'PUBLIC_RANKING_CONTACT_MISSING',
          '未配置申诉邮箱（PublicRanking:ContactEmail），不能发布。',
        )
      item.status = 'published'
      item.publishedAt = stamp
      item.publishedBy = 'user-qa'
      break
    case 'withdraw':
      item.status = 'withdrawn'
      item.withdrawnAt = stamp
      item.withdrawnBy = 'user-qa'
      item.withdrawReason = body.reason.trim()
      break
    case 'recollect':
      Object.assign(item, {
        status: 'collecting',
        collectAttempt: item.collectAttempt + 1,
        runId: id(nextSeq++),
        plannedChecks: questions.filter((q) => q.status === 'active').length * PLATFORMS.length,
        failureCode: null,
        failureMessage: null,
        collectStartedAt: stamp,
        computedAt: null,
        result: null,
        quality: null,
      })
      break
    default:
      item.status = 'discarded'
  }
  item.rowVersion += 1
  item.updatedAt = stamp
  return ok(item)
}
