import type { MonitoringRoundTimes } from '@/api/monitoringRoundTimes'
import type {
  AdminMonitoringLiveChannel,
  AdminMonitoringOverdueQuery,
  AdminMonitoringPlatformGroup,
  AdminMonitoringRunsQuery,
  AdminMonitoringSkipReason,
  AdminMonitoringSlotOutcomeCounts,
  AdminMonitoringSlotsQuery,
  AdminMonitoringWindowChannel,
  CloroPool,
  CollectionCapacity,
  MonitoringChannel,
  MonitoringRunState,
  MonitoringRunStatus,
  MonitoringScheduleKind,
  MonitoringSlotOutcome,
  MonitoringWindow,
} from '@/api/adminMonitoring'
import type { TagTone } from '@/components/common/tag'
import { formatRatioPercent } from '@/utils/format'
import { DOMESTIC_ENGINES, groupOptions, INTERNATIONAL_ENGINES } from '@/utils/modelGroup'
import { resolveModelName } from '@/utils/modelName'
import { ApiError, errorMessage } from '@/utils/request'
import { isGuid } from '@/views/Admin/AuditLogs/logic'
import { routeChannelLabel } from '@/views/Admin/ModelConfig/routes'

export { isGuid }
export const PAGE_SIZE = 50

/** 后端 int32 / int64 / double 可能以字符串返回；缺失或无法解析按 0。 */
export function count(value: number | string | null | undefined): number {
  const number = Number(value ?? 0)
  return Number.isFinite(number) ? number : 0
}
/** 可空的比例：null / 空串 / 无法解析时为 null，其余转成数字。 */
export function ratio(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

// ---------- 文案 ----------

/** 渠道 web 同时包含网页端采集（web_collector，网页节点）与历史的桌面网页采集（domestic_collector）。 */
export const CHANNELS = ['app', 'web', 'api'] as const satisfies readonly MonitoringChannel[]
export const CHANNEL_OPTIONS = CHANNELS.map((value) => ({
  value,
  label: routeChannelLabel(value),
}))

/** 平台的固定顺序：国内在前，与模型目录同序。 */
const PLATFORMS: readonly string[] = [...DOMESTIC_ENGINES, ...INTERNATIONAL_ENGINES]
/** 轮次的平台筛选项，按国内 / 国外分组；selected 不在目录里（历史平台）时追加，避免选中项从下拉里消失。 */
export function platformOptions(selected?: string | null) {
  const values = selected && !PLATFORMS.includes(selected) ? [...PLATFORMS, selected] : PLATFORMS
  return groupOptions(values.map((value) => ({ value, label: resolveModelName(value) })))
}

/** 轮次筛选接受的 Provider（与后端 AdminMonitoringRules.RunProviders 相同），顺序即下拉顺序。 */
export const PROVIDERS = [
  'cloro',
  'doubao_api',
  'deepseek_api',
  'packy_qwen',
  'packy_glm',
  'packy_kimi',
  'packy_yuanbao',
  'app_collector',
  'web_collector',
  'domestic_collector',
] as const
const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  cloro: 'Cloro',
  doubao_api: '豆包 API',
  deepseek_api: 'DeepSeek API',
  packy_qwen: '千问 API',
  packy_glm: '智谱 API',
  packy_kimi: 'Kimi API',
  packy_yuanbao: '腾讯元宝 API',
  app_collector: 'App 采集',
  web_collector: '网页端采集',
  domestic_collector: '桌面网页采集',
  // 轮次的目标只到平台，实际渠道看 channels；不是筛选项。
  domestic_platform: '国内平台',
  unknown: '未知 Provider',
}
/** Provider 显示名；不认识的原样显示。 */
export const providerLabel = (provider: string) => PROVIDER_LABELS[provider] ?? provider
export const PROVIDER_OPTIONS = PROVIDERS.map((value) => ({ value, label: providerLabel(value) }))

export const WINDOW_OPTIONS: readonly { value: MonitoringWindow; label: string }[] = [
  { value: 'today', label: '今天' },
  { value: '24h', label: '24 小时' },
  { value: '7d', label: '7 天' },
]
const isWindow = (value: unknown): value is MonitoringWindow =>
  WINDOW_OPTIONS.some((item) => item.value === value)

const RUN_STATUS: Readonly<Record<string, { label: string; tone: TagTone }>> = {
  queued: { label: '排队中', tone: 'neutral' },
  running: { label: '执行中', tone: 'primary' },
  succeeded: { label: '成功', tone: 'good' },
  partial_failed: { label: '部分失败', tone: 'warn' },
  failed: { label: '失败', tone: 'bad' },
  cancelled: { label: '已取消（未采集）', tone: 'bad' },
}
export const RUN_STATUSES = Object.keys(RUN_STATUS) as MonitoringRunStatus[]
export const ACTIVE_RUN_STATUSES: readonly MonitoringRunStatus[] = ['queued', 'running']
export function runStatus(status: string): { label: string; tone: TagTone } {
  return RUN_STATUS[status] ?? { label: status, tone: 'neutral' }
}

/** 9 种执行结果；problem 表示该结果本身算异常（skipped 另看原因码）。key 是汇总 outcomes 里的字段名。 */
const OUTCOMES: readonly {
  value: MonitoringSlotOutcome
  key: keyof AdminMonitoringSlotOutcomeCounts
  label: string
  tone: TagTone
  problem: boolean
}[] = [
  { value: 'pending', key: 'pending', label: '待处理', tone: 'neutral', problem: false },
  { value: 'overdue', key: 'overdue', label: '逾期未处理', tone: 'bad', problem: true },
  { value: 'skipped', key: 'skipped', label: '已跳过', tone: 'neutral', problem: false },
  { value: 'running', key: 'running', label: '采集中', tone: 'primary', problem: false },
  { value: 'succeeded', key: 'succeeded', label: '成功', tone: 'good', problem: false },
  {
    value: 'partial_failed',
    key: 'partialFailed',
    label: '部分失败',
    tone: 'warn',
    problem: true,
  },
  { value: 'failed', key: 'failed', label: '失败', tone: 'bad', problem: true },
  { value: 'not_collected', key: 'notCollected', label: '未采集', tone: 'bad', problem: true },
  {
    value: 'completed',
    key: 'completed',
    label: '已完成（无轮次）',
    tone: 'neutral',
    problem: false,
  },
]
export const OUTCOME_COLUMNS = OUTCOMES
export const OUTCOME_VALUES = OUTCOMES.map((item) => item.value)
export function outcomeInfo(outcome: string): { label: string; tone: TagTone } {
  const found = OUTCOMES.find((item) => item.value === outcome)
  return found ? { label: found.label, tone: found.tone } : { label: outcome, tone: 'neutral' }
}

const KIND_LABELS: Readonly<Record<string, string>> = {
  daily: '每日监控',
  domestic: '国内平台',
  app: 'App 采集（历史）',
  web: '网页端计划（历史）',
  custom: '自定义计划',
}
export const KINDS: readonly MonitoringScheduleKind[] = [
  'daily',
  'domestic',
  'app',
  'web',
  'custom',
]
export const kindLabel = (kind: string) => KIND_LABELS[kind] ?? kind
const VARIANT_LABELS: Readonly<Record<string, string>> = {
  main: '主计划',
  domestic: '国内平台计划',
  night: '凌晨计划（已停用）',
  app: 'App 计划（已停用）',
  app_evening: 'App 晚间计划（已停用）',
  web: '网页端计划（已停用）',
  custom: '自定义',
}
/** 已退役的计划：只出现在历史时隙里，时刻不读设置，只取时隙键。 */
export const RETIRED_VARIANTS: ReadonlySet<string> = new Set(['night', 'app', 'app_evening', 'web'])
/** 现役系统计划对应的时刻（后台「系统设置」的每日监控时刻，GET /monitoring/round-times）。 */
const VARIANT_TIMES: Readonly<Record<string, keyof MonitoringRoundTimes>> = {
  main: 'mainLocalTime',
  domestic: 'mainLocalTime',
}
const SLOT_KEY = /^\d{8}T(\d{2})(\d{2})(\d{2})?(?:-|$)/
/** 时隙键（`yyyyMMddTHHmm`，即时时隙 `yyyyMMddTHHmmss`）里的本地时刻 HH:mm；格式不对返回 null。 */
export function slotKeyTime(localSlotKey: string | null | undefined): string | null {
  const match = SLOT_KEY.exec(localSlotKey ?? '')
  return match ? `${match[1]}:${match[2]}` : null
}
/**
 * 计划种类的中文名。现役系统计划（主计划、国内平台计划）传入当前时刻时附上时刻（如「主计划 12:01」）；
 * 已停用的计划只在传入时隙键时附上时隙里的实际时刻（如「凌晨计划（已停用） 00:05」），从不读设置。
 * 时隙列表不传 times：历史时隙可能按改动前的时刻执行，实际时刻看时隙键。
 */
export function variantLabel(
  variant: string,
  times?: MonitoringRoundTimes | null,
  localSlotKey?: string | null,
): string {
  const label = VARIANT_LABELS[variant] ?? variant
  if (RETIRED_VARIANTS.has(variant)) {
    const time = slotKeyTime(localSlotKey)
    return time ? `${label} ${time}` : label
  }
  const key = VARIANT_TIMES[variant]
  return times && key ? `${label} ${times[key]}` : label
}

const CATEGORY_LABELS: Readonly<Record<string, string>> = {
  failed: '采集失败',
  not_collected: '未采集',
}
export const categoryLabel = (category: string) => CATEGORY_LABELS[category] ?? category

/** 跳过原因码与说明码的中文说明；不认识的码原样显示（reasonLabel 返回 null）。 */
const REASON_LABELS: Readonly<Record<string, string>> = {
  MONITORING_NOT_DUE: '本周期未到期',
  MONITORING_ALREADY_COLLECTED: '本周期已采集',
  INITIAL_RUN_ALREADY_EXECUTED: '首轮已执行',
  SCHEDULE_DISABLED: '计划已暂停或停用',
  MONITORING_SELECTION_EMPTY: '没有可采集的问题与模型',
  MONITORING_ACTIVATION_PENDING: '首轮尚未完成',
  MONITORING_TOO_LARGE: '组合数超过上限',
  TENANT_FROZEN: '团队已冻结',
  APP_CHANNEL_NOT_OPEN: 'App 渠道未开放',
  // 网页端计划的时隙复用这个码。
  APP_PLATFORM_UNAVAILABLE: '没有可用的 App / 网页端平台',
  CREDIT_INSUFFICIENT: '积分不足',
  CREDIT_PARTIAL: '部分提问因积分不足未采集',
  PLAN_RETIRED: '计划已退役',
  APP_NOT_COLLECTED_CITATIONS: '未获取到足够的引用来源',
  CLORO_KEY_POOL_EXHAUSTED: 'Cloro key 池耗尽',
  TARGET_UNAVAILABLE: '目标不可用',
  RESOURCE_NOT_FOUND: '资源不存在',
  TARGET_NOT_ENABLED: '目标未启用',
  RUN_IDEMPOTENCY_CONFLICT: '轮次幂等冲突',
  PREVIEW_EXPIRED: '预览已过期',
  UNKNOWN: '未记录原因',
  MONITORING_PAIRS_SKIPPED: '部分问题与模型被跳过',
  CHANNEL_TARGETS_SKIPPED: '部分目标因渠道开关被跳过',
  RECOVERED_TARGETS_SKIPPED: '部分恢复目标被跳过',
  CLORO_TARGETS_SKIPPED: '部分 Cloro 目标被跳过',
  PROVIDER_TARGETS_SKIPPED: '部分 Provider 目标被跳过',
  MODEL_TARGETS_SKIPPED: '部分模型被显示开关或套餐裁掉',
  APP_SELECTION_TRIMMED: '部分提问或平台未纳入',
}
export function reasonLabel(code: string | null | undefined): string | null {
  return code ? (REASON_LABELS[code] ?? null) : null
}
/** 原因的完整显示：有说明时「说明（码）」，没有时原样显示码。 */
export function reasonText(code: string): string {
  const label = reasonLabel(code)
  return label ? `${label}（${code}）` : code
}
/** 异常租户的 topReason：执行结果名显示结果文案，其余按原因码。 */
export function topReasonText(reason: string): string {
  return OUTCOMES.some((item) => item.value === reason)
    ? outcomeInfo(reason).label
    : reasonText(reason)
}

// ---------- 格式 ----------

/** 成功率：已完成 ÷（已完成 + 失败 + 未采集），分母为 0 时为 null。 */
export function successRate(
  completed: number,
  failed: number,
  notCollected: number,
): number | null {
  const denominator = completed + failed + notCollected
  return denominator > 0 ? completed / denominator : null
}
/** 0–1 的比例显示为百分比；null 显示「—」。 */
export function formatRate(value: number | string | null | undefined): string {
  return formatRatioPercent(ratio(value))
}

/** 秒数 → 「45 秒」「12 分」「3 小时 5 分」「2 天 4 小时」；空值或负数显示「—」。 */
export function formatDuration(seconds: number | string | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds === '') return '—'
  const total = Math.floor(Number(seconds))
  if (!Number.isFinite(total) || total < 0) return '—'
  if (total < 60) return `${total} 秒`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes} 分`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? `${hours} 小时 ${minutes % 60} 分` : `${hours} 小时`
  const days = Math.floor(hours / 24)
  return hours % 24 ? `${days} 天 ${hours % 24} 小时` : `${days} 天`
}
/** 距今多久（「3 小时 5 分前」）；时间为空或无法解析显示「—」，未来时间按 0。 */
export function formatAge(value: string | null | undefined, now: number): string {
  if (!value) return '—'
  const time = Date.parse(value)
  if (Number.isNaN(time)) return '—'
  return `${formatDuration(Math.max(0, Math.floor((now - time) / 1000)))}前`
}

const BEIJING = 'Asia/Shanghai'
const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: BEIJING,
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})
/** 北京时间「MM/DD HH:mm:ss」；空值显示「—」，无法解析原样返回。 */
export function formatTime(value: string | null | undefined): string {
  if (!value) return '—'
  const time = Date.parse(value)
  return Number.isNaN(time) ? value : clock.format(time)
}

const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: BEIJING })
/** 北京时间的日期 yyyy-MM-dd。 */
export function beijingDate(now: number): string {
  return dayFormat.format(now)
}
/** 时隙页可选的日期：北京时间今天往前 30 天，共 31 个，今天在前。 */
export function dateOptions(now: number): string[] {
  return Array.from({ length: 31 }, (_, index) => beijingDate(now - index * 86_400_000))
}
const DATE = /^\d{4}-\d{2}-\d{2}$/

// ---------- 分组：实时与窗口按平台、再按渠道合并 ----------

export interface MonitoringCounts {
  queued: number
  running: number
  oldestQueuedAt: string | null
  completed: number
  failed: number
  notCollected: number
  /** 由合计重新算，不是各渠道成功率的平均。 */
  successRate: number | null
  /** 备用补采的任务数。 */
  backupTasks: number
  /** 只有 web 渠道有值（历史的桌面网页采集）。 */
  collectorFailedTasks: number | null
}
export interface ChannelRow extends MonitoringCounts {
  channel: string
}
export interface PlatformRow extends MonitoringCounts {
  platformKey: string
  name: string
  channels: ChannelRow[]
}

const emptyCounts = (): MonitoringCounts => ({
  queued: 0,
  running: 0,
  oldestQueuedAt: null,
  completed: 0,
  failed: 0,
  notCollected: 0,
  successRate: null,
  backupTasks: 0,
  collectorFailedTasks: null,
})
function earlier(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return Date.parse(b) < Date.parse(a) ? b : a
}
function addCounts(target: MonitoringCounts, source: MonitoringCounts) {
  target.queued += source.queued
  target.running += source.running
  target.oldestQueuedAt = earlier(target.oldestQueuedAt, source.oldestQueuedAt)
  target.completed += source.completed
  target.failed += source.failed
  target.notCollected += source.notCollected
  target.backupTasks += source.backupTasks
  if (source.collectorFailedTasks !== null)
    target.collectorFailedTasks = (target.collectorFailedTasks ?? 0) + source.collectorFailedTasks
  target.successRate = successRate(target.completed, target.failed, target.notCollected)
}
const orderIn = (order: readonly string[], value: string) => {
  const index = order.indexOf(value)
  return index < 0 ? order.length : index
}

/**
 * 实时与窗口两部分合并成「平台 → 渠道」两层：只在一边出现的渠道另一边记 0，平台行是各渠道的合计。
 * 平台按模型目录顺序（国内在前），目录外的历史平台按服务端顺序排在末尾；渠道按 App、网页端、API。
 */
export function mergePlatforms(
  live: readonly AdminMonitoringPlatformGroup<AdminMonitoringLiveChannel>[] | null | undefined,
  window: readonly AdminMonitoringPlatformGroup<AdminMonitoringWindowChannel>[] | null | undefined,
): PlatformRow[] {
  const platforms = new Map<string, Map<string, ChannelRow>>()
  const add = (platformKey: string, channel: string, counts: Partial<MonitoringCounts>) => {
    const channels = platforms.get(platformKey) ?? new Map<string, ChannelRow>()
    platforms.set(platformKey, channels)
    const row = channels.get(channel) ?? { channel, ...emptyCounts() }
    channels.set(channel, row)
    addCounts(row, { ...emptyCounts(), ...counts })
  }
  for (const { platformKey, channels } of window ?? [])
    for (const row of channels)
      add(platformKey, row.channel, {
        completed: count(row.completed),
        failed: count(row.failed),
        notCollected: count(row.notCollected),
        backupTasks: count(row.backupTasks),
        collectorFailedTasks:
          row.collectorFailedTasks == null ? null : count(row.collectorFailedTasks),
      })
  for (const { platformKey, channels } of live ?? [])
    for (const row of channels)
      add(platformKey, row.channel, {
        queued: count(row.queued),
        running: count(row.running),
        oldestQueuedAt: row.oldestQueuedAt,
      })
  return [...platforms]
    .map(([platformKey, channels]) => {
      const total = emptyCounts()
      for (const row of channels.values()) addCounts(total, row)
      return {
        platformKey,
        name: resolveModelName(platformKey),
        ...total,
        channels: [...channels.values()].sort(
          (a, b) => orderIn(CHANNELS, a.channel) - orderIn(CHANNELS, b.channel),
        ),
      }
    })
    .sort((a, b) => orderIn(PLATFORMS, a.platformKey) - orderIn(PLATFORMS, b.platformKey))
}

// ---------- 时隙原因筛选 ----------

export interface ReasonOption {
  value: string
  label: string
  count: number
  normal: boolean
}
/**
 * 原因筛选项由 summary.skipReasons 生成：异常（不在正常跳过名单内）的排在前面，再按数量倒序、原因码字典序。
 * 当前选中的码不在分布里时（例如换了日期）追加在末尾，数量记 0、按异常处理，避免选中项从下拉里消失。
 */
export function reasonOptions(
  reasons: readonly AdminMonitoringSkipReason[] | null | undefined,
  selected?: string | null,
): ReasonOption[] {
  const options = (reasons ?? [])
    .map((reason) => ({
      value: reason.code,
      label: reasonText(reason.code),
      count: count(reason.count),
      normal: reason.normal,
    }))
    .sort(
      (a, b) =>
        Number(a.normal) - Number(b.normal) ||
        b.count - a.count ||
        (a.value < b.value ? -1 : a.value > b.value ? 1 : 0),
    )
  if (selected && !options.some((option) => option.value === selected))
    options.push({ value: selected, label: reasonText(selected), count: 0, normal: false })
  return options
}

// ---------- 系统租户开关与概览窗口（URL） ----------

/** 「包含系统租户」放在 URL 的 system=1，三个页签共用。 */
export function systemFromQuery(query: Record<string, unknown>): boolean {
  return query.system === '1'
}
export function windowFromQuery(query: Record<string, unknown>): MonitoringWindow {
  return isWindow(query.window) ? query.window : 'today'
}

// ---------- 轮次筛选（与 URL 同步） ----------

export type RunRange = '' | '1h' | '6h' | '24h' | '3d' | '7d'
export const RANGE_OPTIONS: readonly {
  value: Exclude<RunRange, ''>
  label: string
  hours: number
}[] = [
  { value: '1h', label: '最近 1 小时', hours: 1 },
  { value: '6h', label: '最近 6 小时', hours: 6 },
  { value: '24h', label: '最近 24 小时', hours: 24 },
  { value: '3d', label: '最近 3 天', hours: 72 },
  { value: '7d', label: '最近 7 天', hours: 168 },
]
export const RUN_STATES: readonly { value: MonitoringRunState; label: string }[] = [
  { value: 'active', label: '进行中' },
  { value: 'finished', label: '已结束' },
  { value: 'all', label: '全部' },
]
export const STUCK_MAX = 14_400

export interface RunFilters {
  state: MonitoringRunState
  status: MonitoringRunStatus[]
  tenantId: string | null
  siteId: string | null
  /** 平台代码（engine）。 */
  platform: string | null
  channel: MonitoringChannel | null
  /** 只看含备用补采任务的轮次。 */
  backupOnly: boolean
  /** 用于国外与历史数据。 */
  provider: string | null
  /** 失败率不低于（百分比 0–100）；只对已结束的轮次。 */
  minFailurePercent: number | null
  /** 卡住超过 N 分钟（1–14400）；只对进行中的轮次。 */
  stuckMinutes: number | null
  /** 创建时间范围；空串 = 后端默认（进行中不限时间，其余最近 24 小时）。 */
  range: RunRange
}
export const EMPTY_RUN_FILTERS: RunFilters = {
  state: 'active',
  status: [],
  tenantId: null,
  siteId: null,
  platform: null,
  channel: null,
  backupOnly: false,
  provider: null,
  minFailurePercent: null,
  stuckMinutes: null,
  range: '',
}

const isState = (value: unknown): value is MonitoringRunState =>
  RUN_STATES.some((item) => item.value === value)
const isRunStatus = (value: unknown): value is MonitoringRunStatus =>
  (RUN_STATUSES as readonly unknown[]).includes(value)
const isRange = (value: unknown): value is RunRange =>
  value === '' || RANGE_OPTIONS.some((item) => item.value === value)
const isProvider = (value: unknown): value is string =>
  (PROVIDERS as readonly unknown[]).includes(value)
const isChannel = (value: unknown): value is MonitoringChannel =>
  (CHANNELS as readonly unknown[]).includes(value)
/** 平台代码的形状；目录外的历史平台也接受。 */
const PLATFORM = /^[a-z0-9][a-z0-9_-]{0,63}$/
const isPlatform = (value: unknown): value is string =>
  typeof value === 'string' && PLATFORM.test(value)
const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value == null ? [] : [value]
function integer(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isInteger(number) && number >= min && number <= max ? number : null
}
function percent(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= 100 ? number : null
}

/**
 * 规范化：状态多选按固定顺序去重；越界的数字丢弃；互斥组合在前端就去掉（后端对它们返回 INVALID_QUERY）——
 * 进行中不能按失败率筛，已结束不能按卡住时长筛，两者也不能同时用（保留失败率）。
 */
export function normalizeRunFilters(input: RunFilters): RunFilters {
  const filters: RunFilters = {
    ...input,
    status: RUN_STATUSES.filter((status) => input.status.includes(status)),
    tenantId: input.tenantId?.trim() || null,
    siteId: input.siteId?.trim() || null,
    platform: isPlatform(input.platform) ? input.platform : null,
    channel: isChannel(input.channel) ? input.channel : null,
    provider: isProvider(input.provider) ? input.provider : null,
    minFailurePercent: percent(input.minFailurePercent),
    stuckMinutes: integer(input.stuckMinutes, 1, STUCK_MAX),
  }
  if (filters.state === 'active') filters.minFailurePercent = null
  if (filters.state === 'finished') filters.stuckMinutes = null
  if (filters.minFailurePercent !== null) filters.stuckMinutes = null
  return filters
}
/** 路由 query：默认值不写；status 是重复键；minFailure 是百分比；backup=1；tenantId / siteId 只写 GUID。 */
export function runFiltersToQuery(input: RunFilters): Record<string, string | string[]> {
  const filters = normalizeRunFilters(input)
  const query: Record<string, string | string[]> = {}
  if (filters.state !== 'active') query.state = filters.state
  if (filters.status.length) query.status = [...filters.status]
  if (isGuid(filters.tenantId)) query.tenantId = filters.tenantId
  if (isGuid(filters.siteId)) query.siteId = filters.siteId
  if (filters.platform) query.platform = filters.platform
  if (filters.channel) query.channel = filters.channel
  if (filters.backupOnly) query.backup = '1'
  if (filters.provider) query.provider = filters.provider
  if (filters.minFailurePercent !== null) query.minFailure = String(filters.minFailurePercent)
  if (filters.stuckMinutes !== null) query.stuck = String(filters.stuckMinutes)
  if (filters.range) query.range = filters.range
  return query
}
/** 从 URL 还原；未知取值一律丢弃。 */
export function runFiltersFromQuery(query: Record<string, unknown>): RunFilters {
  return normalizeRunFilters({
    state: isState(query.state) ? query.state : 'active',
    status: list(query.status).filter(isRunStatus),
    tenantId: isGuid(query.tenantId) ? query.tenantId : null,
    siteId: isGuid(query.siteId) ? query.siteId : null,
    platform: isPlatform(query.platform) ? query.platform : null,
    channel: isChannel(query.channel) ? query.channel : null,
    backupOnly: query.backup === '1',
    provider: isProvider(query.provider) ? query.provider : null,
    minFailurePercent: percent(query.minFailure),
    stuckMinutes: integer(query.stuck, 1, STUCK_MAX),
    range: isRange(query.range) ? query.range : '',
  })
}
/** 请求参数；时间范围按 now 换算成 [now − N, now)；cursor / limit 由调用方补充。 */
export function buildRunsQuery(
  input: RunFilters,
  includeSystemTenants: boolean,
  now: number,
): AdminMonitoringRunsQuery {
  const filters = normalizeRunFilters(input)
  const query: AdminMonitoringRunsQuery = { state: filters.state }
  if (filters.status.length) query.status = [...filters.status]
  if (filters.tenantId) query.tenantId = filters.tenantId
  if (filters.siteId) query.siteId = filters.siteId
  if (filters.platform) query.platform = filters.platform
  if (filters.channel) query.channel = filters.channel
  if (filters.backupOnly) query.backupOnly = true
  if (filters.provider) query.provider = filters.provider
  if (filters.minFailurePercent !== null) query.minFailureRate = filters.minFailurePercent / 100
  if (filters.stuckMinutes !== null) query.stuckMinutes = filters.stuckMinutes
  const range = RANGE_OPTIONS.find((item) => item.value === filters.range)
  if (range) {
    query.from = new Date(now - range.hours * 3_600_000).toISOString()
    query.to = new Date(now).toISOString()
  }
  if (includeSystemTenants) query.includeSystemTenants = true
  return query
}
/** 列表键：不含随时间推进的范围端点（只含范围档位），筛选内容不变时不重新加载。 */
export function runFiltersKey(filters: RunFilters, includeSystemTenants: boolean): string {
  const f = normalizeRunFilters(filters)
  return JSON.stringify([
    f.state,
    f.status,
    f.tenantId,
    f.siteId,
    f.platform,
    f.channel,
    f.backupOnly,
    f.provider,
    f.minFailurePercent,
    f.stuckMinutes,
    f.range,
    includeSystemTenants,
  ])
}
/** 是否有筛选：按规范化后的内容与默认值比较（只留在内存里的非 GUID 租户条件同样算数）。 */
export function hasRunFilters(input: RunFilters): boolean {
  const filters = normalizeRunFilters(input)
  return (
    filters.state !== 'active' ||
    filters.status.length > 0 ||
    !!filters.tenantId ||
    !!filters.siteId ||
    !!filters.platform ||
    !!filters.channel ||
    filters.backupOnly ||
    !!filters.provider ||
    filters.minFailurePercent !== null ||
    filters.stuckMinutes !== null ||
    !!filters.range
  )
}

// ---------- 时隙筛选（与 URL 同步） ----------

export interface SlotFilters {
  /** yyyy-MM-dd（北京时间）；空串 = 今天。 */
  date: string
  kind: MonitoringScheduleKind | null
  outcome: MonitoringSlotOutcome[]
  skipCode: string | null
  problemOnly: boolean
  tenantId: string | null
  siteId: string | null
}
export const EMPTY_SLOT_FILTERS: SlotFilters = {
  date: '',
  kind: null,
  outcome: [],
  skipCode: null,
  problemOnly: false,
  tenantId: null,
  siteId: null,
}
const isKind = (value: unknown): value is MonitoringScheduleKind =>
  (KINDS as readonly unknown[]).includes(value)
const isOutcome = (value: unknown): value is MonitoringSlotOutcome =>
  (OUTCOME_VALUES as readonly unknown[]).includes(value)
const SKIP_CODE_MAX = 64

export function normalizeSlotFilters(input: SlotFilters): SlotFilters {
  const skipCode = input.skipCode?.trim() || null
  return {
    ...input,
    date: DATE.test(input.date) ? input.date : '',
    kind: isKind(input.kind) ? input.kind : null,
    outcome: OUTCOME_VALUES.filter((outcome) => input.outcome.includes(outcome)),
    skipCode: skipCode && skipCode.length <= SKIP_CODE_MAX ? skipCode : null,
    tenantId: input.tenantId?.trim() || null,
    siteId: input.siteId?.trim() || null,
  }
}
export function slotFiltersToQuery(input: SlotFilters): Record<string, string | string[]> {
  const filters = normalizeSlotFilters(input)
  const query: Record<string, string | string[]> = {}
  if (filters.date) query.date = filters.date
  if (filters.kind) query.kind = filters.kind
  if (filters.outcome.length) query.outcome = [...filters.outcome]
  if (filters.skipCode) query.skipCode = filters.skipCode
  if (filters.problemOnly) query.problemOnly = '1'
  if (isGuid(filters.tenantId)) query.tenantId = filters.tenantId
  if (isGuid(filters.siteId)) query.siteId = filters.siteId
  return query
}
export function slotFiltersFromQuery(query: Record<string, unknown>): SlotFilters {
  return normalizeSlotFilters({
    date: typeof query.date === 'string' ? query.date : '',
    kind: isKind(query.kind) ? query.kind : null,
    outcome: list(query.outcome).filter(isOutcome),
    skipCode: typeof query.skipCode === 'string' ? query.skipCode : null,
    problemOnly: query.problemOnly === '1',
    tenantId: isGuid(query.tenantId) ? query.tenantId : null,
    siteId: isGuid(query.siteId) ? query.siteId : null,
  })
}
export function buildSlotsQuery(
  input: SlotFilters,
  includeSystemTenants: boolean,
): AdminMonitoringSlotsQuery {
  const filters = normalizeSlotFilters(input)
  const query: AdminMonitoringSlotsQuery = {}
  if (filters.date) query.date = filters.date
  if (filters.kind) query.kind = filters.kind
  if (filters.outcome.length) query.outcome = [...filters.outcome]
  if (filters.skipCode) query.skipCode = filters.skipCode
  if (filters.problemOnly) query.problemOnly = true
  if (filters.tenantId) query.tenantId = filters.tenantId
  if (filters.siteId) query.siteId = filters.siteId
  if (includeSystemTenants) query.includeSystemTenants = true
  return query
}
export function slotFiltersKey(filters: SlotFilters, includeSystemTenants: boolean): string {
  return JSON.stringify(buildSlotsQuery(filters, includeSystemTenants))
}
/** 汇总的键：只含日期与系统租户开关（汇总不受其他筛选影响）。 */
export function slotSummaryKey(filters: SlotFilters, includeSystemTenants: boolean): string {
  return JSON.stringify([normalizeSlotFilters(filters).date, includeSystemTenants])
}
/** 日期以外的筛选是否生效（「清空筛选」只清这些，保留日期）。 */
export function hasSlotFilters(filters: SlotFilters): boolean {
  return Object.keys(slotFiltersToQuery(filters)).some((key) => key !== 'date')
}
export function buildOverdueQuery(includeSystemTenants: boolean): AdminMonitoringOverdueQuery {
  return includeSystemTenants ? { includeSystemTenants: true } : {}
}

// ---------- 轮询 ----------

/** 实时部分的轮询间隔。 */
export const LIVE_POLL_MS = 15_000
/** 顶部状态条的刷新间隔。 */
export const STATUS_POLL_MS = 60_000
/** 失败退避：15 → 30 → 60 秒，上限 60 秒；成功后恢复 15 秒。 */
export function liveDelay(failures: number): number {
  return failures > 0 ? Math.min(LIVE_POLL_MS * 2 ** (failures - 1), 60_000) : LIVE_POLL_MS
}
/** 401 / 403：会话失效或没有系统管理员权限，停止轮询。 */
export function isAuthStop(failure: unknown): boolean {
  return failure instanceof ApiError && (failure.status === 401 || failure.status === 403)
}

// ---------- 顶部状态条 ----------

const POOL_STATUS: Readonly<Record<string, { label: string; tone: TagTone }>> = {
  healthy: { label: '正常', tone: 'good' },
  low: { label: '余额偏低', tone: 'warn' },
  exhausted: { label: '已耗尽', tone: 'bad' },
}
export function poolStatus(status: string): { label: string; tone: TagTone } {
  return POOL_STATUS[status] ?? { label: status, tone: 'neutral' }
}
export interface PoolCounts {
  available: number
  cooling: number
  exhausted: number
  invalid: number
  total: number
}
export function poolCounts(pool: CloroPool): PoolCounts {
  return {
    available: count(pool.availableKeys),
    cooling: count(pool.coolingKeys),
    exhausted: count(pool.exhaustedKeys),
    invalid: count(pool.invalidKeys),
    total: count(pool.totalKeys),
  }
}
export interface CapacityRow {
  platformKey: string
  channel: string
  available: boolean
  paused: boolean
  pauseReason: string | null
  waiting: number
  inProgress: number
  weeklyCapacity: number
  weeklyDemand: number
  expectedUncollected: number
}
/** 采集容量：每个「平台 + 渠道」一行，按平台目录、再按渠道排列，同一平台的两行相邻。 */
export function capacityRows(views: readonly CollectionCapacity[]): CapacityRow[] {
  return views
    .map((view) => ({
      platformKey: view.platformKey,
      channel: view.channel,
      available: view.capacity.available,
      paused: view.paused,
      pauseReason: view.pauseReason,
      waiting: count(view.queue.waiting),
      inProgress: count(view.queue.inProgress),
      weeklyCapacity: count(view.capacity.weeklyCapacity),
      weeklyDemand: count(view.capacity.weeklyDemand),
      expectedUncollected: count(view.capacity.expectedUncollected),
    }))
    .sort(
      (a, b) =>
        orderIn(PLATFORMS, a.platformKey) - orderIn(PLATFORMS, b.platformKey) ||
        orderIn(CHANNELS, a.channel) - orderIn(CHANNELS, b.channel),
    )
}

// ---------- 错误 ----------

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  INVALID_QUERY: '筛选条件不合法，请调整后重试。',
  INVALID_LIMIT: '每页数量不合法。',
  INVALID_CURSOR: '列表已变化，已从第一页重新加载。',
  ADMIN_REQUIRED: '当前账号没有系统管理员权限。',
  AUTHENTICATION_REQUIRED: '登录已过期，请重新登录。',
}
export function monitoringErrorCode(failure: unknown): string | null {
  return failure instanceof ApiError ? failure.code : null
}
export function monitoringErrorMessage(failure: unknown): string {
  const code = monitoringErrorCode(failure)
  return (code && ERROR_MESSAGES[code]) || errorMessage(failure)
}
