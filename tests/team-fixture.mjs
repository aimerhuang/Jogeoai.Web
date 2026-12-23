// 团队管理（团队视图 / 计量中心 / 团队设置 / 品牌管理）浏览器冒烟夹具（内存），由 tests/dashboard-smoke-server.mjs 挂载。
// 字段名、枚举 JSON 名与错误体 { error: { code, message, details? } } 按 Jogeoai.Api 的 TeamController /
// CreditsController / ManagementController 复刻：TeamSummaryView、CreditUsageView、BrandView（含 remark / description）、
// CompetitorView、SiteTargetsView、CollectionTargetView。数据为测试夹具，不连接业务库、不调用模型。
//
// 环境变量（在冒烟服务器进程上设置）：
//   TEAM_FIXTURE_ROLE=admin|member|viewer   /credits/usage 的角色：viewer → 403 CONTENT_FORBIDDEN；member 只含本人发起的
//                                           文章类消耗（监控流水无 actor，与后端一致）；默认 admin（全租户）
//   TEAM_FIXTURE_EMPTY=1                    团队没有品牌、没有积分消耗（空态走查）
//   TEAM_FIXTURE_ALL_AVAILABLE=1            目录中所有 API Provider 都可用（默认 Kimi 不可用，用于「暂不可用」行）
//   TEAM_FIXTURE_APP=1                      开放 App 渠道，保留 6 个可用平台、1 个不可用平台和已选豆包 App 目标；
//                                           只有豆包 App 提供深度思考（[fast, deep]，加收 5 积分），其余平台只有快速；
//                                           brand-a 另有一个已保存为深度、但平台已不提供深度思考的元宝 App 目标（D9 走查）
//   TEAM_FIXTURE_ALL_UNAVAILABLE=1          所有 API 行不可用，已启用的旧配置仍可取消
//   TEAM_FIXTURE_NO_SELECTED=1              清空初始监控单元格；与 ALL_UNAVAILABLE 组合走查空态，加 APP 可从零启用 App
//   TEAM_FIXTURE_TARGETS_CONFLICT=1         第一次 PUT /targets 模拟他人先保存（版本 +1、启用 Copilot）并返回 409
//   TEAM_FIXTURE_MONITORING_UNSAVED=1       团队从未保存过默认监控配置：configVersion = 0、cells 为主品牌（最早创建的启用品牌
//                                           brand-a，频率混合）当前启用的单元格（defaultSource = main_brand）；主品牌没有启用的单元格
//                                           （如加 NO_SELECTED）时为系统基线（ChatGPT 快速 1天1次，defaultSource = baseline）。
//                                           两个品牌都是单独配置（与后端 048 的 D4 归类一致；也用于「没有跟随品牌」走查）
//   TEAM_FIXTURE_MONITORING_CONFLICT=1      第一次 PUT /team/monitoring-config 模拟他人先保存（版本 +1、加 DeepSeek 快速并同步跟随品牌）、
//                                           第一次 POST /sites/{id}/targets/follow-default 模拟品牌目标先被修改（版本 +1），各返回一次 409
//   TEAM_FIXTURE_MONITORING_ESTIMATE_FAIL=1 POST /team/monitoring-config/estimate 返回 503（预估失败只隐藏积分区、不阻止保存）
//   TEAM_FIXTURE_WEB_OFF=1                  后台「网页采集」开关关闭：目录没有网页端（web_collector）行，站点目标与团队视图隐藏网页端行，
//                                           保存 scope=monitoring 时已有网页端目标原样保留（与后端 060 渠道关闭一致）；默认开启，
//                                           目录有 7 个国内平台的网页端行（含文心，全部可用、只有快速），brand-a 已保存 DeepSeek 网页端 1天1次
//   TEAM_FIXTURE_WEB_UNAVAILABLE=kimi,ernie 这些平台的网页入口不可用（目录 availability = unavailable，新启用返回 400 TARGET_NOT_ALLOWED）
//
// 团队监控配置的角色取 SUBSCRIPTION_FIXTURE_ROLE 与 TEAM_FIXTURE_ROLE 中较低者（默认 owner + admin → admin）：
// owner / admin 可改团队默认配置与预估；member 只能单独配置品牌与恢复跟随；viewer 全部只读（写接口 403 CONTENT_FORBIDDEN）。
//
// 本夹具接管 /sites 列表、/sites/{siteId}（GET / PATCH）、/sites/{siteId}/competitors（GET / POST / PATCH）、
// /sites/{siteId}/targets（GET / PUT，含 scope / answerMode / frequency / followsTeamDefault）、/sites/{siteId}/targets/estimate（POST）、
// /sites/{siteId}/targets/follow-default（POST）、/team/monitoring-config（GET / PUT）、/team/monitoring-config/estimate（POST）
// 与 /collection-targets（国外 6 个模型 + 6 个国内 API 模型 + 国内网页采集目标）；brand-a / brand-b 共用一套内存状态，
// brand-a 的初始目标保留原 dashboard 夹具的引擎与 targetId，并补充回答模式 / 频率走查场景（见 siteTargets）。
// 套餐上限（竞品）读取 subscription-fixture 的当前套餐；SUBSCRIPTION_FIXTURE_LIMIT=1 时由其 limitGuard 先拦截。
import { createHash, randomUUID } from 'node:crypto'
import { fixtureRoundMinutes } from './system-settings-fixture.mjs'
import {
  subscriptionView,
  setFixtureBrandUsage,
  SUBSCRIPTION_ROLE,
} from './subscription-fixture.mjs'

import { disabledChannels } from './model-config-fixture.mjs'

const env = process.env
const deviceFixture = env.TEAM_FIXTURE_CLORO_ANDROID === '1'
const supportsAndroid = (provider, engine) =>
  provider === 'cloro' && ['google-ai-mode', 'google-ai-overview'].includes(engine)
const visibleDevice = (row) => row.device !== 'android' || !disabledChannels().has('cloro_android')
const APP_OPEN = env.TEAM_FIXTURE_APP === '1'
const WEB_OFF = env.TEAM_FIXTURE_WEB_OFF === '1'
const WEB_UNAVAILABLE = String(env.TEAM_FIXTURE_WEB_UNAVAILABLE ?? '')
  .split(',')
  .map((code) => code.trim())
  .filter(Boolean)
const NO_SELECTED = env.TEAM_FIXTURE_NO_SELECTED === '1'
export const TEAM_ROLE = ['admin', 'member', 'viewer'].includes(env.TEAM_FIXTURE_ROLE)
  ? env.TEAM_FIXTURE_ROLE
  : 'admin'
export const TEAM_EMPTY = env.TEAM_FIXTURE_EMPTY === '1'

const DAY = 86400000
const DEFAULT_ZONE = 'Asia/Shanghai'
const PROVIDERS = [
  'cloro',
  'doubao_api',
  'deepseek_api',
  'packy_qwen',
  'packy_glm',
  'packy_kimi',
  'packy_yuanbao',
  'domestic_collector',
  ...(APP_OPEN ? ['app_collector'] : []),
  ...(WEB_OFF ? [] : ['web_collector']),
]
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

// ---------- 目录（CollectionTargetView，targetId 为空） ----------

// 与后端 AnswerProviderDefinition 一致的 API 回答 Provider：引擎、采集模式、固定地区、支持 / 默认回答模式。
// 默认模式发布后不改（豆包、元宝为 deep，其余 fast）；目标键只有非默认模式才追加 |mode。
const CLORO_ENGINES = [
  'chatgpt',
  'perplexity',
  'copilot',
  'gemini',
  'google-ai-mode',
  'google-ai-overview',
]
const API_PROVIDERS = [
  {
    provider: 'cloro',
    engines: CLORO_ENGINES,
    captureMode: 'scraped',
    evidenceClass: 'observed_surface',
    country: 'US',
    locale: 'en-US',
    supported: ['fast'],
    defaultMode: 'fast',
  },
  {
    provider: 'doubao_api',
    engines: ['doubao'],
    captureMode: 'api',
    evidenceClass: 'api_response',
    country: 'CN',
    locale: 'zh-CN',
    supported: ['fast', 'deep'],
    defaultMode: 'deep',
    pinned: true,
  },
  {
    provider: 'deepseek_api',
    engines: ['deepseek'],
    captureMode: 'api',
    evidenceClass: 'api_response',
    country: 'CN',
    locale: 'zh-CN',
    supported: ['fast', 'deep'],
    defaultMode: 'fast',
    pinned: true,
  },
  {
    provider: 'packy_qwen',
    engines: ['qwen'],
    captureMode: 'api',
    evidenceClass: 'api_response',
    country: 'CN',
    locale: 'zh-CN',
    supported: ['fast', 'deep'],
    defaultMode: 'fast',
    pinned: true,
  },
  {
    provider: 'packy_glm',
    engines: ['zhipu_qingyan'],
    captureMode: 'api',
    evidenceClass: 'api_response',
    country: 'CN',
    locale: 'zh-CN',
    supported: ['fast'],
    defaultMode: 'fast',
    pinned: true,
  },
  {
    provider: 'packy_kimi',
    engines: ['kimi'],
    captureMode: 'api',
    evidenceClass: 'api_response',
    country: 'CN',
    locale: 'zh-CN',
    supported: ['fast', 'deep'],
    defaultMode: 'fast',
    pinned: true,
  },
  {
    provider: 'packy_yuanbao',
    engines: ['tencent_yuanbao'],
    captureMode: 'api',
    evidenceClass: 'api_response',
    country: 'CN',
    locale: 'zh-CN',
    supported: ['deep'],
    defaultMode: 'deep',
    pinned: true,
  },
]
const appDefinition = {
  provider: 'app_collector',
  engines: ['doubao', 'deepseek', 'tencent_yuanbao', 'qwen', 'kimi', 'zhipu_qingyan', 'ernie'],
  captureMode: 'app',
  evidenceClass: 'observed_surface',
  country: 'CN',
  locale: 'zh-CN',
  supported: ['fast'],
  defaultMode: 'fast',
  pinned: true,
}
const isApp = (item) => item?.provider?.trim().toLowerCase() === appDefinition.provider
// 网页端（网页节点，12-21-web-channel-monitoring）：面向全部租户、不受 App 开放名单影响；7 个国内平台（含文心），
// 每个平台一个目标，只有快速回答，不占每日监控 20 个目标的名额；与后端 WebChannelDefinition 同序（= App 平台顺序）。
const webDefinition = {
  provider: 'web_collector',
  engines: ['doubao', 'deepseek', 'tencent_yuanbao', 'qwen', 'kimi', 'zhipu_qingyan', 'ernie'],
  captureMode: 'consumer_web',
  evidenceClass: 'observed_surface',
  country: 'CN',
  locale: 'zh-CN',
  supported: ['fast'],
  defaultMode: 'fast',
  pinned: true,
}
const isWeb = (item) => item?.provider?.trim().toLowerCase() === webDefinition.provider
/** 「按平台启用」的目标（App 与网页端）：不计入 API 的 30 / 20 个目标上限。 */
const isPlatformTarget = (item) => isApp(item) || isWeb(item)
/** 网页采集开关关闭时网页端行对用户隐藏（仍按存储原样保留）；安卓行按 Cloro 安卓开关。 */
const visibleRow = (row) => visibleDevice(row) && !(WEB_OFF && isWeb(row))
// 与后端 075 的平台开关一致：只有开关打开的平台在目录里提供深度思考（[fast, deep] + deepThinkingExtraCredits）。
// 夹具只打开豆包；深度思考是 App 目标的属性（answer_mode = deep），目标键不带模式段。
const APP_DEEP_ENGINES = ['doubao']
const APP_DEEP_EXTRA_CREDITS = 5
const appOffersDeep = (engine) => APP_DEEP_ENGINES.includes(engine)
const appDeepFields = (engine) =>
  appOffersDeep(engine)
    ? { supportedAnswerModes: ['fast', 'deep'], deepThinkingExtraCredits: APP_DEEP_EXTRA_CREDITS }
    : { supportedAnswerModes: ['fast'] }
/**
 * App 回答模式校验（与后端 EnsureAppDeepAllowed 一致）：只接受 fast / deep；以深度启用而平台不提供深度思考 → 400，
 * 保存前已经启用且为深度的平台例外（D9：保持深度，可以取消，不能新开启）；未启用的深度目标照收。
 */
function appModeError(engine, mode, enabled, previous) {
  if (mode === null || mode === 'fast') return null
  if (mode !== 'deep')
    return fail(
      400,
      'ANSWER_MODE_UNSUPPORTED',
      `${appDefinition.provider} 不支持回答模式 ${mode}。`,
    )
  if (enabled === false || appOffersDeep(engine)) return null
  if (
    previous.some(
      (row) =>
        isApp(row) && row.engine === engine && row.enabled !== false && row.answerMode === 'deep',
    )
  )
    return null
  return fail(400, 'ANSWER_MODE_UNSUPPORTED', '该平台的 App 暂不提供深度思考。')
}
const definitionOf = (provider) =>
  APP_OPEN && provider === appDefinition.provider
    ? appDefinition
    : provider === webDefinition.provider
      ? webDefinition
      : (API_PROVIDERS.find((item) => item.provider === provider) ?? null)
// Kimi 的 PackyAPI 凭据未配置：目录 availability = unavailable（弹窗中整行置灰「暂不可用」）。
// TEAM_FIXTURE_ALL_AVAILABLE=1 时全部可用。
const UNAVAILABLE_PROVIDERS =
  env.TEAM_FIXTURE_ALL_UNAVAILABLE === '1'
    ? API_PROVIDERS.map((item) => item.provider)
    : env.TEAM_FIXTURE_ALL_AVAILABLE === '1'
      ? []
      : ['packy_kimi']
const DOMESTIC_PLATFORMS = [
  ['deepseek', 'DeepSeek', true],
  ['doubao', '豆包', true],
  ['ernie', '文心', false],
  ['kimi', 'Kimi', true],
  ['qwen', '通义千问', true],
  ['tencent_yuanbao', '腾讯元宝', true],
  ['zhipu_qingyan', '智谱清言', true],
]
// 与后端 EngineDisplayName 一致：国内引擎映射中文名，Cloro 为引擎代码。
const ENGINE_NAMES = {
  doubao: '豆包',
  deepseek: 'DeepSeek',
  qwen: '通义千问',
  zhipu_qingyan: '智谱清言',
  kimi: 'Kimi',
  tencent_yuanbao: '腾讯元宝',
  ernie: '文心一言',
}
const engineDisplayName = (engine) => ENGINE_NAMES[engine] ?? engine
const appDisplayName = (engine) =>
  engine === 'qwen' ? '千问' : engine === 'ernie' ? '文心一言' : engineDisplayName(engine)
/** 存储形态的回答模式：与默认模式相同折叠为 null（site_targets.answer_mode）。 */
const storedMode = (provider, mode) => {
  const definition = definitionOf(provider)
  return !mode || !definition || mode === definition.defaultMode ? null : mode
}
/** 与后端 CollectionIdentity.TargetKey 同形（SHA-256 十六进制）：默认模式不带模式段，与旧键逐字节一致。 */
export const fixtureTargetKey = (row) => {
  // App 目标键不带模式段：快速与深度思考是同一个目标。
  const mode = isApp(row) ? null : storedMode(row.provider, row.answerMode)
  return createHash('sha256')
    .update(
      `${row.provider}|${row.engine}|${row.captureMode}|${row.country}|${row.locale}${mode ? `|${mode}` : ''}${row.device === 'android' ? '|device=android' : ''}`,
    )
    .digest('hex')
}

// 与后端 GetTargetCatalogAsync 一致：Cloro 引擎 → 其他 API Provider（注册顺序）→ 国内平台按 code 升序。
export const targetCatalog = [
  ...API_PROVIDERS.flatMap((definition) =>
    definition.engines.map((engine) => ({
      targetId: null,
      provider: definition.provider,
      engine,
      displayName: engineDisplayName(engine),
      captureMode: definition.captureMode,
      evidenceClass: definition.evidenceClass,
      country: definition.country,
      locale: definition.locale,
      enabled: true,
      availability: UNAVAILABLE_PROVIDERS.includes(definition.provider)
        ? 'unavailable'
        : 'available',
      answerCapability: 'supported',
      citationCapability: 'conditional',
      searchQueryCapability: 'conditional',
      targetKey: fixtureTargetKey({ ...definition, engine, answerMode: null }),
      monitoringEligible: true,
      supportedAnswerModes: [...definition.supported],
      defaultAnswerMode: definition.defaultMode,
      answerMode: null,
      frequency: null,
      frequencyAnchor: null,
    })),
  ),
  // 国内网页采集：monitoringEligible=false（弹窗与平台范围选择器都不显示），没有能力表按 [fast]。
  ...DOMESTIC_PLATFORMS.map(([code, name, enabled]) => ({
    targetId: null,
    provider: 'domestic_collector',
    engine: code,
    displayName: name,
    captureMode: 'consumer_web',
    evidenceClass: 'observed_surface',
    country: 'CN',
    locale: 'zh-CN',
    enabled,
    availability: enabled ? 'available' : 'unavailable',
    answerCapability: 'supported',
    citationCapability: 'conditional',
    searchQueryCapability: 'unknown',
    targetKey: fixtureTargetKey({
      provider: 'domestic_collector',
      engine: code,
      captureMode: 'consumer_web',
      country: 'CN',
      locale: 'zh-CN',
    }),
    monitoringEligible: false,
    supportedAnswerModes: ['fast'],
    defaultAnswerMode: 'fast',
    answerMode: null,
    frequency: null,
    frequencyAnchor: null,
  })),
]
if (deviceFixture) {
  for (const desktop of targetCatalog.filter((row) => supportsAndroid(row.provider, row.engine))) {
    desktop.device = 'desktop'
    const android = { ...desktop, device: 'android' }
    android.targetKey = fixtureTargetKey(android)
    targetCatalog.splice(targetCatalog.indexOf(desktop) + 1, 0, android)
  }
}
if (APP_OPEN) {
  for (const row of targetCatalog)
    row.channel = row.provider === 'domestic_collector' ? 'web' : 'api'
  for (const engine of appDefinition.engines) {
    const enabled = engine !== 'ernie'
    const surface = {
      provider: appDefinition.provider,
      engine,
      captureMode: 'app',
      country: 'CN',
      locale: 'zh-CN',
    }
    targetCatalog.push({
      ...surface,
      targetKey: fixtureTargetKey(surface),
      targetId: null,
      displayName: appDisplayName(engine),
      enabled,
      availability: enabled ? 'available' : 'unavailable',
      evidenceClass: 'observed_surface',
      answerCapability: 'supported',
      citationCapability: 'conditional',
      searchQueryCapability: 'conditional',
      monitoringEligible: true,
      ...appDeepFields(engine),
      defaultAnswerMode: 'fast',
      answerMode: null,
      frequency: null,
      frequencyAnchor: null,
      channel: 'app',
      // 与后端一致：App 支持全部三档频率，目录不再声明固定频率。
      fixedFrequency: null,
      unavailableReason: enabled
        ? null
        : { code: 'APP_CONTENT_UNREADABLE', message: 'App 内容无法读取' },
    })
  }
}
// 网页端目录段：网页采集开关打开时（默认）每个平台一行，全部租户可见，与 App 段同样排在最后；channel 恒为 web。
if (!WEB_OFF)
  for (const engine of webDefinition.engines) {
    const available = !WEB_UNAVAILABLE.includes(engine)
    const surface = {
      provider: webDefinition.provider,
      engine,
      captureMode: webDefinition.captureMode,
      country: 'CN',
      locale: 'zh-CN',
    }
    targetCatalog.push({
      ...surface,
      targetKey: fixtureTargetKey(surface),
      targetId: null,
      displayName: engineDisplayName(engine),
      enabled: available,
      availability: available ? 'available' : 'unavailable',
      evidenceClass: webDefinition.evidenceClass,
      answerCapability: 'supported',
      citationCapability: 'conditional',
      searchQueryCapability: 'conditional',
      monitoringEligible: true,
      supportedAnswerModes: ['fast'],
      defaultAnswerMode: 'fast',
      answerMode: null,
      frequency: null,
      frequencyAnchor: null,
      channel: 'web',
      fixedFrequency: null,
      unavailableReason: available
        ? null
        : { code: 'WEB_ENTRY_DISABLED', message: '网页入口已停用' },
    })
  }
const inCatalog = (provider, engine) =>
  targetCatalog.some((row) => row.provider === provider && row.engine === engine)

// ---------- 站点目标（SiteTargetsView） ----------

// 每天只有一轮监控，频率只有三档（已取消的 twice_daily、every_other_day 写入返回 400）。
const FREQUENCIES = ['daily', 'every_three_days', 'weekly']
const WEEKLY_RUNS = {
  daily: 7,
  every_three_days: 7 / 3,
  weekly: 1,
}
/** 有锚点的频率（首次启用或改为其中之一时写锚点）。 */
const ANCHORED = ['every_three_days', 'weekly']
/** 周期天数（App 截止与下一次时隙，都在每日监控时刻，时刻见 system-settings-fixture）。 */
const CYCLE_DAYS = { daily: 1, every_three_days: 3, weekly: 7 }
const UNIT_PRICE = 10
const SAMPLE_COUNT = 1
const todayLocal = () => isoDate(localDayNumber(Date.now(), DEFAULT_ZONE))

const targetRow = (targetId, provider, engine, enabled, answerMode = null, frequency = 'daily') => {
  const definition = definitionOf(provider)
  return {
    targetId,
    provider,
    engine,
    captureMode: definition?.captureMode ?? 'consumer_web',
    country: definition?.country ?? 'CN',
    locale: definition?.locale ?? 'zh-CN',
    enabled,
    // 存储形态：默认模式为 null。
    answerMode: storedMode(provider, answerMode),
    frequency,
    frequencyAnchor: enabled && ANCHORED.includes(frequency) ? todayLocal() : null,
  }
}
/**
 * siteId → { configVersion, items }。brand-a 覆盖弹窗走查场景：
 * ChatGPT 1次/天、Gemini 1次/周、Google AI Overview 1次/天、Copilot 停用；豆包 深度 3天1次 + 快速 1天1次（两种模式）；
 * DeepSeek 快速 1次/天；Kimi 快速（Provider 不可用，保留勾选并提示不会采集）；两个国内网页采集目标（弹窗中隐藏，保存不受影响）。
 */
const siteTargets = new Map([
  [
    'brand-a',
    {
      configVersion: 1,
      items: [
        targetRow('t1', 'cloro', 'chatgpt', true),
        targetRow('t2', 'cloro', 'gemini', true, 'fast', 'weekly'),
        targetRow('t3', 'cloro', 'copilot', false),
        targetRow('t7', 'cloro', 'google-ai-overview', true),
        ...(deviceFixture
          ? [{ ...targetRow('t7-android', 'cloro', 'google-ai-overview', true), device: 'android' }]
          : []),
        targetRow('t4', 'doubao_api', 'doubao', true, 'deep', 'every_three_days'),
        targetRow('t8', 'doubao_api', 'doubao', true, 'fast', 'daily'),
        targetRow('t9', 'deepseek_api', 'deepseek', true, 'fast', 'daily'),
        targetRow('t10', 'packy_kimi', 'kimi', true, 'fast', 'daily'),
        targetRow('t5', 'domestic_collector', 'tencent_yuanbao', true),
        targetRow('t6', 'domestic_collector', 'deepseek', true),
        // 网页端：DeepSeek 网页端 1天1次（网页采集开关关闭时隐藏但保留）。
        targetRow('t11', 'web_collector', 'deepseek', true),
      ],
    },
  ],
  ['brand-b', { configVersion: 1, items: [targetRow('tb1', 'doubao_api', 'doubao', true)] }],
])
// 初始豆包 App 周期已有记录；本次新启用的平台尚无周期覆盖，预估首次时间为当前时刻。
const coveredApp = new Map()
const eligible = (row) => definitionOf(row.provider) !== null
if (APP_OPEN) {
  for (const [siteId, state] of siteTargets) {
    state.items.push(
      targetRow(`${siteId}-app-doubao`, 'app_collector', 'doubao', true, 'fast', 'weekly'),
    )
    // D9：元宝 App 已保存为深度思考，但平台已不提供深度思考（目录只有快速）。
    if (siteId === 'brand-a')
      state.items.push(
        targetRow(
          `${siteId}-app-yuanbao`,
          'app_collector',
          'tencent_yuanbao',
          true,
          'deep',
          'weekly',
        ),
      )
    coveredApp.set(siteId, new Set(NO_SELECTED ? [] : ['doubao']))
  }
}
if (NO_SELECTED) {
  for (const state of siteTargets.values())
    state.items = state.items.filter((row) => !eligible(row))
}
// 与后端 GetSiteTargetsAsync 一致：availability 取启用状态（Provider 可用性只在目录中）；answerMode 解析为非空。
const targetView = (row) => {
  const definition = definitionOf(row.provider)
  const app = isApp(row) && targetCatalog.find((item) => isApp(item) && item.engine === row.engine)
  const web = isWeb(row)
  const webEntry = web && targetCatalog.find((item) => isWeb(item) && item.engine === row.engine)
  return {
    targetId: row.targetId,
    ...(row.provider === 'cloro' && { device: row.device ?? 'desktop' }),
    provider: row.provider,
    engine: row.engine,
    displayName: app ? app.displayName : engineDisplayName(row.engine),
    captureMode: row.captureMode,
    evidenceClass: definition?.evidenceClass ?? 'observed_surface',
    country: row.country,
    locale: row.locale,
    enabled: row.enabled,
    availability: row.enabled
      ? app?.availability || (webEntry && webEntry.availability) || 'available'
      : 'disabled',
    answerCapability: 'supported',
    citationCapability: 'conditional',
    searchQueryCapability: definition ? 'conditional' : 'unknown',
    targetKey: fixtureTargetKey(row),
    // 仅已注册的 API 回答 Provider 参与每日监控。
    monitoringEligible: eligible(row),
    // App 行与目录一致：提供深度思考的平台为 [fast, deep] 并带加收积分。
    ...(app
      ? appDeepFields(row.engine)
      : { supportedAnswerModes: definition ? [...definition.supported] : ['fast'] }),
    defaultAnswerMode: definition?.defaultMode ?? 'fast',
    answerMode: row.answerMode ?? definition?.defaultMode ?? 'fast',
    frequency: row.frequency ?? 'daily',
    frequencyAnchor: row.frequencyAnchor ?? null,
    ...(APP_OPEN || web ? { channel: app ? 'app' : web ? 'web' : definition ? 'api' : 'web' } : {}),
    ...(app ? { fixedFrequency: null, unavailableReason: app.unavailableReason } : {}),
    ...(web
      ? { fixedFrequency: null, unavailableReason: webEntry?.unavailableReason ?? null }
      : {}),
  }
}
/** 存储形态的站点目标（含开关关闭时对用户隐藏的行），只供测试核对「隐藏但保留」。 */
export const storedTargets = (siteId) =>
  (siteTargets.get(siteId)?.items ?? []).map((row) => ({ ...row }))
/** 品牌已启用、可参与每日监控的目标键（新增监测问题夹具的预估与平台范围校验使用）；includeApp = false 时只留 API（不含 App 与网页端）。 */
export const monitoringTargets = (siteId, includeApp = true) =>
  (siteTargets.get(siteId)?.items ?? [])
    .filter(
      (row) =>
        visibleRow(row) && row.enabled && eligible(row) && (includeApp || !isPlatformTarget(row)),
    )
    .map((row) => fixtureTargetKey(row))
const compareTargets = (a, b) =>
  Number(isApp(a)) - Number(isApp(b)) ||
  a.provider.localeCompare(b.provider) ||
  a.engine.localeCompare(b.engine) ||
  a.country.localeCompare(b.country) ||
  a.locale.localeCompare(b.locale) ||
  String(a.device ?? '').localeCompare(String(b.device ?? '')) ||
  String(a.answerMode ?? '').localeCompare(String(b.answerMode ?? ''))
const targetsView = (siteId) => {
  const state = siteTargets.get(siteId)
  return {
    configVersion: state.configVersion,
    items: state.items.filter(visibleRow).sort(compareTargets).map(targetView),
    followsTeamDefault: monitoringFollows.get(siteId) === true,
  }
}
/** 团队汇总的已启用目标：与后端一致按 Provider + 引擎去重（同一模型两种模式只出现一次）。 */
const enabledTargets = (siteId) => {
  const seen = new Set()
  return [...(siteTargets.get(siteId)?.items ?? [])]
    .sort(compareTargets)
    .filter((row) => row.enabled)
    .filter((row) => {
      const key = `${row.provider}|${row.engine}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map((row) => ({
      provider: row.provider,
      engine: row.engine,
      displayName: isApp(row) ? appDisplayName(row.engine) : engineDisplayName(row.engine),
    }))
}

/**
 * 目标写入的规范化与校验（与后端 NormalizeTarget / ValidateSiteTargetsWrite 同序）：数量 → scope → 逐项（Provider / 引擎 /
 * 地区、频率、回答模式）→ 含模式的键查重 → scope=monitoring 只收可监控目标 → 启用的监控目标 ≤ 20（enforceLimit）。
 */
/** 网页端：平台须在目录里；新启用（保存前未启用）不可用的平台返回 400（与 App 一致，已启用的可以保留或取消）。 */
function validateWebCell(item, previous) {
  const entry = targetCatalog.find((row) => isWeb(row) && row.engine === item.engine)
  if (
    !entry ||
    (item.enabled !== false &&
      entry.availability !== 'available' &&
      !previous.some((row) => isWeb(row) && row.engine === item.engine && row.enabled !== false))
  )
    return fail(400, 'TARGET_NOT_ALLOWED', '该平台的网页入口当前不可用。')
  return null
}

function validateAppCell(item, previous) {
  // 与后端一致：App 接受全部三档频率（省略按 daily），频率本身的取值由调用方按 FREQUENCIES 校验。
  const entry = targetCatalog.find((row) => isApp(row) && row.engine === item.engine)
  if (
    !entry ||
    (item.enabled !== false &&
      !entry.enabled &&
      !previous.some((row) => isApp(row) && row.engine === item.engine && row.enabled !== false))
  )
    return fail(400, 'TARGET_NOT_ALLOWED', '该平台的 App 入口当前不可用。')
  return null
}

function normalizeTargets(body, enforceLimit, previous) {
  const targets = body?.targets
  const appCount = APP_OPEN && Array.isArray(targets) ? targets.filter(isApp).length : 0
  const webCount = Array.isArray(targets) ? targets.filter(isWeb).length : 0
  if (
    !Array.isArray(targets) ||
    targets.length - appCount - webCount > 30 ||
    appCount > appDefinition.engines.length ||
    webCount > webDefinition.engines.length
  )
    return { error: fail(400, 'INVALID_TARGETS', '目标最多 30 个。') }
  const scope = body?.scope ?? 'all'
  if (scope !== 'all' && scope !== 'monitoring')
    return { error: fail(400, 'INVALID_TARGETS', 'scope 只支持 all 或 monitoring。') }
  const normalized = []
  for (const target of targets) {
    const provider = String(target?.provider ?? '')
      .trim()
      .toLowerCase()
    const engine = String(target?.engine ?? '')
      .trim()
      .toLowerCase()
    const captureMode = String(target?.captureMode ?? 'scraped')
      .trim()
      .toLowerCase()
    const country = String(target?.country ?? 'US')
      .trim()
      .toUpperCase()
    const locale = String(target?.locale ?? 'en-US').trim()
    if (!/^[A-Z]{2}$/.test(country))
      return { error: fail(400, 'INVALID_COUNTRY', 'country 必须为两位 ISO 国家代码。') }
    if (locale.length < 2 || locale.length > 16)
      return { error: fail(400, 'INVALID_LOCALE', 'locale 无效。') }
    const definition = definitionOf(provider)
    if (definition) {
      if (!definition.engines.includes(engine) || captureMode !== definition.captureMode)
        return { error: fail(400, 'TARGET_NOT_ALLOWED', '目标引擎或采集模式不受支持。') }
      if (definition.pinned && (country !== definition.country || locale !== definition.locale))
        return {
          error: fail(
            400,
            'TARGET_NOT_ALLOWED',
            `目标仅支持 ${definition.country}/${definition.locale}。`,
          ),
        }
    } else if (provider === 'domestic_collector') {
      if (captureMode !== 'consumer_web')
        return { error: fail(400, 'TARGET_NOT_ALLOWED', '国内目标只支持 consumer_web 模式。') }
    } else return { error: fail(400, 'TARGET_NOT_ALLOWED', 'Provider 不受支持。') }
    const frequency = target?.frequency ?? 'daily'
    if (!FREQUENCIES.includes(frequency))
      return {
        error: fail(
          400,
          'FREQUENCY_INVALID',
          'frequency 只支持 daily、every_three_days 或 weekly。',
        ),
      }
    const mode = target?.answerMode ?? null
    const supported = definition?.supported ?? ['fast']
    if (APP_OPEN && provider === appDefinition.provider) {
      const error = appModeError(engine, mode, target?.enabled !== false, previous)
      if (error) return { error }
    } else if (mode !== null && !supported.includes(mode))
      return { error: fail(400, 'ANSWER_MODE_UNSUPPORTED', `${provider} 不支持回答模式 ${mode}。`) }
    if (provider === appDefinition.provider) {
      const error = validateAppCell({ engine, frequency, enabled: target.enabled }, previous)
      if (error) return { error }
    }
    if (provider === webDefinition.provider) {
      const error = validateWebCell({ engine, enabled: target.enabled }, previous)
      if (error) return { error }
    }
    if (target.device === 'android' && (!deviceFixture || !supportsAndroid(provider, engine)))
      return { error: fail(400, 'DEVICE_NOT_SUPPORTED', '该平台不支持安卓设备。') }
    if (!visibleDevice(target) && target.enabled !== false)
      return { error: fail(400, 'CHANNEL_DISABLED', 'Cloro 手机 App（安卓）已关闭。') }
    normalized.push({
      ...(target.device === 'android' && { device: 'android' }),
      provider,
      engine,
      captureMode,
      country,
      locale,
      enabled: target?.enabled !== false,
      answerMode: storedMode(provider, mode),
      frequency,
      eligible: definition !== null,
    })
  }
  const keys = normalized.map(fixtureTargetKey)
  if (new Set(keys).size !== normalized.length)
    return { error: fail(400, 'DUPLICATE_TARGET', '同一 Target（含回答模式）不可重复。') }
  if (scope === 'monitoring' && normalized.some((target) => !target.eligible))
    return {
      error: fail(400, 'TARGET_NOT_ALLOWED', 'scope=monitoring 只能提交可参与每日监控的目标。'),
    }
  if (
    enforceLimit &&
    normalized.filter((t) => t.eligible && !isPlatformTarget(t) && t.enabled).length > 20
  )
    return {
      error: fail(
        400,
        'MONITORING_TOO_LARGE',
        '每日监控最多启用 20 个目标（同一模型的两种回答模式计为 2 个）。',
      ),
    }
  for (const target of normalized)
    if (!inCatalog(target.provider, target.engine))
      return { error: fail(400, 'TARGET_NOT_ALLOWED', '目标不在 Provider 目录中。') }
  return { scope, normalized }
}

let conflictSimulated = false
/** PUT /sites/{siteId}/targets：scope=monitoring 只替换可监控目标，国内网页采集目标保持原状；成功后品牌改为单独配置。 */
function putTargets(brand, body) {
  if (monitoringRole() === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色无权修改监控目标。')
  const result = normalizeTargets(body, true, siteTargets.get(brand.siteId).items)
  if (result.error) return result.error
  const { scope, normalized } = result
  if (brand.status !== 'active') return fail(404, 'RESOURCE_NOT_FOUND', '工作区已归档。')
  const state = siteTargets.get(brand.siteId)
  if (env.TEAM_FIXTURE_TARGETS_CONFLICT === '1' && !conflictSimulated) {
    conflictSimulated = true
    const copilot = state.items.find((row) => row.provider === 'cloro' && row.engine === 'copilot')
    if (copilot) copilot.enabled = true
    state.configVersion++
    brand.targetConfigVersion = state.configVersion
  }
  if (Number(body?.expectedVersion) !== state.configVersion)
    return fail(409, 'CONFIG_VERSION_CONFLICT', 'Target 配置版本已变化。')
  applyTargets(brand, scope, normalized)
  // 与后端公开 PUT 一致：保存后品牌变为单独配置。
  monitoringFollows.set(brand.siteId, false)
  return ok(targetsView(brand.siteId))
}

/** 与后端 ApplySiteTargetsAsync 同语义：未列出的旧目标停用（scope=monitoring 只动可监控目标），列出的按键 upsert，版本 +1。 */
function applyTargets(brand, scope, normalized) {
  const state = siteTargets.get(brand.siteId)
  const keys = new Set(normalized.map(fixtureTargetKey))
  // 未列出的旧目标停用但保留稳定 targetId（scope=monitoring 时只动可监控目标）；列出的按键 upsert。
  for (const row of state.items)
    if (visibleRow(row) && !keys.has(fixtureTargetKey(row)) && (scope === 'all' || eligible(row)))
      row.enabled = false
  for (const target of normalized) {
    const existing = state.items.find((row) => fixtureTargetKey(row) === fixtureTargetKey(target))
    // 首次启用或频率改为 3天1次 / 1周1次 时写锚点（品牌时区当天）。
    const anchor =
      target.enabled &&
      ANCHORED.includes(target.frequency) &&
      (!existing || !existing.enabled || existing.frequency !== target.frequency)
    if (existing) {
      existing.enabled = target.enabled
      existing.frequency = target.frequency
      // App 的深度思考是同一目标的属性：开关深度思考写在原有的行上（网页端只有快速，恒为 null）。
      if (isApp(existing)) existing.answerMode = target.answerMode ?? null
      if (isWeb(existing)) existing.answerMode = null
      if (anchor) existing.frequencyAnchor = todayLocal()
    } else {
      const { eligible: _eligible, ...rest } = target
      state.items.push({
        ...rest,
        targetId: randomUUID(),
        frequencyAnchor: anchor ? todayLocal() : null,
      })
    }
  }
  const covered = coveredApp.get(brand.siteId)
  if (covered)
    for (const engine of covered) {
      if (!state.items.some((row) => isApp(row) && row.engine === engine && row.enabled))
        covered.delete(engine)
    }
  state.configVersion++
  brand.targetConfigVersion = state.configVersion
  brand.updatedAt = nowIso()
}

// 启用提问数与团队汇总的 enabledPromptCount 一致（brand-a 7、brand-b 3）。
const PROMPT_COUNTS = { 'brand-a': 7, 'brand-b': 3 }
/**
 * 下一轮时隙（Asia/Shanghai）：每天只有一轮，取下一个每日监控时刻（nextSlotKind 固定为 main）；
 * 时刻取自后台「系统设置」夹具（tests/system-settings-fixture.mjs，默认 12:01）。
 */
function nextSlot() {
  const now = Date.now()
  const day = localDayNumber(now, DEFAULT_ZONE)
  const round = fixtureRoundMinutes()
  const at = (dayNumber, minutes) => localMidnightUtc(dayNumber, DEFAULT_ZONE) + minutes * 60000
  const today = at(day, round.main)
  return today > now
    ? { kind: 'main', at: today, day }
    : { kind: 'main', at: at(day + 1, round.main), day: day + 1 }
}
/** 单元格在某时隙是否到期（与后端 MonitoringFrequencyRules.IsDue 同口径，锚点为空按当天）。 */
function isDue(frequency, anchor, slotDay) {
  if (frequency === 'daily') return true
  const anchorDay = anchor ? Math.floor(Date.parse(`${anchor}T00:00:00Z`) / DAY) : slotDay
  const diff = slotDay - anchorDay
  return diff % CYCLE_DAYS[frequency] === 0
}

/**
 * POST /sites/{siteId}/targets/estimate：校验与 PUT 相同（目标数超 20 不报 400，作为阻断项）；只计入已启用的可监控目标；
 * 夹具中提问都为全部平台（all），每周检测 = 提问 × Σ 每周轮数 × 采样，积分 × 单价；余额不足只体现在 shortfall。
 * viewer → 403。
 */
function estimateTargets(brand, body) {
  if (monitoringRole() === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色无权修改监控目标。')
  const result = normalizeTargets(body, false, siteTargets.get(brand.siteId).items)
  if (result.error) return result.error
  return ok(estimateView(brand, result.normalized))
}
/** 品牌目标草稿（已规范化）→ MonitoringTargetsEstimateView；团队影响预估逐品牌复用。 */
function estimateView(brand, normalized) {
  const existing = siteTargets.get(brand.siteId)?.items ?? []
  const cells = normalized
    .filter((target) => target.eligible && !isPlatformTarget(target) && target.enabled)
    .map((target) => {
      const key = fixtureTargetKey(target)
      const saved = existing.find((row) => row.enabled && fixtureTargetKey(row) === key)
      return {
        ...target,
        targetKey: key,
        anchor: saved && saved.frequency === target.frequency ? saved.frequencyAnchor : null,
      }
    })
  const promptCount = PROMPT_COUNTS[brand.siteId] ?? 0
  const slot = nextSlot()
  const due = cells.filter((cell) => isDue(cell.frequency, cell.anchor, slot.day))
  const weeklyChecks =
    promptCount * SAMPLE_COUNT * cells.reduce((sum, cell) => sum + WEEKLY_RUNS[cell.frequency], 0)
  const nextSlotChecks = promptCount * SAMPLE_COUNT * due.length
  const balance = Number(subscriptionView().usage.availableCredits) || 0
  const blockers = []
  if (cells.length > 20 || promptCount > 200 || promptCount * cells.length * SAMPLE_COUNT > 1000)
    blockers.push('MONITORING_TOO_LARGE')
  const appCells = normalized.filter((target) => isApp(target) && target.enabled)
  const webCells = normalized.filter((target) => isWeb(target) && target.enabled)
  if (
    !appCells.length &&
    !(webCells.length && webDemand(brand.siteId) > 0) &&
    (!cells.length || (!promptCount && !APP_OPEN))
  )
    blockers.push('MONITORING_TARGETS_REQUIRED')
  const result = {
    promptCount,
    weeklyChecks,
    weeklyCredits: weeklyChecks * UNIT_PRICE,
    nextSlotChecks,
    nextSlotCredits: nextSlotChecks * UNIT_PRICE,
    nextSlotAt: iso(slot.at),
    nextSlotKind: slot.kind,
    cells: cells
      .map((cell) => {
        const definition = definitionOf(cell.provider)
        return {
          targetKey: cell.targetKey,
          device: cell.device ?? null,
          engine: cell.engine,
          answerMode: cell.answerMode ?? definition.defaultMode,
          frequency: cell.frequency,
          weeklyRuns: WEEKLY_RUNS[cell.frequency],
          promptCount,
        }
      })
      .sort((a, b) => a.targetKey.localeCompare(b.targetKey)),
    balance,
    shortfall: Math.max(0, nextSlotChecks * UNIT_PRICE - balance),
    blockers,
    unitPrice: UNIT_PRICE,
    sampleCount: SAMPLE_COUNT,
  }
  return appCells.length || webCells.length
    ? withChannelEstimates(brand, result, appCells, webCells, existing)
    : result
}

// 两个夹具品牌的提问均覆盖全部平台；其中优联 1 条被运营排除，云巡 1 条包含网址。
const fixtureExclusions = {
  'brand-a': [{ reasonCode: 'EXCLUDED_BY_OPERATOR', count: 1 }],
  'brand-b': [{ reasonCode: 'CONTAINS_URL', count: 1 }],
}
const appDemand = (siteId) =>
  (PROMPT_COUNTS[siteId] ?? 0) -
  (fixtureExclusions[siteId] ?? []).reduce((sum, reason) => sum + reason.count, 0)
/** App 下一次到期时隙：自锚点起每个周期的每日监控时刻（时刻见 system-settings-fixture）。 */
function nextAppSlot(anchor, frequency, timeZone, now) {
  const cycle = CYCLE_DAYS[frequency] ?? 7
  const anchorDay = Date.parse(`${anchor}T00:00:00Z`) / DAY
  const today = localDayNumber(now, timeZone)
  const at = (day, minutes) => localMidnightUtc(day, timeZone) + minutes * 60000
  const round = fixtureRoundMinutes()
  let slotDay = anchorDay + cycle * Math.max(0, Math.floor((today - anchorDay) / cycle))
  for (;;) {
    const next = at(slotDay, round.main)
    if (next > now) return next
    slotDay += cycle
  }
}
/** 网页端需求：只扣静态检查（含网址等），运营对 App 的人工排除不作用于网页端。 */
const webDemand = (siteId) =>
  (PROMPT_COUNTS[siteId] ?? 0) -
  (fixtureExclusions[siteId] ?? [])
    .filter((reason) => reason.reasonCode !== 'EXCLUDED_BY_OPERATOR')
    .reduce((sum, reason) => sum + reason.count, 0)
/** 网页账号周容量（全部租户共用）：Kimi 只有 10 次，用于产能不足提示；其余 60 次。 */
const webCapacity = (engine) => (engine === 'kimi' ? 10 : 60)
/** 网页端分项（与后端 WebChannelEstimate 同形）：积分按全部需求 × 10 预估，不受容量限制；没有网页端单元格时各项为 0。 */
function webEstimate(brand, webCells) {
  const demand = webDemand(brand.siteId)
  const platforms = []
  const cells = []
  let checks = 0
  for (const engine of webDefinition.engines) {
    const target = webCells.find((cell) => cell.engine === engine)
    if (!target) continue
    const frequency = target.frequency ?? 'daily'
    const other = teamBrands
      .filter((site) => site.status === 'active' && site.siteId !== brand.siteId)
      .flatMap((site) =>
        (siteTargets.get(site.siteId)?.items ?? [])
          .filter((row) => isWeb(row) && row.engine === engine && row.enabled)
          .map((row) => webDemand(site.siteId) * Math.ceil(WEEKLY_RUNS[row.frequency ?? 'daily'])),
      )
    const weeklyDemand =
      other.reduce((sum, count) => sum + count, 0) + demand * Math.ceil(WEEKLY_RUNS[frequency])
    const weeklyCapacity = webCapacity(engine)
    platforms.push({
      engine,
      weeklyCapacity,
      weeklyDemand,
      expectedUncollected: Math.max(0, weeklyDemand - weeklyCapacity),
    })
    checks += demand * WEEKLY_RUNS[frequency]
    cells.push({
      targetKey: fixtureTargetKey(target),
      engine,
      answerMode: 'fast',
      frequency,
      weeklyRuns: WEEKLY_RUNS[frequency],
      promptCount: demand,
      channel: 'web',
    })
  }
  const weeklyChecks = Math.round(checks * 100) / 100
  return {
    cells,
    web: {
      targets: webCells.length,
      weeklyChecks,
      weeklyCredits: Math.round(weeklyChecks * UNIT_PRICE * 100) / 100,
      platforms,
    },
  }
}
/** 草稿含 App 或网页端单元格时的渠道分项：cells 依次为 API、App、网页端；channels 三项都在（没有的渠道为 0）。 */
function withChannelEstimates(brand, api, appCells, webCells, existing) {
  const withApp = withAppEstimate(brand, api, appCells, existing)
  const { cells, web } = webEstimate(brand, webCells)
  return {
    ...withApp,
    cells: [...withApp.cells, ...cells],
    weeklyChecks: withApp.weeklyChecks + web.weeklyChecks,
    weeklyCredits: withApp.weeklyCredits + web.weeklyCredits,
    channels: { ...withApp.channels, web },
  }
}
function withAppEstimate(brand, api, appCells, existing) {
  const excludedPrompts = fixtureExclusions[brand.siteId] ?? []
  const demand = appDemand(brand.siteId)
  const platforms = []
  const cells = api.cells.map((cell) => ({ ...cell, channel: 'api' }))
  let checks = 0
  let credits = 0
  let first = null
  const now = Date.now()
  for (const engine of appDefinition.engines) {
    const target = appCells.find((cell) => cell.engine === engine)
    if (!target) continue
    const other = teamBrands
      .filter(
        (site) =>
          site.status === 'active' &&
          site.siteId !== brand.siteId &&
          siteTargets
            .get(site.siteId)
            ?.items.some((row) => isApp(row) && row.engine === engine && row.enabled),
      )
      .map((site) => appDemand(site.siteId))
    const weeklyCapacity = engine === 'deepseek' ? 0 : engine === 'doubao' ? 4 : 20
    const weeklyDemand = other.reduce((sum, count) => sum + count, demand)
    platforms.push({
      engine,
      weeklyCapacity,
      weeklyDemand,
      expectedUncollected: Math.max(0, weeklyDemand - weeklyCapacity),
    })
    // 按品牌内提问序号分轮，剩余容量不足以排完当前层时整层不计入（AppCapacityRules.AllocateByFairRank）。
    let scheduled = 0
    for (let rank = 1; rank <= demand; rank++) {
      if (other.reduce((sum, count) => sum + Math.min(rank, count), rank) > weeklyCapacity) break
      scheduled = rank
    }
    // 积分按全部需求预估（2026-12-02 起与后端一致，不受容量限制）；容量排期只决定预计首次结果时间。
    // 开启深度思考的 App 单元格每次检测另加 5 积分（AppChannelPricing）。
    const frequency = target.frequency ?? 'daily'
    const deep = target.answerMode === 'deep'
    checks += demand * WEEKLY_RUNS[frequency]
    credits += demand * WEEKLY_RUNS[frequency] * (UNIT_PRICE + (deep ? APP_DEEP_EXTRA_CREDITS : 0))
    cells.push({
      targetKey: fixtureTargetKey(target),
      engine,
      answerMode: deep ? 'deep' : 'fast',
      frequency,
      weeklyRuns: WEEKLY_RUNS[frequency],
      promptCount: demand,
      channel: 'app',
    })
    if (scheduled) {
      const saved = existing.find((row) => isApp(row) && row.engine === engine && row.enabled)
      const slot =
        saved?.frequencyAnchor &&
        saved.frequency === frequency &&
        coveredApp.get(brand.siteId)?.has(engine)
          ? nextAppSlot(saved.frequencyAnchor, frequency, brand.timeZone, now)
          : now
      first = Math.min(first ?? slot, slot)
    }
  }
  const app = {
    targets: appCells.length,
    weeklyChecks: checks,
    weeklyCredits: credits,
    platforms,
    // 没有 App 单元格时（只有网页端）App 分项为 0、不列排除。
    excludedPrompts: appCells.length ? excludedPrompts : [],
    firstResultAt: first === null ? null : iso(first),
  }
  return {
    ...api,
    cells,
    weeklyChecks: api.weeklyChecks + app.weeklyChecks,
    weeklyCredits: api.weeklyCredits + app.weeklyCredits,
    channels: {
      api: {
        targets: api.cells.length,
        weeklyChecks: api.weeklyChecks,
        weeklyCredits: api.weeklyCredits,
      },
      app,
    },
  }
}

// ---------- 团队默认监控配置（TeamMonitoringConfigView，迁移 048） ----------

const ROLE_RANK = { viewer: 0, member: 1, admin: 2, owner: 3 }
/** 团队监控配置使用的角色：SUBSCRIPTION_FIXTURE_ROLE（前端看到的角色）与 TEAM_FIXTURE_ROLE 中较低者。 */
export const monitoringRole = () =>
  ROLE_RANK[SUBSCRIPTION_ROLE] <= ROLE_RANK[TEAM_ROLE] ? SUBSCRIPTION_ROLE : TEAM_ROLE
const isTeamAdmin = () => ['owner', 'admin'].includes(monitoringRole())
const MONITORING_UNSAVED = env.TEAM_FIXTURE_MONITORING_UNSAVED === '1'

/** 存储形态的单元格 { provider, engine, answerMode（默认模式为 null）, frequency }。 */
// 系统基线（12-21）：国外 ChatGPT 快速 1天1次 + 全部可用的国内网页端 1天1次（网页采集开关关闭时没有网页端）。
const BASELINE_CELLS = [
  { provider: 'cloro', engine: 'chatgpt', answerMode: null, frequency: 'daily' },
  ...(WEB_OFF
    ? []
    : webDefinition.engines
        .filter((engine) => !WEB_UNAVAILABLE.includes(engine))
        .map((engine) => ({
          provider: webDefinition.provider,
          engine,
          answerMode: null,
          frequency: 'daily',
        }))),
]
// 已保存场景：默认 = 豆包默认模式（深度）1次/天（即 brand-b 的配置，brand-b 跟随、brand-a 单独配置）；
// 未保存场景：configVersion 0 + 虚拟基线，两个品牌都单独配置（D4：两个已配置品牌互不相同）。
const teamDefault = {
  configVersion: MONITORING_UNSAVED ? 0 : 1,
  cells: MONITORING_UNSAVED
    ? BASELINE_CELLS.map((cell) => ({ ...cell }))
    : [{ provider: 'doubao_api', engine: 'doubao', answerMode: null, frequency: 'daily' }],
}
if (APP_OPEN && !MONITORING_UNSAVED)
  teamDefault.cells.push({
    provider: appDefinition.provider,
    engine: 'doubao',
    answerMode: null,
    frequency: 'weekly',
  })
if (NO_SELECTED) teamDefault.cells = []
/** siteId → 是否跟随团队默认配置（site_brand_settings.monitoring_follows_default）；新品牌默认跟随。 */
const monitoringFollows = new Map([
  ['brand-a', false],
  ['brand-b', !MONITORING_UNSAVED],
])
/** siteId → 每日监控是否已开启（主计划存在且启用）；新品牌未开启。 */
const monitoringStarted = new Map([
  ['brand-a', true],
  ['brand-b', false],
])

const catalogIndex = (provider, engine) =>
  targetCatalog.findIndex((row) => row.provider === provider && row.engine === engine)
const resolvedMode = (provider, mode) => mode ?? definitionOf(provider)?.defaultMode ?? 'fast'
const byCatalogOrder = (a, b) =>
  catalogIndex(a.provider, a.engine) - catalogIndex(b.provider, b.engine) ||
  (resolvedMode(a.provider, a.answerMode) === 'fast' ? 0 : 1) -
    (resolvedMode(b.provider, b.answerMode) === 'fast' ? 0 : 1)
/** TeamMonitoringCellView：answerMode 解析为非空。 */
const cellView = (cell) => ({
  provider: cell.provider,
  device: cell.device ?? null,
  engine: cell.engine,
  displayName: isApp(cell) ? appDisplayName(cell.engine) : engineDisplayName(cell.engine),
  answerMode: resolvedMode(cell.provider, cell.answerMode),
  frequency: cell.frequency ?? 'daily',
})
/** 品牌启用的可监控单元格：忽略国家 / 语言去重，按目录顺序。 */
function brandCells(siteId) {
  const seen = new Set()
  return (siteTargets.get(siteId)?.items ?? [])
    .filter((row) => visibleRow(row) && row.enabled && eligible(row))
    .filter((row) => {
      const key = `${row.provider}|${row.engine}|${row.answerMode ?? ''}|${row.frequency}|${row.device ?? ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort(byCatalogOrder)
    .map(cellView)
}
/** 主品牌：最早创建的启用品牌（teamBrands 按创建顺序）。 */
const mainBrand = () => teamBrands.find((brand) => brand.status === 'active') ?? null
/** 主品牌启用的可监控单元格（存储形态；按签名去重、目录顺序）。 */
function mainBrandCells(brand) {
  if (!brand) return []
  const seen = new Set()
  return (siteTargets.get(brand.siteId)?.items ?? [])
    .filter((row) => visibleRow(row) && row.enabled && eligible(row))
    .map((row) => ({
      provider: row.provider,
      engine: row.engine,
      ...(row.device && { device: row.device }),
      answerMode: row.answerMode ?? null,
      frequency: row.frequency ?? 'daily',
    }))
    .filter((cell) => {
      const key = `${cell.provider}|${cell.engine}|${resolvedMode(cell.provider, cell.answerMode)}|${cell.device ?? ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort(byCatalogOrder)
}
/**
 * 有效团队默认（与后端 ReadTeamDefaultAsync 一致）：已保存 → saved；从未保存 → 主品牌启用的单元格（main_brand），
 * 主品牌不存在或没有启用单元格 → 系统基线（baseline）。GET、恢复跟随与新品牌物化共用。
 */
function effectiveDefault() {
  if (teamDefault.configVersion !== 0)
    return { source: 'saved', cells: teamDefault.cells, brand: null }
  const brand = mainBrand()
  const cells = mainBrandCells(brand)
  return cells.length
    ? { source: 'main_brand', cells, brand }
    : { source: 'baseline', cells: BASELINE_CELLS, brand: null }
}
function monitoringConfigView() {
  const effective = effectiveDefault()
  return {
    configVersion: teamDefault.configVersion,
    canEdit: isTeamAdmin(),
    cells: [...effective.cells].sort(byCatalogOrder).map(cellView),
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
        cells: brandCells(brand.siteId),
      })),
  }
}

/**
 * 团队默认单元格校验（与后端 TeamMonitoring 校验同序）：输入上限 30 → 为空 → （保存时）超过 20 → 逐项
 * Provider / 引擎（只收可参与每日监控的 Provider 且在目录中）、频率、回答模式 → provider + engine + 模式查重。
 */
function normalizeTeamCells(body, forSave) {
  const cells = body?.cells
  if (cells !== undefined && cells !== null && !Array.isArray(cells))
    return { error: fail(400, 'INVALID_TARGETS', 'cells 必须是数组。') }
  const list = cells ?? []
  const appCount = APP_OPEN ? list.filter(isApp).length : 0
  const webCount = list.filter(isWeb).length
  if (
    list.length - appCount - webCount > 30 ||
    appCount > appDefinition.engines.length ||
    webCount > webDefinition.engines.length
  )
    return { error: fail(400, 'INVALID_TARGETS', '超过各渠道的单元格数量上限。') }
  if (!list.length)
    return { error: fail(400, 'MONITORING_TARGETS_REQUIRED', '请至少启用一个监控单元格。') }
  if (forSave && list.length - appCount - webCount > 20)
    return {
      error: fail(
        400,
        'MONITORING_TOO_LARGE',
        '团队默认配置最多 20 个单元格（同一模型的两种回答模式计为 2 个）。',
      ),
    }
  const normalized = []
  for (const cell of list) {
    const provider = String(cell?.provider ?? '')
      .trim()
      .toLowerCase()
    const engine = String(cell?.engine ?? '')
      .trim()
      .toLowerCase()
    const definition = definitionOf(provider)
    if (!definition || !definition.engines.includes(engine) || !inCatalog(provider, engine))
      return { error: fail(400, 'TARGET_NOT_ALLOWED', '该模型不能参与每日监控或不在目录中。') }
    const frequency = cell?.frequency ?? 'daily'
    if (isApp(cell)) {
      const error = validateAppCell({ engine, frequency }, teamDefault.cells)
      if (error) return { error }
    }
    if (isWeb(cell)) {
      const error = validateWebCell({ engine }, teamDefault.cells)
      if (error) return { error }
    }
    if (!FREQUENCIES.includes(frequency))
      return {
        error: fail(
          400,
          'FREQUENCY_INVALID',
          'frequency 只支持 daily、every_three_days 或 weekly。',
        ),
      }
    const mode = cell?.answerMode ?? null
    if (APP_OPEN && isApp(cell)) {
      // 「已经是深度」只看已保存的团队默认单元格（与后端一致，不看主品牌回退）。
      const error = appModeError(
        engine,
        mode,
        true,
        teamDefault.configVersion === 0 ? [] : teamDefault.cells,
      )
      if (error) return { error }
    } else if (mode !== null && !definition.supported.includes(mode))
      return { error: fail(400, 'ANSWER_MODE_UNSUPPORTED', `${provider} 不支持回答模式 ${mode}。`) }
    normalized.push({ provider, engine, answerMode: storedMode(provider, mode), frequency })
  }
  const keys = normalized.map((cell) => `${cell.provider}|${cell.engine}|${cell.answerMode ?? ''}`)
  if (new Set(keys).size !== keys.length)
    return { error: fail(400, 'DUPLICATE_TARGET', '同一模型的同一回答模式不可重复。') }
  return { cells: normalized }
}

/**
 * 单元格 → 该品牌的规范化目标（与后端 §4.2 物化一致）：Cloro 沿用品牌已有同模型可监控行的国家 / 语言（优先启用行，
 * 再按国家、语言排序），没有则取目录国家 + 品牌语言；固定地区的 Provider 取其固定 CN / zh-CN。
 */
function materialize(brand, cells) {
  const items = siteTargets.get(brand.siteId)?.items ?? []
  return cells.map((cell) => {
    const definition = definitionOf(cell.provider)
    let country = definition.country
    let locale = definition.locale
    if (!definition.pinned) {
      const existing = items
        .filter((row) => row.provider === cell.provider && row.engine === cell.engine)
        .sort(
          (a, b) =>
            Number(b.enabled) - Number(a.enabled) ||
            a.country.localeCompare(b.country) ||
            a.locale.localeCompare(b.locale),
        )[0]
      if (existing) {
        country = existing.country
        locale = existing.locale
      } else locale = brand.defaultLocale || locale
    }
    return {
      provider: cell.provider,
      engine: cell.engine,
      captureMode: definition.captureMode,
      ...(cell.device && { device: cell.device }),
      country,
      locale,
      enabled: true,
      answerMode: cell.answerMode,
      frequency: cell.frequency,
      eligible: true,
    }
  })
}
const followingActiveBrands = () =>
  teamBrands.filter(
    (brand) => brand.status === 'active' && monitoringFollows.get(brand.siteId) === true,
  )

let teamConflictSimulated = false
/** PUT /team/monitoring-config：仅 owner / admin；保存后在同一「事务」内同步到所有启用且跟随的品牌。 */
function putMonitoringConfig(body) {
  if (!isTeamAdmin())
    return fail(403, 'CONTENT_FORBIDDEN', '只有团队所有者或管理员可以修改团队默认监控配置。')
  const result = normalizeTeamCells(body, true)
  if (result.error) return result.error
  if (env.TEAM_FIXTURE_MONITORING_CONFLICT === '1' && !teamConflictSimulated) {
    // 模拟另一会话先保存：在当前默认配置上加 DeepSeek 快速 1次/天并同步跟随品牌。
    teamConflictSimulated = true
    const extra = {
      provider: 'deepseek_api',
      engine: 'deepseek',
      answerMode: null,
      frequency: 'daily',
    }
    if (
      !teamDefault.cells.some(
        (cell) => cell.provider === extra.provider && cell.engine === extra.engine,
      )
    )
      teamDefault.cells.push(extra)
    teamDefault.configVersion++
    for (const brand of followingActiveBrands())
      applyTargets(brand, 'monitoring', materialize(brand, teamDefault.cells))
  }
  if (Number(body?.expectedVersion) !== teamDefault.configVersion)
    return fail(409, 'CONFIG_VERSION_CONFLICT', '团队默认监控配置已变化，请刷新后重试。')
  teamDefault.cells = result.cells
  teamDefault.configVersion++
  for (const brand of followingActiveBrands())
    applyTargets(brand, 'monitoring', materialize(brand, teamDefault.cells))
  return ok(monitoringConfigView())
}

/** POST /team/monitoring-config/estimate：仅 owner / admin；逐个跟随品牌按品牌预估口径计算再汇总。 */
function estimateMonitoringConfig(body) {
  if (!isTeamAdmin())
    return fail(403, 'CONTENT_FORBIDDEN', '只有团队所有者或管理员可以预估团队默认监控配置。')
  const result = normalizeTeamCells(body, false)
  if (result.error) return result.error
  if (env.TEAM_FIXTURE_MONITORING_ESTIMATE_FAIL === '1')
    return fail(503, 'SERVICE_UNAVAILABLE', '夹具模拟：积分预估暂不可用。')
  const brands = followingActiveBrands().map((brand) => {
    const view = estimateView(brand, materialize(brand, result.cells))
    return {
      siteId: brand.siteId,
      displayName: brand.name,
      promptCount: view.promptCount,
      weeklyChecks: view.weeklyChecks,
      weeklyCredits: view.weeklyCredits,
      nextSlotChecks: view.nextSlotChecks,
      nextSlotCredits: view.nextSlotCredits,
      blockers: view.blockers,
      ...(view.channels ? { channels: view.channels } : {}),
    }
  })
  const sum = (key) => brands.reduce((total, brand) => total + brand[key], 0)
  const balance = Number(subscriptionView().usage.availableCredits) || 0
  return ok({
    unitPrice: UNIT_PRICE,
    balance,
    weeklyChecks: sum('weeklyChecks'),
    weeklyCredits: sum('weeklyCredits'),
    nextSlotCredits: sum('nextSlotCredits'),
    shortfall: Math.max(0, sum('nextSlotCredits') - balance),
    brands,
  })
}

let followConflictSimulated = false
/** POST /sites/{siteId}/targets/follow-default：owner / admin / member；单元格替换为团队默认配置并恢复跟随。 */
function followDefault(brand, body) {
  if (monitoringRole() === 'viewer')
    return fail(403, 'CONTENT_FORBIDDEN', '当前角色无权修改监控目标。')
  if (body === null || body === undefined || typeof body !== 'object')
    return fail(400, 'VALIDATION_FAILED', '请求体不能为空。')
  if (brand.status !== 'active') return fail(404, 'RESOURCE_NOT_FOUND', '工作区已归档。')
  const state = siteTargets.get(brand.siteId)
  if (env.TEAM_FIXTURE_MONITORING_CONFLICT === '1' && !followConflictSimulated) {
    // 模拟品牌目标先被他人修改（版本 +1）。
    followConflictSimulated = true
    state.configVersion++
    brand.targetConfigVersion = state.configVersion
  }
  if (Number(body.expectedVersion ?? 0) !== state.configVersion)
    return fail(409, 'CONFIG_VERSION_CONFLICT', 'Target 配置版本已变化。')
  applyTargets(brand, 'monitoring', materialize(brand, effectiveDefault().cells))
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

/** brand-a 的四项指标：含上升（曝光、监控提问）与下降（提及率、平均排名改善为负差值）；引擎筛选按确定性系数缩放。 */
function brandAMetrics(provider, engine) {
  const enabled = enabledTargets('brand-a')
  if (engine && !enabled.some((t) => t.engine === engine && (!provider || t.provider === provider)))
    return null
  if (provider && !enabled.some((t) => t.provider === provider)) return null
  const factor = engine ? 0.75 + (hash(engine) % 5) * 0.08 : provider ? 0.9 : 1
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

function brandRow(brand, provider, engine) {
  const metrics = brand.siteId === 'brand-a' ? brandAMetrics(provider, engine) : null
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
  const provider = params.get('provider')?.trim().toLowerCase() || null
  if (provider && !PROVIDERS.includes(provider))
    return fail(400, 'INVALID_FILTER', '来源筛选不受支持。')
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
  const rows = brands.map((brand) => brandRow(brand, provider, engine))
  const seen = new Set()
  const enabledEngines = rows
    .flatMap((row) => row.enabledTargets)
    .filter((t) => !seen.has(`${t.provider}|${t.engine}`) && seen.add(`${t.provider}|${t.engine}`))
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
const byCreditsDesc = (a, b) => b.credits - a.credits || a.type.localeCompare(b.type)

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
              credits: entry.articles * 100,
              count: entry.articles,
            })
          if (entry.checks && TEAM_ROLE !== 'member')
            items.push({
              type: 'prompt_monitoring',
              credits: entry.checks * 10,
              count: entry.checks,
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
      const total = byType.get(item.type) ?? { type: item.type, credits: 0, count: 0 }
      total.credits += item.credits
      total.count += item.count
      byType.set(item.type, total)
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
      : { type: 'article_generation', credits: 100, occurredAt: iso(Date.now() - 2 * 3600000) },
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
  siteTargets.set(siteId, { configVersion: 1, items: [] })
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
  if (path === '/collection-targets' && method === 'GET')
    return ok(targetCatalog.filter(visibleRow))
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
