// 团队管理（团队视图 / 计量中心 / 团队设置 / 品牌管理）浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载。
// 字段名、枚举 JSON 名与错误体 { error: { code, message, details? } } 按 Jogeoai.Api 的 TeamController /
// CreditsController / ManagementController 复刻：TeamSummaryView、CreditUsageView、BrandView（含 remark / description）、
// CompetitorView 与平台级监控配置。数据为测试夹具，不连接业务库、不调用模型。
//
// 环境变量（在冒烟服务器进程上设置）：
//   TEAM_FIXTURE_ROLE=admin|member|viewer   /credits/usage 的角色：viewer → 403 CONTENT_FORBIDDEN；member 只含本人发起的
//                                           文章类消耗（监控流水无 actor，与后端一致）；默认 admin（全租户）
//   TEAM_FIXTURE_EMPTY=1                    团队没有品牌、没有积分消耗（空态走查）
//   TEAM_FIXTURE_UNAVAILABLE=ernie,copilot  这些平台暂不可用（默认值：文心一言在 brand-a 已启用，Copilot 未启用；新启用返回
//                                           400 PLATFORM_UNAVAILABLE）；TEAM_FIXTURE_ALL_AVAILABLE=1 全部可用，
//                                           TEAM_FIXTURE_ALL_UNAVAILABLE=1 全部不可用（已启用的仍可保留或取消）
//   TEAM_FIXTURE_SYSTEM_DISABLED=chatgpt     这些平台全系统停用：不在目录中，提问范围也不返回；品牌已启用的在监控配置里排在末尾、不可用
//   TEAM_FIXTURE_NO_SELECTED=1              清空初始启用的平台；与 ALL_UNAVAILABLE 组合走查空态
//   TEAM_FIXTURE_TARGETS_CONFLICT=1         第一次 PUT /targets 模拟他人先保存（版本 +1、启用 Perplexity）并返回 409
//   TEAM_FIXTURE_FORMAT_CHANGED=1           第一次保存返回 409 CONFIG_FORMAT_CHANGED（请求体带旧字段 targets / cells 时总是返回）
//   TEAM_FIXTURE_CONVERSION_PENDING=1       所有监控配置写接口返回 503 PLATFORM_CONVERSION_PENDING
//   TEAM_FIXTURE_MONITORING_UNSAVED=1       团队从未保存过默认监控配置：configVersion = 0，取主品牌（最早创建的启用品牌
//                                           brand-a，频率混合）当前启用的平台（defaultSource = main_brand）；主品牌没有启用的平台
//                                           （如加 NO_SELECTED）时为系统基线（全部可用平台 1天1次，defaultSource = baseline）。
//                                           两个品牌都是单独配置（也用于「没有跟随品牌」走查）
//   TEAM_FIXTURE_MONITORING_CONFLICT=1      第一次 PUT /team/monitoring-config 模拟他人先保存（版本 +1、加 DeepSeek 并同步跟随品牌）、
//                                           第一次 POST /sites/{id}/targets/follow-default 模拟品牌目标先被修改（版本 +1），各返回一次 409
//   TEAM_FIXTURE_MONITORING_ESTIMATE_FAIL=1 POST /team/monitoring-config/estimate 返回 503（预估失败只隐藏积分区、不阻止保存）
//
// 团队监控配置的角色取 SUBSCRIPTION_FIXTURE_ROLE 与 TEAM_FIXTURE_ROLE 中较低者（默认 owner + admin → admin）：
// owner / admin 可改团队默认配置与预估；member 只能单独配置品牌与恢复跟随；viewer 全部只读（写接口 403 CONTENT_FORBIDDEN）。
//
// 本夹具接管 /sites 列表、/sites/{siteId}（GET / PATCH）、/sites/{siteId}/competitors（GET / POST / PATCH）、
// /sites/{siteId}/targets（GET / PUT）、/sites/{siteId}/targets/estimate（POST）、/sites/{siteId}/targets/follow-default（POST）、
// /team/monitoring-config（GET / PUT）、/team/monitoring-config/estimate（POST）与 /collection-targets（7 个国内 + 6 个国外平台，
// 每个平台一项，不含采集渠道）；字段按后端平台级契约。brand-a / brand-b 共用一套内存状态，走查场景见 siteTargets。
// 套餐上限（竞品）读取 subscription-fixture 的当前套餐；SUBSCRIPTION_FIXTURE_LIMIT=1 时由其 limitGuard 先拦截。
import { randomUUID } from 'node:crypto'
import { fixtureRoundMinutes } from './system-settings-fixture.mjs'
import {
  subscriptionView,
  setFixtureBrandUsage,
  SUBSCRIPTION_ROLE,
} from './subscription-fixture.mjs'

const env = process.env
const NO_SELECTED = env.TEAM_FIXTURE_NO_SELECTED === '1'
export const TEAM_ROLE = ['admin', 'member', 'viewer'].includes(env.TEAM_FIXTURE_ROLE)
  ? env.TEAM_FIXTURE_ROLE
  : 'admin'
export const TEAM_EMPTY = env.TEAM_FIXTURE_EMPTY === '1'

const DAY = 86400000
const DEFAULT_ZONE = 'Asia/Shanghai'
const iso = (ms) => new Date(ms).toISOString()
const nowIso = () => iso(Date.now())
const fail = (status, code, message, details) => ({
  status,
  body: { error: { code, message, ...(details ? { details } : {}) } },
})
const ok = (body, status = 200) => ({ status, body })

// ---------- 时区工具（IANA，按 Intl 切当地自然日） ----------

const zoneValid = (zone) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}
const zoneParts = (ms, zone) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(ms))
  const get = (type) => Number(parts.find((part) => part.type === type).value)
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  }
}
/** 该时刻在时区中的偏移（毫秒，东八区为 +8h）。 */
const zoneOffset = (ms, zone) => {
  const p = zoneParts(ms, zone)
  return (
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000
  )
}
/** 时区当地自然日（自 1970-01-01 起的天数）。 */
const localDayNumber = (ms, zone) => {
  const p = zoneParts(ms, zone)
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY)
}
/** 当地某自然日 00:00 对应的 UTC 毫秒。 */
const localMidnightUtc = (dayNumber, zone) => {
  const guess = dayNumber * DAY
  return guess - zoneOffset(guess - zoneOffset(guess, zone), zone)
}
const isoDate = (dayNumber) => iso(dayNumber * DAY).slice(0, 10)

// ---------- 品牌（BrandView） ----------

// brand-a 与 dashboard-smoke-server 的 `brand` 对象同名同域名同版本，这里补上 B3 的 remark / description。
const brandA = {
  siteId: 'brand-a',
  name: '优联科技',
  primaryDomain: 'ulinktek.com',
  aliases: ['优联', 'ULink'],
  additionalDomains: [],
  defaultCountry: 'CN',
  defaultLocale: 'zh-CN',
  timeZone: 'Asia/Shanghai',
  status: 'active',
  subjectConfigVersion: 3,
  targetConfigVersion: 1,
  reportTitle: null,
  includeSubdomains: false,
  remark: '华东区重点客户',
  description:
    '工业管道内窥镜与管道检测机器人制造商，主营推杆式内窥镜、爬行机器人与管线定位设备，服务市政与工业巡检场景。',
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-10T00:00:00Z',
}
// 第二品牌：刚接入、尚无合格回答与文章，用于「指标不可用」行与空竞品列表。
const brandB = {
  siteId: 'brand-b',
  name: '云巡科技',
  primaryDomain: 'yunxun-tech.com',
  aliases: [],
  additionalDomains: [],
  defaultCountry: 'CN',
  defaultLocale: 'zh-CN',
  timeZone: 'Asia/Shanghai',
  status: 'active',
  subjectConfigVersion: 1,
  targetConfigVersion: 1,
  reportTitle: null,
  includeSubdomains: true,
  remark: null,
  description: null,
  createdAt: '2026-10-12T08:00:00Z',
  updatedAt: '2026-10-12T08:00:00Z',
}
/** 团队品牌（按创建时间升序）；TEAM_FIXTURE_EMPTY=1 时为空。 */
export const teamBrands = TEAM_EMPTY ? [] : [brandA, brandB]
setFixtureBrandUsage(teamBrands.filter((item) => item.status === 'active').length)
const findBrand = (siteId) => teamBrands.find((item) => item.siteId === siteId)
const brandView = (brand) => ({ ...brand })

// ---------- 平台目录（GET /collection-targets → platforms[]） ----------

const UNIT_PRICE = 10
const DOMESTIC_PLATFORMS = [
  ['doubao', '豆包'],
  ['deepseek', 'DeepSeek'],
  ['qwen', '千问'],
  ['zhipu_qingyan', '智谱清言'],
  ['kimi', 'Kimi'],
  ['tencent_yuanbao', '腾讯元宝'],
  ['ernie', '文心一言'],
]
const GLOBAL_PLATFORMS = [
  'chatgpt',
  'perplexity',
  'copilot',
  'gemini',
  'google-ai-mode',
  'google-ai-overview',
]
const platformList = (value) =>
  value
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean)
const SYSTEM_DISABLED = platformList(env.TEAM_FIXTURE_SYSTEM_DISABLED ?? '')
// 默认文心一言（brand-a 已启用）与 Copilot（未启用）暂不可用。
const UNAVAILABLE_PLATFORMS =
  env.TEAM_FIXTURE_ALL_UNAVAILABLE === '1'
    ? [...DOMESTIC_PLATFORMS.map(([key]) => key), ...GLOBAL_PLATFORMS]
    : env.TEAM_FIXTURE_ALL_AVAILABLE === '1'
      ? []
      : platformList(env.TEAM_FIXTURE_UNAVAILABLE ?? 'ernie,copilot')

/** 全部平台：国内在前，每个平台一项，含不可用的与全系统停用的（对外目录见 listedPlatforms）。 */
export const platformCatalog = [
  ...DOMESTIC_PLATFORMS.map(([platformKey, displayName]) => [platformKey, displayName, 'domestic']),
  ...GLOBAL_PLATFORMS.map((platformKey) => [platformKey, platformKey, 'global']),
].map(([platformKey, displayName, group]) => {
  const available =
    !UNAVAILABLE_PLATFORMS.includes(platformKey) && !SYSTEM_DISABLED.includes(platformKey)
  return {
    platformKey,
    displayName,
    group,
    available,
    unavailableMessage: available ? null : '该平台暂不可用',
    creditsPerAnswer: UNIT_PRICE,
  }
})
/** 对外目录：不可用的也返回，全系统停用的不返回。 */
export const listedPlatforms = platformCatalog.filter(
  (row) => !SYSTEM_DISABLED.includes(row.platformKey),
)
const catalogRow = (platformKey) => platformCatalog.find((row) => row.platformKey === platformKey)
const byCatalogOrder = (a, b) =>
  platformCatalog.indexOf(catalogRow(a.platformKey)) -
  platformCatalog.indexOf(catalogRow(b.platformKey))

// ---------- 品牌监控配置（GET | PUT /sites/{id}/targets） ----------

const FREQUENCIES = ['daily', 'every_three_days', 'weekly']
const WEEKLY_RUNS = { daily: 7, every_three_days: 7 / 3, weekly: 1 }
/** 有锚点的频率（首次启用或改为其中之一时写锚点）。 */
const ANCHORED = ['every_three_days', 'weekly']
const CYCLE_DAYS = { daily: 1, every_three_days: 3, weekly: 7 }
const todayLocal = () => isoDate(localDayNumber(Date.now(), DEFAULT_ZONE))
const anchorOf = (frequency) => (ANCHORED.includes(frequency) ? todayLocal() : null)

/** 保存的平台行；国外平台另记已启用的设备行（只在服务端，对外只体现为 checksPerPrompt）。 */
const savedRow = (platformKey, frequency = 'daily', { enabled = true, devices } = {}) => ({
  platformKey,
  enabled,
  frequency,
  frequencyAnchor: enabled ? anchorOf(frequency) : null,
  devices: devices ?? ['desktop'],
})
/**
 * siteId → { configVersion, rows }。brand-a 覆盖监控配置的走查场景：频率混合；文心一言已启用但暂不可用；Copilot 停用且不可用；
 * Google AI Overview 桌面与安卓都启用（checksPerPrompt = 2）；Google AI Mode 只启用安卓行（保存后不能补启桌面）。
 */
const siteTargets = new Map([
  [
    'brand-a',
    {
      configVersion: 1,
      rows: [
        savedRow('doubao'),
        savedRow('deepseek'),
        savedRow('kimi'),
        savedRow('tencent_yuanbao', 'every_three_days'),
        savedRow('ernie'),
        savedRow('chatgpt'),
        savedRow('copilot', 'daily', { enabled: false }),
        savedRow('gemini', 'weekly'),
        savedRow('google-ai-mode', 'weekly', { devices: ['android'] }),
        savedRow('google-ai-overview', 'daily', { devices: ['desktop', 'android'] }),
      ],
    },
  ],
  ['brand-b', { configVersion: 1, rows: [savedRow('doubao')] }],
])
if (NO_SELECTED) for (const state of siteTargets.values()) state.rows = []

const savedRows = (siteId) => siteTargets.get(siteId)?.rows ?? []
const enabledRow = (siteId, platformKey) =>
  savedRows(siteId).find((row) => row.platformKey === platformKey && row.enabled)
export const isDomestic = (platformKey) => catalogRow(platformKey).group === 'domestic'
const checksPerPrompt = (row) =>
  row?.enabled && !isDomestic(row.platformKey) ? row.devices.length : 1

/** 存储形态的平台行（含设备行），只供测试核对「安卓行原样保留」。 */
export const storedTargets = (siteId) =>
  savedRows(siteId).map((row) => ({ ...row, devices: [...row.devices] }))
/**
 * 品牌已启用的平台（提问范围可选的平台）；includeUnavailable = false 时只留当前可采集的，用于计算检测数。
 */
export const monitoringTargets = (siteId, includeUnavailable = true) =>
  savedRows(siteId)
    .filter((row) => row.enabled && (includeUnavailable || catalogRow(row.platformKey).available))
    .sort(byCatalogOrder)
    .map((row) => row.platformKey)

/** 一条提问在该平台每轮的检测次数；未启用或暂不可用的平台为 0。提问创建夹具共用。 */
export const platformChecks = (siteId, platformKey) =>
  monitoringTargets(siteId, false).includes(platformKey)
    ? checksPerPrompt(enabledRow(siteId, platformKey))
    : 0

/** 目录中的全部平台加上本品牌的启用状态，已启用但不在目录中的追加在末尾；从未保存过的平台 frequency 为空。 */
const targetsView = (siteId) => ({
  configVersion: siteTargets.get(siteId).configVersion,
  followsTeamDefault: monitoringFollows.get(siteId) === true,
  platforms: [
    ...listedPlatforms,
    ...platformCatalog.filter(
      (row) => !listedPlatforms.includes(row) && enabledRow(siteId, row.platformKey),
    ),
  ].map((platform) => {
    const row = savedRows(siteId).find((item) => item.platformKey === platform.platformKey)
    return {
      ...platform,
      enabled: row?.enabled === true,
      frequency: row?.frequency ?? null,
      frequencyAnchor: row?.frequencyAnchor ?? null,
      checksPerPrompt: checksPerPrompt(row),
    }
  }),
})
/** 团队汇总的已启用平台：每个平台一项。 */
const enabledTargets = (siteId) =>
  monitoringTargets(siteId).map((platformKey) => ({
    platformKey,
    displayName: catalogRow(platformKey).displayName,
  }))

const hasLegacyShape = (body) =>
  ['targets', 'cells', 'targetKeys'].some((key) => key in (body ?? {}))
const formatChanged = () => fail(409, 'CONFIG_FORMAT_CHANGED', '监控配置已升级，请刷新页面后重试。')
/** 提问写接口带旧字段 targetKeys 时的 409；没有旧字段返回 null。 */
export const legacyWrite = (body) => (hasLegacyShape(body) ? formatChanged() : null)
let formatChangeSimulated = false
/** 写接口共用的前置判断：旧格式（或模拟的旧页面）409，数据转换未完成 503。 */
function writeBlocked(body) {
  if (hasLegacyShape(body)) return formatChanged()
  if (env.TEAM_FIXTURE_FORMAT_CHANGED === '1' && !formatChangeSimulated) {
    formatChangeSimulated = true
    return formatChanged()
  }
  if (env.TEAM_FIXTURE_CONVERSION_PENDING === '1')
    return fail(503, 'PLATFORM_CONVERSION_PENDING', '监控配置正在升级，请稍后再试。')
  return null
}

/**
 * 校验 platforms[]。checkAvailability 时新启用不可用的平台返回 400；保存前已启用的（isEnabled）可以保留或取消。
 * 返回 { platforms } 或 { error }。
 */
function normalizePlatforms(body, { checkAvailability, isEnabled }) {
  if (!Array.isArray(body?.platforms))
    return { error: fail(400, 'INVALID_TARGETS', 'platforms 必须是数组。') }
  const platforms = []
  for (const item of body.platforms) {
    const platformKey = String(item?.platformKey ?? '')
      .trim()
      .toLowerCase()
    const enabled = item?.enabled !== false
    const frequency = item?.frequency ?? 'daily'
    const platform = catalogRow(platformKey)
    if (!platform) return { error: fail(400, 'TARGET_NOT_ALLOWED', '平台不在目录中。') }
    if (platforms.some((row) => row.platformKey === platformKey))
      return { error: fail(400, 'DUPLICATE_TARGET', '同一平台不可重复。') }
    if (!FREQUENCIES.includes(frequency))
      return {
        error: fail(
          400,
          'FREQUENCY_INVALID',
          'frequency 只支持 daily、every_three_days 或 weekly。',
        ),
      }
    if (checkAvailability && enabled && !platform.available && !isEnabled(platformKey))
      return { error: fail(400, 'PLATFORM_UNAVAILABLE', '所选平台暂不可用。') }
    platforms.push({ platformKey, enabled, frequency })
  }
  return { platforms }
}

let conflictSimulated = false
/** PUT /sites/{siteId}/targets：整组替换（省略的可用平台停用，已启用但不可用的保持），成功后品牌改为单独配置。 */
function putTargets(brand, body) {
  if (monitoringRole() === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色无权修改监控目标。')
  const blocked = writeBlocked(body)
  if (blocked) return blocked
  const result = normalizePlatforms(body, {
    checkAvailability: true,
    isEnabled: (platformKey) => Boolean(enabledRow(brand.siteId, platformKey)),
  })
  if (result.error) return result.error
  if (brand.status !== 'active') return fail(404, 'RESOURCE_NOT_FOUND', '工作区已归档。')
  const state = siteTargets.get(brand.siteId)
  if (env.TEAM_FIXTURE_TARGETS_CONFLICT === '1' && !conflictSimulated) {
    conflictSimulated = true
    applyPlatforms(brand, [
      ...state.rows.filter((row) => row.enabled),
      { platformKey: 'perplexity', enabled: true, frequency: 'daily' },
    ])
  }
  if (Number(body.expectedVersion) !== state.configVersion)
    return fail(409, 'CONFIG_VERSION_CONFLICT', '监控配置版本已变化。')
  const collectedAtOnce = () => monitoringTargets(brand.siteId, false).filter(isDomestic)
  const before = collectedAtOnce()
  applyPlatforms(brand, result.platforms)
  // 与后端公开 PUT 一致：保存后品牌变为单独配置。
  monitoringFollows.set(brand.siteId, false)
  // 与后端一致：保存后只有国内平台立即采集，国外平台从下一轮开始。
  const added = collectedAtOnce().filter((key) => !before.includes(key))
  const instantCollection =
    monitoringStarted.get(brand.siteId) && added.length ? instantCollect(brand, added) : null
  return ok({ ...targetsView(brand.siteId), ...(instantCollection && { instantCollection }) })
}

/** 整组替换：省略的可用平台停用，省略的已启用不可用平台不动；版本 +1。 */
function applyPlatforms(brand, platforms) {
  const state = siteTargets.get(brand.siteId)
  for (const row of state.rows)
    if (
      catalogRow(row.platformKey).available &&
      !platforms.some((item) => item.platformKey === row.platformKey)
    )
      row.enabled = false
  for (const { platformKey, enabled, frequency } of platforms) {
    const row = state.rows.find((item) => item.platformKey === platformKey)
    if (!row) {
      if (enabled) state.rows.push(savedRow(platformKey, frequency))
      continue
    }
    // 从停用变为启用时只启用桌面行；已启用的保持原有设备行。
    if (enabled && !row.enabled) row.devices = ['desktop']
    if (enabled && (!row.enabled || row.frequency !== frequency))
      row.frequencyAnchor = anchorOf(frequency)
    row.enabled = enabled
    row.frequency = frequency
  }
  state.configVersion++
  brand.targetConfigVersion = state.configVersion
  brand.updatedAt = nowIso()
}

const availableCredits = () => Number(subscriptionView().usage.availableCredits) || 0
/** 立即采集结果：按剩余积分逐条截取，一条都不够时为 skipped。 */
export function instantView(required, balance) {
  const checkCount = Math.min(required, Math.floor(balance / UNIT_PRICE))
  const skippedForCredits = required - checkCount
  return {
    status: checkCount ? 'started' : 'skipped',
    checkCount,
    estimatedCredits: (checkCount || required) * UNIT_PRICE,
    skippedForCredits,
    shortfall: skippedForCredits
      ? skippedForCredits * UNIT_PRICE - (balance - checkCount * UNIT_PRICE)
      : null,
    reasonCode: checkCount ? null : 'CREDIT_INSUFFICIENT',
    message: checkCount ? '已开始采集。' : '积分不足，未立即采集。',
  }
}
/** 保存监控配置时，新启用平台的立即采集；没有可采集的检测时不返回。 */
function instantCollect(brand, platformKeys) {
  const required = platformKeys.reduce(
    (sum, key) =>
      sum + collectable(brand.siteId, key) * checksPerPrompt(enabledRow(brand.siteId, key)),
    0,
  )
  return required ? instantView(required, availableCredits()) : null
}

// 启用提问数与团队汇总的 enabledPromptCount 一致（brand-a 7、brand-b 3）。
const PROMPT_COUNTS = { 'brand-a': 7, 'brand-b': 3 }
/** 不采集国内平台的提问（每条只计一次）；只影响国内平台。 */
const EXCLUDED_PROMPTS = {
  'brand-a': [
    { reasonCode: 'TOO_LONG', count: 2 },
    { reasonCode: 'CONTAINS_URL', count: 1 },
  ],
  'brand-b': [{ reasonCode: 'EXCLUDED_BY_OPERATOR', count: 1 }],
}
/** 有自定义采集范围的提问：只采集列出的平台。 */
const SCOPED_PROMPTS = { 'brand-a': [['doubao', 'chatgpt']] }
/** 每周可完成的检测数（全部租户共用）；没有列出的平台不受限。 */
const WEEKLY_CAPACITY = { doubao: 20, kimi: 10 }

const excludedCount = (siteId) =>
  (EXCLUDED_PROMPTS[siteId] ?? []).reduce((sum, reason) => sum + reason.count, 0)
/** 该平台实际会采集的提问数：扣掉不采国内的提问和范围不含该平台的提问。 */
const collectable = (siteId, platformKey) =>
  (PROMPT_COUNTS[siteId] ?? 0) -
  (isDomestic(platformKey) ? excludedCount(siteId) : 0) -
  (SCOPED_PROMPTS[siteId] ?? []).filter((keys) => !keys.includes(platformKey)).length

/** 下一轮时刻：取自后台「系统设置」夹具（tests/system-settings-fixture.mjs，默认 12:01，Asia/Shanghai）。 */
function nextSlot() {
  const now = Date.now()
  const day = localDayNumber(now, DEFAULT_ZONE)
  const at = (dayNumber) =>
    localMidnightUtc(dayNumber, DEFAULT_ZONE) + fixtureRoundMinutes().main * 60000
  return at(day) > now ? { at: at(day), day } : { at: at(day + 1), day: day + 1 }
}
/** 平台在某轮是否到期（锚点为空按当天）。 */
function isDue(frequency, anchor, slotDay) {
  const anchorDay = anchor ? Math.floor(Date.parse(`${anchor}T00:00:00Z`) / DAY) : slotDay
  return (slotDay - anchorDay) % CYCLE_DAYS[frequency] === 0
}
const round2 = (value) => Math.round(value * 100) / 100

/** POST /sites/{siteId}/targets/estimate：不可用的平台不报错、不计入；余额不足只体现在 shortfall。 */
function estimateTargets(brand, body) {
  if (monitoringRole() === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色无权修改监控目标。')
  if (hasLegacyShape(body)) return formatChanged()
  const result = normalizePlatforms(body, { checkAvailability: false })
  return result.error ?? ok(estimateView(brand, result.platforms))
}
/** 平台草稿 → 预估；团队影响预估逐品牌复用。 */
function estimateView(brand, draft) {
  const { siteId } = brand
  const enabled = draft.filter((item) => item.enabled).sort(byCatalogOrder)
  const slot = nextSlot()
  let nextSlotChecks = 0
  const platforms = enabled.map(({ platformKey, frequency }) => {
    const { group, available } = catalogRow(platformKey)
    const saved = enabledRow(siteId, platformKey)
    const promptCount = available ? collectable(siteId, platformKey) : 0
    const checks = promptCount * checksPerPrompt(saved)
    const anchor = saved?.frequency === frequency ? saved.frequencyAnchor : null
    if (isDue(frequency, anchor, slot.day)) nextSlotChecks += checks
    const weeklyChecks = round2(checks * WEEKLY_RUNS[frequency])
    return {
      platformKey,
      group,
      available,
      frequency,
      promptCount,
      weeklyChecks,
      weeklyCredits: round2(weeklyChecks * UNIT_PRICE),
      expectedUncollected: Math.max(
        0,
        Math.ceil(weeklyChecks - (WEEKLY_CAPACITY[platformKey] ?? Infinity)),
      ),
    }
  })
  const collected = platforms.filter((item) => item.available)
  const total = (key) => round2(platforms.reduce((sum, item) => sum + item[key], 0))
  const hasDomestic = collected.some((item) => item.group === 'domestic')
  const byReason = hasDomestic ? (EXCLUDED_PROMPTS[siteId] ?? []) : []
  const globalChecks = collected
    .filter((item) => item.group === 'global')
    .reduce(
      (sum, item) => sum + item.promptCount * checksPerPrompt(enabledRow(siteId, item.platformKey)),
      0,
    )
  const blockers = []
  if (globalChecks > 1000) blockers.push('MONITORING_TOO_LARGE')
  if (!enabled.length) blockers.push('MONITORING_TARGETS_REQUIRED')
  const nextSlotCredits = nextSlotChecks * UNIT_PRICE
  return {
    promptCount: PROMPT_COUNTS[siteId] ?? 0,
    weeklyChecks: total('weeklyChecks'),
    weeklyCredits: total('weeklyCredits'),
    nextSlotAt: iso(slot.at),
    nextSlotChecks,
    nextSlotCredits,
    balance: availableCredits(),
    shortfall: Math.max(0, nextSlotCredits - availableCredits()),
    blockers,
    excludedPrompts: {
      total: byReason.reduce((sum, reason) => sum + reason.count, 0),
      byReason: byReason.map((reason) => ({ ...reason })),
    },
    scopeLimitedPrompts: (SCOPED_PROMPTS[siteId] ?? []).filter((keys) =>
      collected.some((item) => !keys.includes(item.platformKey)),
    ).length,
    platforms,
  }
}

// ---------- 团队默认监控配置（GET | PUT /team/monitoring-config） ----------

const ROLE_RANK = { viewer: 0, member: 1, admin: 2, owner: 3 }
/** 团队监控配置使用的角色：SUBSCRIPTION_FIXTURE_ROLE（前端看到的角色）与 TEAM_FIXTURE_ROLE 中较低者。 */
export const monitoringRole = () =>
  ROLE_RANK[SUBSCRIPTION_ROLE] <= ROLE_RANK[TEAM_ROLE] ? SUBSCRIPTION_ROLE : TEAM_ROLE
const isTeamAdmin = () => ['owner', 'admin'].includes(monitoringRole())
const MONITORING_UNSAVED = env.TEAM_FIXTURE_MONITORING_UNSAVED === '1'

/** 系统基线：全部可用平台 1天1次，每个平台只采一份。 */
const BASELINE_PLATFORMS = platformCatalog
  .filter((platform) => platform.available)
  .map(({ platformKey }) => ({ platformKey, frequency: 'daily' }))
// 已保存场景：默认 = 豆包 1天1次（即 brand-b 的配置，brand-b 跟随、brand-a 单独配置）；
// 未保存场景：configVersion 0，两个品牌都单独配置。
const teamDefault = {
  configVersion: MONITORING_UNSAVED ? 0 : 1,
  platforms:
    MONITORING_UNSAVED || NO_SELECTED ? [] : [{ platformKey: 'doubao', frequency: 'daily' }],
}
/** siteId → 是否跟随团队默认配置；新品牌默认跟随。 */
const monitoringFollows = new Map([
  ['brand-a', false],
  ['brand-b', !MONITORING_UNSAVED],
])
/** siteId → 每日监控是否已开启；新品牌未开启。 */
const monitoringStarted = new Map([
  ['brand-a', true],
  ['brand-b', false],
])

const teamPlatformView = ({ platformKey, frequency }) => ({
  platformKey,
  displayName: catalogRow(platformKey).displayName,
  group: catalogRow(platformKey).group,
  available: catalogRow(platformKey).available,
  // 只列已启用的平台，恒为 true。
  enabled: true,
  frequency,
})
/** 品牌启用的平台，按目录顺序。 */
const brandPlatforms = (siteId) =>
  savedRows(siteId)
    .filter((row) => row.enabled)
    .sort(byCatalogOrder)
    .map(({ platformKey, frequency }) => ({ platformKey, frequency }))
/**
 * 有效团队默认：已保存 → saved；从未保存 → 主品牌（最早创建的启用品牌）启用的平台（main_brand），
 * 没有则为系统基线（baseline）。GET、恢复跟随与新品牌共用。
 */
function effectiveDefault() {
  if (teamDefault.configVersion !== 0)
    return { source: 'saved', platforms: teamDefault.platforms, brand: null }
  const brand = teamBrands.find((item) => item.status === 'active') ?? null
  const platforms = brand ? brandPlatforms(brand.siteId) : []
  return platforms.length
    ? { source: 'main_brand', platforms, brand }
    : { source: 'baseline', platforms: BASELINE_PLATFORMS, brand: null }
}
function monitoringConfigView() {
  const effective = effectiveDefault()
  return {
    configVersion: teamDefault.configVersion,
    canEdit: isTeamAdmin(),
    platforms: [...effective.platforms].sort(byCatalogOrder).map(teamPlatformView),
    defaultSource: effective.source,
    mainBrandSiteId: effective.brand?.siteId ?? null,
    mainBrandDisplayName: effective.brand?.name ?? null,
    // 与后端一致：只含启用品牌，按创建时间排序。
    brands: teamBrands
      .filter((brand) => brand.status === 'active')
      .map((brand) => ({
        siteId: brand.siteId,
        displayName: brand.name,
        followsTeamDefault: monitoringFollows.get(brand.siteId) === true,
        monitoringStarted: monitoringStarted.get(brand.siteId) === true,
        targetConfigVersion: siteTargets.get(brand.siteId)?.configVersion ?? 0,
        platforms: brandPlatforms(brand.siteId).map(teamPlatformView),
      })),
  }
}

function normalizeTeamPlatforms(body, forSave) {
  const result = normalizePlatforms(body, {
    checkAvailability: forSave,
    isEnabled: (platformKey) =>
      teamDefault.platforms.some((item) => item.platformKey === platformKey),
  })
  if (result.error) return result
  // 省略的已启用不可用平台保持不动（与品牌配置同一规则）。
  const kept = teamDefault.platforms.filter(
    (item) =>
      !catalogRow(item.platformKey).available &&
      !result.platforms.some((row) => row.platformKey === item.platformKey),
  )
  const platforms = [...result.platforms.filter((item) => item.enabled), ...kept]
  if (!platforms.length)
    return { error: fail(400, 'MONITORING_TARGETS_REQUIRED', '请至少启用一个平台。') }
  return {
    platforms: platforms
      .sort(byCatalogOrder)
      .map(({ platformKey, frequency }) => ({ platformKey, frequency })),
  }
}
const toDraft = (platforms) => platforms.map((item) => ({ ...item, enabled: true }))
/** 品牌改为恰好启用这些平台：不在其中的（含不可用的）一并停用。 */
const replacePlatforms = (brand, platforms) =>
  applyPlatforms(brand, [
    ...toDraft(platforms),
    ...savedRows(brand.siteId)
      .filter((row) => !platforms.some((item) => item.platformKey === row.platformKey))
      .map((row) => ({ platformKey: row.platformKey, enabled: false, frequency: row.frequency })),
  ])
const followingActiveBrands = () =>
  teamBrands.filter(
    (brand) => brand.status === 'active' && monitoringFollows.get(brand.siteId) === true,
  )
const syncFollowers = () => {
  for (const brand of followingActiveBrands()) replacePlatforms(brand, teamDefault.platforms)
}

let teamConflictSimulated = false
/** PUT /team/monitoring-config：仅 owner / admin；保存后同步到所有启用且跟随的品牌。 */
function putMonitoringConfig(body) {
  if (!isTeamAdmin())
    return fail(403, 'CONTENT_FORBIDDEN', '只有团队所有者或管理员可以修改团队默认监控配置。')
  const blocked = writeBlocked(body)
  if (blocked) return blocked
  const result = normalizeTeamPlatforms(body, true)
  if (result.error) return result.error
  if (env.TEAM_FIXTURE_MONITORING_CONFLICT === '1' && !teamConflictSimulated) {
    // 模拟另一会话先保存：在当前默认配置上加 DeepSeek 1天1次并同步跟随品牌。
    teamConflictSimulated = true
    if (!teamDefault.platforms.some((item) => item.platformKey === 'deepseek'))
      teamDefault.platforms.push({ platformKey: 'deepseek', frequency: 'daily' })
    teamDefault.configVersion++
    syncFollowers()
  }
  if (Number(body.expectedVersion) !== teamDefault.configVersion)
    return fail(409, 'CONFIG_VERSION_CONFLICT', '团队默认监控配置已变化，请刷新后重试。')
  teamDefault.platforms = result.platforms
  teamDefault.configVersion++
  syncFollowers()
  return ok(monitoringConfigView())
}

/** POST /team/monitoring-config/estimate：仅 owner / admin；逐个跟随品牌按品牌预估口径计算再汇总。 */
function estimateMonitoringConfig(body) {
  if (!isTeamAdmin())
    return fail(403, 'CONTENT_FORBIDDEN', '只有团队所有者或管理员可以预估团队默认监控配置。')
  if (hasLegacyShape(body)) return formatChanged()
  const result = normalizeTeamPlatforms(body, false)
  if (result.error) return result.error
  if (env.TEAM_FIXTURE_MONITORING_ESTIMATE_FAIL === '1')
    return fail(503, 'SERVICE_UNAVAILABLE', '夹具模拟：积分预估暂不可用。')
  const brands = followingActiveBrands().map((brand) => {
    const view = estimateView(brand, toDraft(result.platforms))
    return {
      siteId: brand.siteId,
      displayName: brand.name,
      promptCount: view.promptCount,
      weeklyChecks: view.weeklyChecks,
      weeklyCredits: view.weeklyCredits,
      nextSlotChecks: view.nextSlotChecks,
      nextSlotCredits: view.nextSlotCredits,
      blockers: view.blockers,
    }
  })
  const sum = (key) => round2(brands.reduce((total, brand) => total + brand[key], 0))
  return ok({
    unitPrice: UNIT_PRICE,
    balance: availableCredits(),
    weeklyChecks: sum('weeklyChecks'),
    weeklyCredits: sum('weeklyCredits'),
    nextSlotCredits: sum('nextSlotCredits'),
    shortfall: Math.max(0, sum('nextSlotCredits') - availableCredits()),
    brands,
  })
}

let followConflictSimulated = false
/** POST /sites/{siteId}/targets/follow-default：owner / admin / member；替换为团队默认配置并恢复跟随。 */
function followDefault(brand, body) {
  if (monitoringRole() === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色无权修改监控目标。')
  if (body === null || body === undefined || typeof body !== 'object')
    return fail(400, 'VALIDATION_FAILED', '请求体不能为空。')
  const blocked = writeBlocked(body)
  if (blocked) return blocked
  if (brand.status !== 'active') return fail(404, 'RESOURCE_NOT_FOUND', '工作区已归档。')
  const state = siteTargets.get(brand.siteId)
  if (env.TEAM_FIXTURE_MONITORING_CONFLICT === '1' && !followConflictSimulated) {
    // 模拟品牌配置先被他人修改（版本 +1）。
    followConflictSimulated = true
    state.configVersion++
    brand.targetConfigVersion = state.configVersion
  }
  if (Number(body.expectedVersion ?? 0) !== state.configVersion)
    return fail(409, 'CONFIG_VERSION_CONFLICT', '监控配置版本已变化。')
  replacePlatforms(brand, effectiveDefault().platforms)
  monitoringFollows.set(brand.siteId, true)
  return ok(targetsView(brand.siteId))
}

// ---------- 竞品（CompetitorView） ----------

const competitor = (competitorId, name, aliases, domains, status, createdAt) => ({
  competitorId,
  name,
  aliases,
  domains,
  status,
  createdAt,
  updatedAt: createdAt,
})
/** siteId → CompetitorView[]（含已归档，状态由 status 表达）；brand-a 与原夹具的两家竞品同名。 */
const competitors = new Map([
  [
    'brand-a',
    [
      competitor('c1', '武汉中仪', ['中仪'], ['zy-cam.com'], 'active', '2026-10-01T01:00:00Z'),
      competitor('c2', '施罗德工业', [], ['srodcn.com'], 'active', '2026-10-01T01:05:00Z'),
    ],
  ],
  ['brand-b', []],
])
const activeCompetitorCount = (siteId) =>
  (competitors.get(siteId) ?? []).filter((item) => item.status === 'active').length
const stringList = (value) =>
  Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : null
const validStatus = (value) => value === 'active' || value === 'archived'

/** 竞品上限：与后端 SubscriptionLimitGuard.EnsureCompetitorsAsync(…, 1) 相同的判定与 details。 */
function competitorLimit(siteId) {
  const plan = subscriptionView().plan
  const limit = plan.limits.maxCompetitorsPerBrand
  const current = activeCompetitorCount(siteId)
  if (limit === null || current + 1 <= limit) return null
  return fail(
    409,
    'PLAN_LIMIT_EXCEEDED',
    `当前套餐（${plan.name}）最多 ${limit} 个竞品（每品牌），已有 ${current}；请升级套餐。`,
    { planCode: plan.code, limit: 'competitors', limitValue: limit, currentValue: current },
  )
}

function createCompetitor(brand, body) {
  const name = String(body?.name ?? '').trim()
  if (name.length < 1 || name.length > 200)
    return fail(400, 'INVALID_NAME', '竞品名称长度必须为 1–200。')
  const status = body?.status ?? 'active'
  if (!validStatus(status)) return fail(400, 'INVALID_STATUS', '状态必须为 active 或 archived。')
  if (brand.status !== 'active') return fail(404, 'RESOURCE_NOT_FOUND', '工作区已归档。')
  if (status === 'active') {
    const limited = competitorLimit(brand.siteId)
    if (limited) return limited
  }
  const created = competitor(
    randomUUID(),
    name,
    stringList(body?.aliases) ?? [],
    stringList(body?.domains) ?? [],
    status,
    nowIso(),
  )
  competitors.get(brand.siteId).push(created)
  // 与后端 BumpRevision 一致：竞品写入递增品牌主体配置版本。
  brand.subjectConfigVersion++
  brand.updatedAt = created.updatedAt
  return ok({ ...created }, 201)
}

function updateCompetitor(brand, competitorId, body) {
  if (body?.expectedVersion === undefined || body?.expectedVersion === null)
    return fail(400, 'CONFIG_VERSION_REQUIRED', '请提供 expectedVersion。')
  if (Number(body.expectedVersion) !== brand.subjectConfigVersion)
    return fail(409, 'CONFIG_VERSION_CONFLICT', '主体配置版本已变化。')
  const row = competitors.get(brand.siteId).find((item) => item.competitorId === competitorId)
  if (!row) return fail(404, 'RESOURCE_NOT_FOUND', '竞品不存在。')
  const name = body.name === undefined || body.name === null ? row.name : String(body.name).trim()
  if (name.length < 1 || name.length > 200)
    return fail(400, 'INVALID_NAME', '竞品名称长度必须为 1–200。')
  const status = body.status ?? row.status
  if (!validStatus(status)) return fail(400, 'INVALID_STATUS', '状态必须为 active 或 archived。')
  if (status === 'active' && row.status === 'archived') {
    const limited = competitorLimit(brand.siteId)
    if (limited) return limited
  }
  row.name = name
  row.status = status
  row.aliases = stringList(body.aliases) ?? row.aliases
  row.domains = stringList(body.domains) ?? row.domains
  row.updatedAt = nowIso()
  brand.subjectConfigVersion++
  brand.updatedAt = row.updatedAt
  return ok({ ...row })
}

// ---------- 品牌 PATCH（B3：仅展示字段不递增版本） ----------

const displayText = (value, max, field) => {
  if (value === undefined || value === null) return { value: undefined }
  const text = String(value).trim()
  if (text.length > max)
    return { error: fail(400, 'VALIDATION_FAILED', `${field} 长度不能超过 ${max}。`) }
  return { value: text === '' ? null : text }
}
const DISPLAY_ONLY_EXCLUDED = [
  'name',
  'primaryDomain',
  'aliases',
  'additionalDomains',
  'defaultCountry',
  'defaultLocale',
  'timeZone',
  'status',
  'includeSubdomains',
]

function patchBrand(brand, body) {
  if (TEAM_ROLE === 'viewer' || SUBSCRIPTION_ROLE === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色不能修改品牌。')
  if (body?.expectedVersion === undefined || body?.expectedVersion === null)
    return fail(400, 'CONFIG_VERSION_REQUIRED', '请提供 expectedVersion。')
  if (Number(body.expectedVersion) !== brand.subjectConfigVersion)
    return fail(409, 'CONFIG_VERSION_CONFLICT', '品牌配置版本已变化。')
  const remark = displayText(body.remark, 200, 'remark')
  if (remark.error) return remark.error
  const description = displayText(body.description, 2000, 'description')
  if (description.error) return description.error
  const hasDisplay = body.remark != null || body.description != null || body.reportTitle != null
  const displayOnly =
    hasDisplay &&
    DISPLAY_ONLY_EXCLUDED.every((key) => body[key] === undefined || body[key] === null)
  if (remark.value !== undefined) brand.remark = remark.value
  if (description.value !== undefined) brand.description = description.value
  if (body.reportTitle != null) brand.reportTitle = String(body.reportTitle).trim() || null
  if (!displayOnly) {
    const name = body.name == null ? brand.name : String(body.name).trim()
    if (name.length < 1 || name.length > 200)
      return fail(400, 'INVALID_NAME', '品牌名称长度必须为 1–200。')
    const status = body.status ?? brand.status
    if (!validStatus(status)) return fail(400, 'INVALID_STATUS', '状态必须为 active 或 archived。')
    const timeZone = body.timeZone == null ? brand.timeZone : String(body.timeZone).trim()
    if (!zoneValid(timeZone)) return fail(400, 'INVALID_TIME_ZONE', 'IANA 时区无效。')
    brand.name = name
    if (body.primaryDomain != null)
      brand.primaryDomain = String(body.primaryDomain).trim().toLowerCase() || null
    brand.aliases = stringList(body.aliases) ?? brand.aliases
    brand.additionalDomains = stringList(body.additionalDomains) ?? brand.additionalDomains
    if (body.defaultCountry != null)
      brand.defaultCountry = String(body.defaultCountry).trim().toUpperCase()
    if (body.defaultLocale != null) brand.defaultLocale = String(body.defaultLocale).trim()
    brand.timeZone = timeZone
    brand.status = status
    if (typeof body.includeSubdomains === 'boolean')
      brand.includeSubdomains = body.includeSubdomains
    brand.subjectConfigVersion++
  }
  brand.updatedAt = nowIso()
  setFixtureBrandUsage(teamBrands.filter((item) => item.status === 'active').length)
  return ok(brandView(brand))
}

function listBrands(url) {
  const limit = Number(url.searchParams.get('limit') || 50)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    return fail(400, 'VALIDATION_FAILED', 'limit 范围 1–100。')
  return ok({ items: teamBrands.slice(0, limit).map(brandView), nextCursor: null })
}

// ---------- 团队汇总（TeamSummaryView） ----------

/** 与 TeamController.ParseTime 相同：必须带 Z 或 ±hh:mm。返回 { ms } 或 { error }。 */
function parseTime(raw, key) {
  if (raw === null || raw.trim() === '') return { ms: null }
  const value = raw.trim()
  const ms = Date.parse(value)
  if (!(/[zZ]$/.test(value) || /[+-]\d{2}:\d{2}$/.test(value)) || !Number.isFinite(ms))
    return { error: fail(400, 'INVALID_TIME_RANGE', `${key} 必须是带时区的 ISO 时间。`) }
  return { ms }
}
const resolveZone = (requested) => {
  const zone = requested?.trim() || teamBrands[0]?.timeZone || DEFAULT_ZONE
  if (!zoneValid(zone))
    return { error: fail(400, 'INVALID_TIME_ZONE', 'timeZone 必须是有效的 IANA 时区。') }
  return { zone }
}
const metric = (current, previous, unavailableReason = null) => ({
  current,
  previous,
  // 与后端一致不做舍弃：原始 double 差值（如 6.079999999999998）由前端在展示时舍入。
  difference: current === null || previous === null ? null : current - previous,
  unavailableReason,
})
const unavailable = (reason) => metric(null, null, reason)
const hash = (text) => [...text].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7)

/** brand-a 的四项指标：含上升（曝光、监控提问）与下降（提及率、平均排名改善为负差值）；平台筛选按确定性系数缩放。 */
function brandAMetrics(engine) {
  if (engine && !monitoringTargets('brand-a').includes(engine)) return null
  const factor = engine ? 0.75 + (hash(engine) % 5) * 0.08 : 1
  return {
    mentionRate: metric(30.952380952380953 * factor, 33.333333333333336 * factor),
    exposure: metric(25 * factor, 18.92 * factor),
    averageRanking: metric(5.08 / factor, 6.25 / factor),
    monitoredPrompts: metric(
      Math.max(1, Math.round(7 * factor)),
      Math.max(1, Math.round(6 * factor)),
    ),
  }
}

function brandRow(brand, engine) {
  const metrics = brand.siteId === 'brand-a' ? brandAMetrics(engine) : null
  const reason = 'NO_ELIGIBLE_CHECKS'
  const isNew = brand.siteId === 'brand-b'
  return {
    siteId: brand.siteId,
    name: brand.name,
    primaryDomain: brand.primaryDomain,
    mentionRate: metrics?.mentionRate ?? unavailable(reason),
    exposure: metrics?.exposure ?? unavailable(reason),
    averageRanking: metrics?.averageRanking ?? unavailable(reason),
    // 没有合格回答时监控提问数为 0；新品牌没有上一期数据 → previous / difference 为空（不显示环比小标）。
    monitoredPrompts: metrics?.monitoredPrompts ?? metric(0, isNew ? null : 0),
    enabledPromptCount: isNew ? 3 : 7,
    promptGroupCount: isNew ? 0 : 3,
    competitorCount: activeCompetitorCount(brand.siteId),
    articles: isNew ? { total: 0, tracking: 0, cited: null } : { total: 12, tracking: 5, cited: 3 },
    enabledTargets: enabledTargets(brand.siteId),
    industryRank: null,
    exposureIndustryRank: null,
    mentionIndustryRank: null,
    rankingIndustryRank: null,
  }
}

function summary(url) {
  const params = url.searchParams
  let brands = teamBrands.filter((item) => item.status === 'active')
  const siteId = params.get('siteId')
  if (siteId) {
    brands = brands.filter((item) => item.siteId === siteId)
    if (brands.length === 0) return fail(404, 'RESOURCE_NOT_FOUND', '工作区不存在。')
  }
  const engine = params.get('engine')?.trim().toLowerCase() || null
  const zone = resolveZone(params.get('timeZone'))
  if (zone.error) return zone.error
  const from = parseTime(params.get('from'), 'from')
  if (from.error) return from.error
  const to = parseTime(params.get('to'), 'to')
  if (to.error) return to.error
  // 默认最近 7 个当地自然日：起点为（to 所在当地日 − 6）的 00:00；上一期为等长紧邻的前一区间。
  const toMs = to.ms ?? Date.now()
  const fromMs = from.ms ?? localMidnightUtc(localDayNumber(toMs, zone.zone) - 6, zone.zone)
  const localFrom = localDayNumber(fromMs, zone.zone)
  const localTo = localDayNumber(toMs - 1, zone.zone) + 1
  if (fromMs >= toMs || localTo - localFrom > 366)
    return fail(400, 'INVALID_TIME_RANGE', '时间范围必须递增且不超过 366 天。')
  const rows = brands.map((brand) => brandRow(brand, engine))
  const seen = new Set()
  const enabledEngines = rows
    .flatMap((row) => row.enabledTargets)
    .filter((t) => !seen.has(t.platformKey) && seen.add(t.platformKey))
  return ok({
    range: {
      from: iso(fromMs),
      to: iso(toMs),
      previousFrom: iso(fromMs - (toMs - fromMs)),
      previousTo: iso(fromMs),
      timeZone: zone.zone,
    },
    brands: rows,
    enabledEngines,
    totals: {
      brands: rows.length,
      enabledEngineCount: enabledEngines.length,
      promptGroupCount: rows.reduce((sum, row) => sum + row.promptGroupCount, 0),
      competitorCount: rows.reduce((sum, row) => sum + row.competitorCount, 0),
    },
  })
}

// ---------- 积分用量（CreditUsageView） ----------

/** 与 CreditsController.ParseDay 相同：yyyy-MM-dd。返回 { day }（自然日天数）或 { error }。 */
function parseDay(raw, key) {
  if (raw === null || raw.trim() === '') return { day: null }
  const value = raw.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const ms = match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : NaN
  if (!match || !Number.isFinite(ms) || iso(ms).slice(0, 10) !== value)
    return { error: fail(400, 'INVALID_TIME_RANGE', `${key} 必须是 yyyy-MM-dd 格式的日期。`) }
  return { day: ms / DAY }
}
// [距结束日的天数, 文章篇数（100 积分/篇）, 监控检测条数（10 积分/条）]：10 个有消耗的自然日，相对区间终点生成，
// 「当前周期」与「近 30 天」都能命中；member 角色看不到监控行（无 actor），只剩文章类日期。
const USAGE_PATTERN = [
  [0, 1, 12],
  [1, 0, 14],
  [2, 2, 11],
  [4, 1, 9],
  [5, 0, 13],
  [7, 3, 10],
  [9, 1, 12],
  [11, 0, 8],
  [13, 2, 14],
  [16, 1, 10],
]
const byCreditsDesc = (a, b) =>
  b.credits - a.credits ||
  a.type.localeCompare(b.type) ||
  String(a.platformKey ?? '').localeCompare(String(b.platformKey ?? ''))
/** 提问监控按平台分条：豆包 6 成、其余归 DeepSeek；最早一天的流水取不到平台（platformKey 为空）。 */
const checksByPlatform = ({ offset, checks }) => {
  if (offset === 16) return [[null, checks]]
  const doubao = Math.ceil(checks * 0.6)
  return [
    ['doubao', doubao],
    ['deepseek', checks - doubao],
  ].filter(([, count]) => count > 0)
}

function usage(url) {
  if (TEAM_ROLE === 'viewer') return fail(403, 'CONTENT_FORBIDDEN', '当前角色无权查看积分用量。')
  const params = url.searchParams
  const from = parseDay(params.get('from'), 'from')
  if (from.error) return from.error
  const to = parseDay(params.get('to'), 'to')
  if (to.error) return to.error
  const zone = resolveZone(params.get('timeZone'))
  if (zone.error) return zone.error
  const today = localDayNumber(Date.now(), zone.zone)
  const toDay = to.day ?? today
  const fromDay = from.day ?? toDay - 29
  if (fromDay > toDay || toDay - fromDay + 1 > 366)
    return fail(400, 'INVALID_TIME_RANGE', '日期范围必须递增且不超过 366 天。')
  // 未来日期没有消耗：以 min(结束日, 今天) 为锚点向前生成。
  const anchor = Math.min(toDay, today)
  const days = TEAM_EMPTY
    ? []
    : USAGE_PATTERN.map(([offset, articles, checks]) => ({
        day: anchor - offset,
        offset,
        articles,
        checks,
      }))
        .filter((entry) => entry.day >= fromDay && entry.day <= toDay)
        .sort((a, b) => a.day - b.day)
        .map((entry) => {
          const items = []
          if (entry.articles)
            items.push({
              type: 'article_generation',
              platformKey: null,
              credits: entry.articles * 100,
              count: entry.articles,
            })
          if (entry.checks && TEAM_ROLE !== 'member')
            for (const [platformKey, count] of checksByPlatform(entry))
              items.push({
                type: 'prompt_monitoring',
                platformKey,
                credits: count * UNIT_PRICE,
                count,
              })
          items.sort(byCreditsDesc)
          return {
            date: isoDate(entry.day),
            items,
            total: items.reduce((sum, item) => sum + item.credits, 0),
          }
        })
        .filter((day) => day.items.length > 0)
  const byType = new Map()
  for (const day of days)
    for (const item of day.items) {
      const key = `${item.type}|${item.platformKey ?? ''}`
      const total = byType.get(key) ?? { ...item, credits: 0, count: 0 }
      total.credits += item.credits
      total.count += item.count
      byType.set(key, total)
    }
  const totals = [...byType.values()].sort(byCreditsDesc)
  return ok({
    from: isoDate(fromDay),
    to: isoDate(toDay),
    timeZone: zone.zone,
    days,
    totals,
    totalCredits: totals.reduce((sum, item) => sum + item.credits, 0),
    activeDays: days.length,
    // 最近一笔结算不受区间限制：两小时前的一篇文章生成。
    latest: TEAM_EMPTY
      ? null
      : {
          type: 'article_generation',
          platformKey: null,
          credits: 100,
          occurredAt: iso(Date.now() - 2 * 3600000),
        },
  })
}

// ---------- 路由 ----------

// 本任务夹具：BRAND_FIXTURE_RECOGNITION=unavailable|timeout|invalid|slow；
// SUBSCRIPTION_FIXTURE_ONBOARDING=1 + TEAM_FIXTURE_EMPTY=1 可走查首次纯文字引导。
// 返回值是固定资料场景，不访问 URL、不调用 Luna、不连接业务库。
const createdRequests = new Map()
const onboardingProgress = new Map()
let firstBrandId = null
let onboardingCompleted = false
const progressOf = (siteId) =>
  onboardingProgress.get(siteId) ?? {
    siteId,
    currentStep: 'select_prompts',
    selectedPromptLimit: 5,
    completed: false,
    updatedAt: nowIso(),
    draft: null,
  }
function createBrand(body) {
  if (TEAM_ROLE === 'viewer' || SUBSCRIPTION_ROLE === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色不能创建品牌。')
  const name = String(body?.name ?? '').trim(),
    description = String(body?.description ?? '').trim()
  const primaryDomain =
    String(body?.primaryDomain ?? '')
      .trim()
      .toLowerCase() || null
  if (!name || name.length > 200) return fail(400, 'INVALID_NAME', '名称长度必须为 1–200。')
  if (!description || description.length > 2000)
    return fail(400, 'INVALID_DESCRIPTION', '品牌介绍长度必须为 1–2000。')
  const payload = {
    name,
    description,
    primaryDomain,
    aliases: body.aliases ?? [],
    defaultCountry: body.defaultCountry ?? 'CN',
    defaultLocale: body.defaultLocale ?? 'zh-CN',
    timeZone: body.timeZone ?? DEFAULT_ZONE,
  }
  const hash = JSON.stringify(payload),
    key = body.creationRequestId
  if (key && createdRequests.has(key)) {
    const prior = createdRequests.get(key)
    return prior.hash === hash
      ? ok(brandView(findBrand(prior.siteId)), 201)
      : fail(409, 'BRAND_CREATE_IDEMPOTENCY_CONFLICT', '相同创建标识不能用于不同品牌资料。')
  }
  const subscription = subscriptionView(),
    current = teamBrands.filter((item) => item.status === 'active').length
  const limit = subscription.plan.limits.maxBrands
  if (limit !== null && current >= limit)
    return fail(409, 'PLAN_LIMIT_EXCEEDED', '已达到品牌数量上限。', {
      planCode: subscription.plan.code,
      limit: 'brands',
      limitValue: limit,
      currentValue: current,
    })
  if (primaryDomain && teamBrands.some((brand) => brand.primaryDomain === primaryDomain))
    return fail(409, 'PRIMARY_DOMAIN_CONFLICT', '该域名已用于其他品牌。')
  const siteId = randomUUID(),
    now = nowIso()
  const created = {
    ...payload,
    siteId,
    additionalDomains: [],
    status: 'active',
    includeSubdomains: true,
    reportTitle: null,
    remark: null,
    subjectConfigVersion: 1,
    targetConfigVersion: 1,
    createdAt: now,
    updatedAt: now,
  }
  teamBrands.push(created)
  competitors.set(siteId, [])
  siteTargets.set(siteId, { configVersion: 1, rows: [] })
  monitoringFollows.set(siteId, true)
  monitoringStarted.set(siteId, false)
  if (key) createdRequests.set(key, { hash, siteId })
  if (env.SUBSCRIPTION_FIXTURE_ONBOARDING === '1' && !firstBrandId) firstBrandId = siteId
  setFixtureBrandUsage(current + 1)
  return ok(brandView(created), 201)
}
function recognizeBrand(body) {
  if (TEAM_ROLE === 'viewer' || SUBSCRIPTION_ROLE === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色不能识别品牌。')
  const description = String(body?.description ?? '').trim(),
    sourceUrl = String(body?.url ?? '').trim(),
    name = String(body?.name ?? '').trim()
  if (
    (!description && !sourceUrl && !name) ||
    description.length > 4000 ||
    sourceUrl.length > 2000 ||
    name.length > 200
  )
    return fail(400, 'INVALID_BRAND_RECOGNITION_REQUEST', '请提供有效的介绍材料或网址。')
  if (sourceUrl) {
    try {
      const url = new URL(sourceUrl)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
        throw new Error()
      if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[?::1)/.test(url.hostname) && !name)
        return fail(
          422,
          'BRAND_SOURCE_UNAVAILABLE',
          '未能搜索或读取到品牌资料，请粘贴介绍文字或手动填写。',
        )
    } catch {
      return fail(400, 'INVALID_BRAND_RECOGNITION_REQUEST', '资料网址格式不正确。')
    }
  }
  if (env.BRAND_FIXTURE_RECOGNITION === 'unavailable')
    return fail(503, 'BRAND_RECOGNITION_NOT_CONFIGURED', '品牌识别尚未配置，可手动填写。')
  if (env.BRAND_FIXTURE_RECOGNITION === 'timeout')
    return fail(504, 'BRAND_RECOGNITION_TIMEOUT', '品牌识别超时。')
  if (env.BRAND_FIXTURE_RECOGNITION === 'invalid')
    return fail(502, 'BRAND_RECOGNITION_INVALID_OUTPUT', '识别结果格式无效，请重试。')
  return ok({
    name: '澄光照明',
    description: '澄光照明提供室内照明设计与灯具定制服务，面向住宅和商业空间客户。',
    primaryDomain: null,
    aliases: ['澄光'],
    warnings: ['资料中未找到可确认的官网，请留空或人工补充。'],
    provider: 'openai-compatible',
    model: 'gpt-6-luna',
    sources: name
      ? [{ title: '澄光照明 - 室内照明设计', url: 'https://chengguang.example.test/about' }]
      : [],
  })
}
function onboardingRoute(method, path, body) {
  if (env.SUBSCRIPTION_FIXTURE_ONBOARDING !== '1') return null
  if (method === 'GET' && path === '/onboarding')
    return ok({
      tenantId: 'tenant-a',
      tenant: {
        tenantId: 'tenant-a',
        tenantName: '测试团队',
        role: SUBSCRIPTION_ROLE,
        status: 'active',
      },
      brand: firstBrandId ? brandView(findBrand(firstBrandId)) : null,
      progress: firstBrandId ? progressOf(firstBrandId) : null,
      teamConfigured: true,
      required: !onboardingCompleted,
    })
  const draftMatch = /^\/onboarding\/([^/]+)\/draft$/.exec(path)
  if (draftMatch && method === 'PUT') {
    if (!findBrand(draftMatch[1])) return fail(404, 'RESOURCE_NOT_FOUND', '品牌不存在。')
    const progress = {
      ...progressOf(draftMatch[1]),
      currentStep: body.currentStep,
      draft: body,
      updatedAt: nowIso(),
    }
    onboardingProgress.set(draftMatch[1], progress)
    return ok(progress)
  }
  const completion = /^\/onboarding\/brands\/([^/]+)\/complete$/.exec(path)
  if (completion && method === 'POST') {
    const brand = findBrand(completion[1])
    if (!brand) return fail(404, 'RESOURCE_NOT_FOUND', '品牌不存在。')
    const progress = {
      ...progressOf(brand.siteId),
      currentStep: 'completed',
      completed: true,
      draft: body,
      updatedAt: nowIso(),
    }
    onboardingProgress.set(brand.siteId, progress)
    onboardingCompleted = true
    return ok({
      brand: brandView(brand),
      progress,
      promptsCreated: body.prompts?.length ?? 0,
      competitorsCreated: body.competitors?.length ?? 0,
    })
  }
  if (/^\/sites\/[^/]+\/brand-research$/.test(path) && method === 'POST')
    return fail(
      503,
      'RESEARCH_PROVIDER_NOT_CONFIGURED',
      '夹具未调用真实研究模型，可手动添加监控提问。',
    )
  return null
}

/** 返回 { status, body } 或 null（不属于本夹具的路径）。 */
export function handleTeam(method, path, url, body) {
  if (path === '/brands/recognize' && method === 'POST') return recognizeBrand(body)
  if ((path === '/sites' || path === '/onboarding/brands') && method === 'POST')
    return createBrand(body)
  const onboarding = onboardingRoute(method, path, body)
  if (onboarding) return onboarding
  if (path === '/team/summary' && method === 'GET') return summary(url)
  if (path === '/team/monitoring-config' && method === 'GET') return ok(monitoringConfigView())
  if (path === '/team/monitoring-config' && method === 'PUT') return putMonitoringConfig(body)
  if (path === '/team/monitoring-config/estimate' && method === 'POST')
    return estimateMonitoringConfig(body)
  if (path === '/credits/usage' && method === 'GET') return usage(url)
  if (path === '/collection-targets' && method === 'GET') return ok({ platforms: listedPlatforms })
  if (path === '/sites' && method === 'GET') return listBrands(url)
  const site = /^\/sites\/([^/]+)(\/.*)?$/.exec(path)
  if (!site) return null
  const rest = site[2] ?? ''
  const competitorMatch = /^\/competitors\/([^/]+)$/.exec(rest)
  const owned =
    rest === '' ||
    rest === '/onboarding-settings' ||
    rest === '/competitors' ||
    rest === '/targets' ||
    rest === '/targets/estimate' ||
    rest === '/targets/follow-default' ||
    competitorMatch !== null
  if (!owned) return null
  const brand = findBrand(site[1])
  if (!brand) return fail(404, 'RESOURCE_NOT_FOUND', '工作区不存在。')
  if (rest === '' && method === 'GET') return ok(brandView(brand))
  if ((rest === '' || rest === '/onboarding-settings') && method === 'PATCH')
    return patchBrand(brand, body)
  if (rest === '/competitors' && method === 'GET')
    return ok({
      items: competitors.get(brand.siteId).map((item) => ({ ...item })),
      nextCursor: null,
    })
  if (rest === '/competitors' && method === 'POST') return createCompetitor(brand, body)
  if (competitorMatch && method === 'PATCH')
    return updateCompetitor(brand, competitorMatch[1], body)
  if (rest === '/targets' && method === 'GET') return ok(targetsView(brand.siteId))
  if (rest === '/targets' && method === 'PUT') return putTargets(brand, body)
  if (rest === '/targets/estimate' && method === 'POST') return estimateTargets(brand, body)
  if (rest === '/targets/follow-default' && method === 'POST') return followDefault(brand, body)
  return null
}
