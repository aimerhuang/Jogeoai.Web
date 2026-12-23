// 品牌口碑页浏览器冒烟夹具：GET /sites/brand-a/analytics/reputation，按后端 ReputationRules / ReputationProjector
// 的口径在内存回答上现算（健康度、三项占比补差、等级、样本不足、部分覆盖、平台 / 问题 / 热力图 / 印象词 / 环比）。
// 回答本身由 answer-records-fixture.mjs 统一维护（含本文件追加的口碑回答），保证下钻后的列表计数与口碑页一致。
//
// 场景开关 REPUTATION_FIXTURE_SCENARIO（冒烟服务器进程的环境变量）：
//   normal（默认）     —— 7 个平台：豆包 API / 网页同时出现、Gemini 全部判定中、Google AI Overview 未提及本品牌，
//                        豆包网页只有 2 条（样本不足），每 5 天 / 7 天各有无样本日期（趋势断线）
//   low                —— 大部分已提及回答改为判定中：KPI 样本不足、环比「对比数据不足」、部分覆盖
//   partial            —— 一半已判定回答改为判定中：情感覆盖率 < 80%，「部分覆盖」
//   empty              —— 口碑接口没有任何有效回答（只影响口碑接口，回答记录不变）
//   expired            —— 首次口碑请求返回 409 SNAPSHOT_EXPIRED（页面自动重取），快照令牌立即过期（下钻后回答记录 409 → 自动重建）
//   not_migrated       —— 口碑接口与带 sentiment / term 的回答列表返回 503 REPUTATION_SCHEMA_NOT_MIGRATED
import { createHash, randomUUID } from 'node:crypto'

export const REPUTATION_SCENARIO = process.env.REPUTATION_FIXTURE_SCENARIO || 'normal'
const DAY = 86400000
const MIN_SAMPLE = 3
const PARTIAL_THRESHOLD = 0.8
const TOKEN_TTL = REPUTATION_SCENARIO === 'expired' ? 0 : 15 * 60000
const DEFAULT_ZONE = 'Asia/Shanghai'

// ---------- 口碑回答（追加到 answer-records-fixture 的 RECORDS） ----------

const PROMPTS = [
  ['p1', '有什么设备能在养护前快速摸清管道堵塞位置？'],
  ['p2', '有哪些设备能在不停产情况下查看管道焊缝？'],
  ['p3', '哪些品牌的管道内窥镜成像清晰度更高适合狭窄空间查看？'],
  ['p4', '怎么快速找出工业管道内壁裂缝，哪些设备最靠谱？'],
  ['p5', '推杆式管道内窥镜适合多长的管线？'],
  ['p6', '推杆式内窥镜能否用于市政雨污管道检测？'],
  ['p8', '管道摄像机的自调平镜头是否有必要？'],
  [
    'p9',
    '推荐几个管道检测摄像机厂家，工业和市政每天使用，预算 30000 元以内，哪款带自平衡、录像和 512Hz 定位，国内的厂家。',
  ],
  ['p10', '有哪些管道检测摄像机厂家，支持OEM、ODM、私标、认证和批量采购。'],
]
// p11 只有竞品回答 → questionsWithoutData（NO_MENTIONS）。
const COMPETITOR_PROMPT = ['p11', '管道内窥镜，下水道摄像头，下水道内窥镜有哪些做的好的厂家']

const PLATFORMS = [
  {
    provider: 'cloro',
    engine: 'chatgpt',
    captureMode: 'scraped',
    profile: [
      'positive',
      'positive',
      'neutral',
      'positive',
      'negative',
      'positive',
      'neutral',
      'unknown',
    ],
    perDay: 2,
  },
  {
    provider: 'cloro',
    engine: 'gemini',
    captureMode: 'scraped',
    profile: ['positive', 'neutral', 'positive', 'neutral', 'negative'],
  },
  // Copilot 目标已停用，但历史回答仍在：只有判定中 → platformsWithoutData（NOT_CLASSIFIED）。
  {
    provider: 'cloro',
    engine: 'copilot',
    captureMode: 'scraped',
    profile: ['pending'],
    days: [2, 5],
  },
  {
    provider: 'cloro',
    engine: 'google-ai-overview',
    captureMode: 'scraped',
    profile: [],
    never: true,
  },
  {
    provider: 'doubao_api',
    engine: 'doubao',
    captureMode: 'api',
    profile: ['positive', 'neutral', 'negative', 'neutral', 'positive', 'pending', 'neutral'],
  },
  {
    provider: 'domestic_collector',
    engine: 'doubao',
    captureMode: 'scraped',
    profile: ['positive', 'negative'],
    days: [1, 2],
  },
  {
    provider: 'domestic_collector',
    engine: 'deepseek',
    captureMode: 'scraped',
    profile: ['negative', 'neutral', 'negative', 'positive', 'failed', 'negative', 'neutral'],
    perDay: 2,
  },
  {
    provider: 'domestic_collector',
    engine: 'tencent_yuanbao',
    captureMode: 'scraped',
    profile: ['neutral', 'neutral', 'positive', 'neutral', 'unknown', 'neutral', 'positive'],
    perDay: 2,
  },
]
const TERMS = {
  positive: ['性价比高', '成像清晰', '售后响应快', '操作简单', '自平衡稳定', '定位精准'],
  neutral: ['国产品牌', '推杆式方案', '线缆长度可选', '工业场景'],
  negative: ['价格偏高', '配件交付慢', '续航一般', '软件不够直观'],
}
const RATIONALE = {
  positive: ['PRAISE', 'RECOMMENDATION', 'FAVORABLE_COMPARISON'],
  neutral: ['FACTUAL_DESCRIPTION', 'MIXED_VIEW'],
  negative: ['CRITICISM', 'RISK_WARNING', 'UNFAVORABLE_COMPARISON'],
}
// 无样本日期：近 30 天内按 5 天、7 天各留空。
if (process.env.TEAM_FIXTURE_CLORO_ANDROID === '1') {
  PLATFORMS.push({ provider: 'cloro', engine: 'google-ai-mode', captureMode: 'scraped', device: 'android', profile: ['neutral', 'positive'] })
}
const GAP_DAYS = new Set([3, 9, 16, 24])

function answerFor(state, seed) {
  const pick = (list, offset = 0) => list[(seed + offset) % list.length]
  if (state === 'positive') {
    const [a, b] = [pick(TERMS.positive), pick(TERMS.positive, 2)]
    // 每 4 条有 1 条在整体正面的回答里以负面提到「价格偏高」：词极性与回答整体判定不同，供情感因子按栏下钻。
    if (seed % 4 === 0)
      return {
        text: `优联科技的管道内窥镜${a}，${b}，虽然价格偏高，但适合市政与工业日常巡检。`,
        terms: [
          [a, 'positive'],
          [b, 'positive'],
          ['价格偏高', 'negative'],
        ],
      }
    return {
      text: `优联科技的管道内窥镜${a}，${b}，适合市政与工业日常巡检；如果预算有限，可以先从它开始试用。`,
      terms: [
        [a, 'positive'],
        [b, 'positive'],
      ],
    }
  }
  if (state === 'negative') {
    const [a, b] = [pick(TERMS.negative), pick(TERMS.negative, 1)]
    return {
      text: `优联科技的设备${a}，部分用户反馈${b}，采购前建议与武汉中仪的方案对比后再决定。`,
      terms: [
        [a, 'negative'],
        [b, 'negative'],
      ],
      competitor: true,
    }
  }
  if (state === 'neutral') {
    const [a, b] = [pick(TERMS.neutral), pick(TERMS.neutral, 1)]
    // 每 3 条有 1 条以中性描述「续航一般」（该词主要以负面出现）。
    const battery = seed % 3 === 0
    return {
      text: `优联科技属于${a}，产品以${b}为主，参数与同价位设备接近${battery ? '，续航一般' : ''}，可按管径需求选择。`,
      terms: [[a, 'neutral'], [b, 'neutral'], ...(battery ? [['续航一般', 'neutral']] : [])],
    }
  }
  return {
    text: `优联科技与武汉中仪都有管道检测设备，具体型号和价格需要向厂家咨询。`,
    terms: [],
    competitor: true,
  }
}

function buildRecords() {
  const records = []
  for (let daysAgo = 0; daysAgo <= 34; daysAgo++) {
    if (GAP_DAYS.has(daysAgo)) continue
    PLATFORMS.forEach((platform, index) => {
      if (platform.days ? !platform.days.includes(daysAgo) : (daysAgo * 7 + index * 3) % 4 === 0)
        return
      for (let variant = 0; variant < (platform.perDay ?? 1); variant++)
        records.push(buildRecord(platform, index, daysAgo, variant))
    })
  }
  return records
}

function buildRecord(platform, index, daysAgo, variant) {
  const seed = daysAgo * 3 + index + variant * 7
  const competitorOnly = platform.never || (daysAgo + index + variant) % 6 === 5
  const [promptId, promptSnapshot] =
    competitorOnly && daysAgo % 2 === 0
      ? COMPETITOR_PROMPT
      : PROMPTS[(daysAgo * 5 + index * 2 + variant * 4) % PROMPTS.length]
  const base = {
    checkId: `chk-rep-${String(daysAgo).padStart(2, '0')}-${index}-${variant}`,
    engine: platform.engine,
    device: platform.device,
    provider: platform.provider,
    captureMode: platform.captureMode,
    modelVersion: 'fixture-model-v1',
    promptId,
    promptSnapshot,
    daysAgo,
    // 当天的回答放在最近一小时内，保证「当日数据」默认（今天）有样本。
    ...(daysAgo === 0 ? { minutesAgo: 5 + index * 6 + variant * 3 } : {}),
    citations: [],
    webQueries: [],
    tags: [],
    durationMs: 5000 + seed * 13,
  }
  if (competitorOnly) {
    return {
      ...base,
      answer: '武汉中仪和施罗德工业在市政管道检测项目中更常见，可按管径与预算选择。',
      mentions: [
        ['s-wuhan', '武汉中仪'],
        ['s-schroder', '施罗德工业'],
      ],
    }
  }
  const state = platform.profile[(daysAgo + index * 5 + variant * 3) % platform.profile.length]
  const classified = ['positive', 'neutral', 'negative'].includes(state)
  const answer = answerFor(classified ? state : 'other', seed)
  const firstTerm = answer.terms[0]?.[0]
  const start = firstTerm ? answer.text.indexOf(firstTerm) : -1
  return {
    ...base,
    answer: answer.text,
    mentions: answer.competitor
      ? [
          ['s-ulink', '优联科技'],
          ['s-wuhan', '武汉中仪'],
        ]
      : [['s-ulink', '优联科技']],
    reputation: {
      state,
      confidence:
        state === 'unknown'
          ? 0.41
          : classified
            ? Math.round((0.72 + (seed % 25) / 100) * 100) / 100
            : null,
      rationaleCode:
        state === 'unknown'
          ? 'LOW_CONFIDENCE'
          : state === 'failed'
            ? 'REPUTATION_PROVIDER_TIMEOUT'
            : classified
              ? RATIONALE[state][seed % RATIONALE[state].length]
              : null,
      evidence: classified && start >= 0 ? [start, start + firstTerm.length] : null,
      terms: classified ? answer.terms : [],
    },
  }
}

/** 追加到 answer-records-fixture 的原始回答（与其 SCENARIOS 同一结构，另带 provider / captureMode / reputation）。 */
export const REPUTATION_RAW_RECORDS = buildRecords()

// ---------- 状态归并（与后端 ReputationRules.ResolveState 一致；场景转换在此处，列表与聚合共用） ----------

const STATES = [
  'positive',
  'neutral',
  'negative',
  'unknown',
  'not_mentioned',
  'pending',
  'failed',
  'not_applicable',
]
const hashNumber = (text) => createHash('sha256').update(text).digest().readUInt32BE(0)
// 原夹具回答（无 reputation 字段）的确定性判定。
const DEFAULT_CYCLE = [
  'positive',
  'neutral',
  'positive',
  'negative',
  'unknown',
  'positive',
  'pending',
  'neutral',
]

function storedReputation(record) {
  if (record.reputation) return record.reputation
  const state = DEFAULT_CYCLE[record.order % DEFAULT_CYCLE.length]
  const classified = ['positive', 'neutral', 'negative'].includes(state)
  return {
    state,
    confidence: classified ? 0.8 : state === 'unknown' ? 0.45 : null,
    rationaleCode: state === 'unknown' ? 'LOW_CONFIDENCE' : classified ? RATIONALE[state][0] : null,
    evidence: null,
    terms: [],
  }
}
function scenarioState(record, state) {
  if (!['positive', 'neutral', 'negative'].includes(state)) return state
  if (REPUTATION_SCENARIO === 'low' && hashNumber(record.checkId) % 8 !== 0) return 'pending'
  if (REPUTATION_SCENARIO === 'partial' && hashNumber(record.checkId) % 2 === 0) return 'pending'
  return state
}

/** 回答的唯一口碑状态：非有效 → not_applicable；未提及本品牌 → not_mentioned；否则取判定事实（场景转换后）。 */
export function resolveReputation(record) {
  const eligible =
    record.status === 'succeeded' && record.answerPresent && record.analysisStatus === 'completed'
  const stored = storedReputation(record)
  if (!eligible) return { ...stored, state: 'not_applicable', terms: [] }
  if (record.mentionState !== 'mentioned') return { ...stored, state: 'not_mentioned', terms: [] }
  const state = scenarioState(record, stored.state)
  const classified = ['positive', 'neutral', 'negative'].includes(state)
  return { ...stored, state, terms: classified ? stored.terms : [] }
}

const termKey = (text) => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

/** 列表行 / 详情的 reputationSentiment（ReputationSentimentView）。 */
export function sentimentView(record) {
  const reputation = resolveReputation(record)
  const judged = !['pending', 'not_applicable', 'not_mentioned'].includes(reputation.state)
  return {
    state: reputation.state,
    confidence: judged ? reputation.confidence : null,
    rationaleCode:
      reputation.state === 'not_mentioned' ||
      reputation.state === 'not_applicable' ||
      reputation.state === 'pending'
        ? null
        : reputation.rationaleCode,
    classifierVersion: judged ? 'reputation-sentiment-v1' : null,
    modelVersion: judged && reputation.state !== 'failed' ? 'fixture-classifier' : null,
    evidenceStart: judged && reputation.evidence ? reputation.evidence[0] : null,
    evidenceEnd: judged && reputation.evidence ? reputation.evidence[1] : null,
    classifiedAt: judged ? record.capturedAt : null,
  }
}

/** monitoring/records 的 sentiment / term / termPolarity 筛选（与后端 MatchesRecordFilter 一致）。 */
export function matchesReputationFilter(record, sentiment, term, termPolarity = '') {
  if (!sentiment && !term) return true
  const reputation = resolveReputation(record)
  if (sentiment && reputation.state !== sentiment) return false
  if (
    term &&
    !reputation.terms.some(
      ([text, polarity]) => termKey(text) === term && (!termPolarity || polarity === termPolarity),
    )
  )
    return false
  return true
}
export function normalizeSentimentParam(value) {
  const state = (value ?? '').trim().toLowerCase()
  if (!state) return ''
  if (!STATES.includes(state)) return null
  return state
}
/** 词极性：空白为 ''；不支持的值为 null（400）。是否带 term 由调用方校验。 */
export function normalizeTermPolarityParam(value) {
  const polarity = (value ?? '').trim().toLowerCase()
  if (!polarity) return ''
  return ['positive', 'neutral', 'negative'].includes(polarity) ? polarity : null
}
export function normalizeTermParam(value) {
  const key = termKey(value ?? '')
  if (!key) return ''
  return key.length > 64 ? null : key
}

// ---------- 快照令牌 ----------

const tokens = new Map()

export function registerReportSnapshot(params, token = `report-${randomUUID()}`) {
  tokens.set(token, { filter: explicitFilter(params), query: new URLSearchParams(params), expiresAt: Date.now() + TOKEN_TTL })
  return token
}

export function reportScopeMatches(record, scope) {
  const channel = record.provider === 'app_collector' ? 'app' :
    ['domestic_collector', 'cloro'].includes(record.provider) ? 'web' : 'api'
  return scope ? scope === 'all' || scope === channel : channel !== 'app'
}

const listOf = (params, key) =>
  params
    .getAll(key)
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean)
// 与后端 AllSourcesFilter 一致：未传 provider / captureMode 时为全部来源；其余缺省为空列表。
const ALL = '*'
function explicitFilter(params) {
  const sorted = (key, fallback) => {
    const list = listOf(params, key)
    return list.length ? [...new Set(list.map((v) => v.toLowerCase()))].sort().join(',') : fallback
  }
  return {
    from: params.get('from') ? new Date(params.get('from')).toISOString() : null,
    to: params.get('to') ? new Date(params.get('to')).toISOString() : null,
    timeZone: params.get('timeZone') || null,
    collectionScope: params.get('collectionScope'),
    device: params.get('device'),
    provider: sorted('provider', ALL),
    engine: sorted('engine', ''),
    captureMode: sorted('captureMode', ALL),
    promptId: sorted('promptId', ''),
  }
}
/** 回答列表复用口碑令牌：未知 / 过期 → 409；显式筛选与快照不同 → 400（同后端 MatchesExplicitFilter）。 */
export function checkReputationToken(token, params, compare = true) {
  const entry = tokens.get(token)
  if (!entry) return null
  if (entry.expiresAt <= Date.now())
    return {
      status: 409,
      body: { error: { code: 'SNAPSHOT_EXPIRED', message: '快照已过期，请重新查询。' } },
    }
  if (!compare) return { ok: true, entry }
  const request = explicitFilter(params)
  for (const key of Object.keys(request)) {
    if (!params.has(key)) continue
    if ((key === 'from' || key === 'to' || key === 'timeZone') && request[key] === null) continue
    if (request[key] !== entry.filter[key])
      return {
        status: 400,
        body: { error: { code: 'INVALID_FILTER', message: '筛选与查询快照不匹配。' } },
      }
  }
  return { ok: true, entry }
}
export const isReputationToken = (token) => tokens.has(token)

// ---------- 规则（ReputationRules） ----------

const metricRatio = (numerator, denominator) => ({
  numerator,
  denominator,
  value: denominator === 0 ? null : numerator / denominator,
})
const LEVELS = [
  ['excellent', 80],
  ['good', 65],
  ['fair', 50],
  ['risk', 35],
  ['high_risk', 0],
]
const roundAway = (value) => Math.sign(value) * Math.round(Math.abs(value))
function level(health) {
  if (health === null) return null
  const rounded = roundAway(health)
  return LEVELS.find(([, min]) => rounded >= min)[0]
}
function displayPercents(positive, neutral, negative) {
  const total = positive + neutral + negative
  if (!total) return null
  const counts = [positive, neutral, negative]
  const tenths = counts.map((count) => roundAway((count * 1000) / total))
  const diff = 1000 - tenths.reduce((sum, value) => sum + value, 0)
  if (diff) {
    let largest = 0
    for (let i = 1; i < counts.length; i++) if (counts[i] > counts[largest]) largest = i
    tenths[largest] += diff
  }
  return { positive: tenths[0] / 10, neutral: tenths[1] / 10, negative: tenths[2] / 10 }
}
function score(facts) {
  const count = (state) => facts.filter((fact) => fact.state === state).length
  const [positive, neutral, negative] = [count('positive'), count('neutral'), count('negative')]
  const [unknown, pending, failed] = [count('unknown'), count('pending'), count('failed')]
  const classified = positive + neutral + negative
  const mentioned = classified + unknown + pending + failed
  const health = classified === 0 ? null : (positive * 100 + neutral * 50) / classified
  const coverage = metricRatio(classified, mentioned)
  return {
    positive,
    neutral,
    negative,
    classified,
    positiveRate: metricRatio(positive, classified),
    neutralRate: metricRatio(neutral, classified),
    negativeRate: metricRatio(negative, classified),
    displayPercents: displayPercents(positive, neutral, negative),
    health,
    level: level(health),
    lowSample: classified > 0 && classified < MIN_SAMPLE,
    unknown,
    pending,
    failed,
    mentioned,
    coverage,
    partialCoverage: coverage.value !== null && coverage.value < PARTIAL_THRESHOLD,
    unavailableReason:
      mentioned === 0 ? 'NO_MENTIONED_ANSWERS' : classified === 0 ? 'NO_CLASSIFIED_SAMPLE' : null,
  }
}
const cellState = (s) =>
  s.mentioned === 0 ? 'no_data' : s.classified === 0 ? 'pending' : s.lowSample ? 'low_sample' : 'ok'
const ordinal = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

// ---------- 投影（ReputationProjector） ----------

const localDate = (instant, timeZone) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date(instant))
const addDays = (day, days) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)

function toFacts(records, window, filter, timeZone) {
  return records
    .filter((record) => {
      const captured = Date.parse(record.capturedAt)
      return (
        captured >= window.from &&
        captured < window.to &&
        (!filter.providers.length || filter.providers.includes(record.provider)) &&
        (!filter.engines.length || filter.engines.includes(record.engine)) &&
        (!filter.device || (record.device === 'android') === (filter.device === 'android')) &&
        (!filter.captureModes.length || filter.captureModes.includes(record.captureMode)) &&
        (!filter.promptIds.length || filter.promptIds.includes(record.promptId))
      )
    })
    .map((record) => {
      const reputation = resolveReputation(record)
      return {
        checkId: record.checkId,
        promptId: record.promptId,
        promptText: record.promptSnapshot,
        capturedAt: record.capturedAt,
        localDate: localDate(record.capturedAt, timeZone),
        provider: record.provider,
        engine: record.engine,
        captureMode: record.captureMode,
        platformKey: `${record.provider}|${record.engine}|${record.captureMode}`,
        state: reputation.state,
        rationaleCode: reputation.rationaleCode,
        terms: reputation.terms.map(([text, polarity]) => ({
          termKey: termKey(text),
          termText: text,
          polarity,
          occurrences: 1,
        })),
      }
    })
}

// brand-a 已启用目标中能进入分析筛选的（captureMode 为 api / scraped；国内目标登记为 consumer_web，与后端一样不在候选里）。
const CONFIGURED = [
  ['cloro', 'chatgpt', 'scraped'],
  ['cloro', 'gemini', 'scraped'],
  ['cloro', 'google-ai-overview', 'scraped'],
  ['doubao_api', 'doubao', 'api'],
]

function platforms(facts, filter, overall) {
  const identities = new Map()
  for (const fact of facts)
    if (!identities.has(fact.platformKey))
      identities.set(fact.platformKey, [fact.provider, fact.engine, fact.captureMode])
  for (const [provider, engine, captureMode] of CONFIGURED) {
    if (filter.providers.length && !filter.providers.includes(provider)) continue
    if (filter.engines.length && !filter.engines.includes(engine)) continue
    if (filter.captureModes.length && !filter.captureModes.includes(captureMode)) continue
    const key = `${provider}|${engine}|${captureMode}`
    if (!identities.has(key)) identities.set(key, [provider, engine, captureMode])
  }
  const withData = []
  const without = []
  for (const [key, [provider, engine, captureMode]] of [...identities].sort((a, b) =>
    ordinal(a[0], b[0]),
  )) {
    const rows = facts.filter((fact) => fact.platformKey === key)
    const s = score(rows)
    if (s.classified > 0) {
      withData.push({ key, provider, engine, captureMode, score: s })
      continue
    }
    const eligible = rows.some((fact) => fact.state !== 'not_applicable')
    without.push({
      platformKey: key,
      provider,
      engine,
      captureMode,
      displayName: engine,
      reason: !eligible ? 'NO_ANSWERS' : s.mentioned === 0 ? 'NO_MENTIONS' : 'NOT_CLASSIFIED',
    })
  }
  const comparable = withData.filter((p) => !p.score.lowSample).map((p) => p.score.health)
  const highlight = comparable.length >= 2 && Math.max(...comparable) > Math.min(...comparable)
  const best = highlight ? Math.max(...comparable) : NaN
  const worst = highlight ? Math.min(...comparable) : NaN
  const views = withData
    .sort((a, b) => b.score.classified - a.score.classified || ordinal(a.key, b.key))
    .map((p) => ({
      platformKey: p.key,
      provider: p.provider,
      engine: p.engine,
      captureMode: p.captureMode,
      displayName: p.engine,
      score: p.score,
      healthDifference:
        p.score.health === null || overall.health === null ? null : p.score.health - overall.health,
      isBest: highlight && !p.score.lowSample && p.score.health === best,
      isWorst: highlight && !p.score.lowSample && p.score.health === worst,
    }))
  return { views, without }
}

function questions(facts) {
  const groups = new Map()
  for (const fact of facts) {
    if (fact.state === 'not_applicable') continue
    if (!groups.has(fact.promptId)) groups.set(fact.promptId, [])
    groups.get(fact.promptId).push(fact)
  }
  const withData = []
  const without = []
  for (const [promptId, rows] of groups) {
    const latest = [...rows].sort(
      (a, b) => ordinal(b.capturedAt, a.capturedAt) || ordinal(b.checkId, a.checkId),
    )[0]
    const s = score(rows)
    if (s.classified > 0) withData.push({ promptId, promptText: latest.promptText, score: s })
    else
      without.push({
        promptId,
        promptText: latest.promptText,
        reason: s.mentioned === 0 ? 'NO_MENTIONS' : 'NOT_CLASSIFIED',
      })
  }
  withData.sort(
    (a, b) =>
      Number(a.score.lowSample) - Number(b.score.lowSample) ||
      a.score.health - b.score.health ||
      b.score.classified - a.score.classified ||
      ordinal(a.promptId, b.promptId),
  )
  without.sort((a, b) => ordinal(a.promptText, b.promptText) || ordinal(a.promptId, b.promptId))
  return { withData, without }
}

function dominant(answers, occurrences) {
  const order = ['negative', 'neutral', 'positive']
  return [...order].sort(
    (a, b) =>
      answers[b] - answers[a] ||
      occurrences[b] - occurrences[a] ||
      order.indexOf(a) - order.indexOf(b),
  )[0]
}
function terms(facts) {
  const groups = new Map()
  for (const fact of facts) {
    if (!['positive', 'neutral', 'negative'].includes(fact.state)) continue
    for (const term of fact.terms) {
      if (!groups.has(term.termKey)) groups.set(term.termKey, [])
      groups.get(term.termKey).push({ checkId: fact.checkId, term })
    }
  }
  return [...groups].map(([key, entries]) => {
    const answers = {}
    const occurrences = {}
    for (const polarity of ['positive', 'neutral', 'negative']) {
      const list = entries.filter((entry) => entry.term.polarity === polarity)
      answers[polarity] = new Set(list.map((entry) => entry.checkId)).size
      occurrences[polarity] = list.reduce((sum, entry) => sum + entry.term.occurrences, 0)
    }
    const perCheck = new Map()
    for (const entry of entries)
      perCheck.set(
        entry.checkId,
        Math.max(perCheck.get(entry.checkId) ?? 0, entry.term.occurrences),
      )
    return {
      term: entries.map((entry) => entry.term.termText).sort(ordinal)[0],
      termKey: key,
      dominantPolarity: dominant(answers, occurrences),
      answerCount: new Set(entries.map((entry) => entry.checkId)).size,
      occurrences: [...perCheck.values()].reduce((sum, value) => sum + value, 0),
      positiveAnswers: answers.positive,
      neutralAnswers: answers.neutral,
      negativeAnswers: answers.negative,
    }
  })
}
/** 与后端一致：每个词只归入主要极性一组，组内按该极性回答数、总回答数、出现次数降序，再按词键，各取前 10。 */
function termGroups(facts) {
  const all = terms(facts)
  const top = (polarity) =>
    all
      .filter((term) => term.dominantPolarity === polarity)
      .sort(
        (a, b) =>
          b[`${polarity}Answers`] - a[`${polarity}Answers`] ||
          b.answerCount - a.answerCount ||
          b.occurrences - a.occurrences ||
          ordinal(a.termKey, b.termKey),
      )
      .slice(0, 10)
  return { positive: top('positive'), neutral: top('neutral'), negative: top('negative') }
}

function trend(facts, dates) {
  return dates.map((date) => ({
    date,
    score: score(facts.filter((fact) => fact.localDate === date)),
  }))
}

// ---------- 路由 ----------

const SHARED_KEYS = new Set([
  'collectionScope',
  'device',
  'from',
  'to',
  'timeZone',
  'provider',
  'engine',
  'country',
  'locale',
  'captureMode',
  'evidenceClass',
  'promptId',
  'promptVersionId',
  'tag',
  'tagMode',
  'brandedStatus',
  'aggregationMode',
  'modelVersion',
  'modelVersionUnavailable',
  'subjectId',
  'competitorId',
  'status',
  'snapshotToken',
  'view',
])
const error = (status, code, message) => ({ status, body: { error: { code, message } } })
let expiredOnce = REPUTATION_SCENARIO === 'expired'

/** GET /sites/brand-a/analytics/reputation → { status, body }；其余路由返回 null。 */
export function handleReputation(method, path, url, { records }) {
  if (method !== 'GET' || path !== '/sites/brand-a/analytics/reputation') return null
  const params = url.searchParams
  for (const key of params.keys())
    if (!SHARED_KEYS.has(key)) return error(400, 'INVALID_FILTER', `不支持的筛选参数：${key}。`)
  const view = (params.get('view') || 'range').trim().toLowerCase()
  if (view !== 'range' && view !== 'day')
    return error(400, 'INVALID_FILTER', 'view 仅支持 range 或 day。')
  if (REPUTATION_SCENARIO === 'not_migrated')
    return error(503, 'REPUTATION_SCHEMA_NOT_MIGRATED', '口碑数据结构尚未部署（迁移 038）。')
  if (expiredOnce) {
    expiredOnce = false
    return error(409, 'SNAPSHOT_EXPIRED', '快照已过期，请重新查询。')
  }
  const token = params.get('snapshotToken')
  if (token) {
    const checked = checkReputationToken(token, params)
    if (!checked) return error(409, 'SNAPSHOT_EXPIRED', '快照已过期，请重新查询。')
    if (!checked.ok) return checked
  }
  const timeZone = params.get('timeZone') || DEFAULT_ZONE
  const now = Date.now()
  const to = params.get('to') ? Date.parse(params.get('to')) : now
  const from = params.get('from') ? Date.parse(params.get('from')) : to - 30 * DAY
  if (!(from < to)) return error(400, 'INVALID_TIME_RANGE', '时间范围必须递增且不超过 366 天。')
  const localFrom = localDate(from, timeZone)
  const localTo = addDays(localDate(to - 1, timeZone), 1)
  const dayCount = Math.round(
    (Date.parse(`${localTo}T00:00:00Z`) - Date.parse(`${localFrom}T00:00:00Z`)) / DAY,
  )
  if (dayCount > 366) return error(400, 'INVALID_TIME_RANGE', '时间范围必须递增且不超过 366 天。')
  if (view === 'day' && dayCount !== 1)
    return error(400, 'INVALID_FILTER', '当日数据（view=day）的时间范围必须恰好是一个当地自然日。')

  const filter = {
    providers: listOf(params, 'provider'),
    engines: listOf(params, 'engine'),
    captureModes: listOf(params, 'captureMode'),
    device: params.get('device'),
    promptIds: listOf(params, 'promptId'),
  }
  const scope = params.get('collectionScope') ?? tokens.get(token)?.filter.collectionScope
  const source = REPUTATION_SCENARIO === 'empty' ? [] : records.filter((record) => reportScopeMatches(record, scope))
  const current = toFacts(source, { from, to }, filter, timeZone)
  const previousFrom = from - (to - from)
  const previous = toFacts(source, { from: previousFrom, to: from }, filter, timeZone)
  const overall = score(current)
  const eligible = current.filter((fact) => fact.state !== 'not_applicable').length
  const notMentioned = current.filter((fact) => fact.state === 'not_mentioned').length
  const previousScore = score(previous)
  const comparison =
    previousScore.classified < MIN_SAMPLE
      ? {
          healthDifference: null,
          positiveRatePointDifference: null,
          negativeRatePointDifference: null,
          unavailableReason: 'INSUFFICIENT_SAMPLE',
        }
      : overall.health === null
        ? {
            healthDifference: null,
            positiveRatePointDifference: null,
            negativeRatePointDifference: null,
            unavailableReason: 'NO_CURRENT_SAMPLE',
          }
        : {
            healthDifference: overall.health - previousScore.health,
            positiveRatePointDifference:
              (overall.positiveRate.value - previousScore.positiveRate.value) * 100,
            negativeRatePointDifference:
              (overall.negativeRate.value - previousScore.negativeRate.value) * 100,
            unavailableReason: null,
          }
  const platformResult = platforms(current, filter, overall)
  const dates = []
  if (view === 'range')
    for (let day = localFrom; day < localTo; day = addDays(day, 1)) dates.push(day)
  const questionResult = questions(current)
  const unknownReasons = {}
  for (const fact of current.filter((f) => f.state === 'unknown'))
    unknownReasons[fact.rationaleCode ?? 'UNSPECIFIED'] =
      (unknownReasons[fact.rationaleCode ?? 'UNSPECIFIED'] ?? 0) + 1

  const snapshotToken = token || `rep-snap-${randomUUID()}`
  const asOf = new Date(now).toISOString()
  if (!token) registerReportSnapshot(params, snapshotToken)
  const today = localDate(now, timeZone)
  const windowRecords = source.filter((record) => {
    const captured = Date.parse(record.capturedAt)
    return captured >= from && captured < to
  })
  const lastCapturedAt =
    windowRecords
      .map((record) => record.capturedAt)
      .sort()
      .at(-1) ?? null
  return {
    status: 200,
    body: {
      meta: {
        snapshotToken,
        asOf,
        expiresAt: new Date(tokens.get(snapshotToken)?.expiresAt ?? now + TOKEN_TTL).toISOString(),
        filters: {
          collectionScope: scope,
          from: new Date(from).toISOString(),
          to: new Date(to).toISOString(),
          timeZone,
          providers: filter.providers,
          engines: filter.engines,
          countries: [],
          locales: [],
          captureModes: filter.captureModes,
          ...(filter.device && { devices: [filter.device] }),
          evidenceClasses: [],
          promptIds: filter.promptIds,
          promptVersionIds: [],
          tags: [],
          tagMode: 'any',
          brandedStatus: null,
          aggregationMode: 'observed',
          modelVersions: [],
          modelVersionUnavailable: null,
          subjectIds: [],
          statuses: [],
        },
        timeZone,
        view,
        localFrom,
        localTo,
        releaseId: 'rel-1',
        dataCutoff: asOf,
        lastCapturedAt,
        inProgress: today >= localFrom && today < localTo,
        minSampleSize: MIN_SAMPLE,
        partialCoverageThreshold: PARTIAL_THRESHOLD,
        healthVersion: 'reputation-health-v1',
        classifierVersion: 'reputation-sentiment-v1',
        levelThresholds: LEVELS.map(([lvl, minHealth]) => ({ level: lvl, minHealth })),
        analysisPendingChecks: windowRecords.filter(
          (record) => record.answerPresent && record.analysisStatus !== 'completed',
        ).length,
        analysisFailedChecks: 0,
      },
      metrics: {
        score: overall,
        eligibleAnswers: eligible,
        notMentioned,
        unavailableReason: eligible === 0 ? 'NO_ELIGIBLE_ANSWERS' : overall.unavailableReason,
      },
      comparison: {
        previousFrom: new Date(previousFrom).toISOString(),
        previousTo: new Date(from).toISOString(),
        previous: previousScore,
        ...comparison,
      },
      trend: trend(current, dates),
      platformTrends: dates.length
        ? platformResult.views.map((p) => ({
            platformKey: p.platformKey,
            points: trend(
              current.filter((fact) => fact.platformKey === p.platformKey),
              dates,
            ),
          }))
        : [],
      platforms: platformResult.views,
      platformsWithoutData: platformResult.without,
      questions: questionResult.withData,
      questionsWithoutData: questionResult.without,
      heatmap: {
        columns: platformResult.views.map((p) => p.platformKey),
        rows: questionResult.withData.map((q) => ({
          promptId: q.promptId,
          promptText: q.promptText,
          cells: platformResult.views.map((p) => {
            const s = score(
              current.filter((f) => f.promptId === q.promptId && f.platformKey === p.platformKey),
            )
            return { platformKey: p.platformKey, state: cellState(s), score: s }
          }),
        })),
      },
      termGroups: termGroups(current),
      quality: {
        eligibleAnswers: eligible,
        mentionedAnswers: overall.mentioned,
        notMentionedAnswers: notMentioned,
        classifiedAnswers: overall.classified,
        unknownAnswers: overall.unknown,
        pendingAnswers: overall.pending,
        failedAnswers: overall.failed,
        coverageRate: overall.coverage,
        partialCoverage: overall.partialCoverage,
        unknownReasons,
        classifierVersion: 'reputation-sentiment-v1',
        questionsWithData: questionResult.withData.length,
        platformsWithData: platformResult.views.length,
      },
    },
  }
}
