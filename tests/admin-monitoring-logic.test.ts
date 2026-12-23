import { describe, expect, it } from 'vitest'
import { ApiError } from '@/utils/request'
import type {
  AdminMonitoringLiveGroup,
  AdminMonitoringWindowGroup,
  AppCapacityQueue,
} from '@/api/adminMonitoring'
import {
  beijingDate,
  buildOverdueQuery,
  buildRunsQuery,
  buildSlotsQuery,
  capacityRows,
  channelLabel,
  dateOptions,
  EMPTY_RUN_FILTERS,
  EMPTY_SLOT_FILTERS,
  foldByChannel,
  formatAge,
  formatDuration,
  formatRate,
  formatTime,
  hasRunFilters,
  hasSlotFilters,
  isAuthStop,
  kindLabel,
  KINDS,
  liveDelay,
  mergeGroups,
  monitoringErrorMessage,
  outcomeInfo,
  OUTCOME_VALUES,
  poolCounts,
  poolStatus,
  PROVIDER_OPTIONS,
  providerLabel,
  reasonOptions,
  reasonText,
  runFiltersFromQuery,
  runFiltersKey,
  runFiltersToQuery,
  runStatus,
  slotFiltersFromQuery,
  slotFiltersKey,
  slotFiltersToQuery,
  slotSummaryKey,
  successRate,
  variantLabel,
  systemFromQuery,
  topReasonText,
  windowFromQuery,
  type RunFilters,
  type SlotFilters,
} from '@/views/Admin/Monitoring/logic'

const TENANT = '7b000000-0000-4000-8000-000000000002'
const SITE = '7b000000-0000-4000-8000-0000000000a1'
const NOW = Date.parse('2026-12-12T04:00:00Z') // 北京时间 12:00

const liveGroup = (overrides: Partial<AdminMonitoringLiveGroup>): AdminMonitoringLiveGroup => ({
  provider: 'cloro',
  engine: 'chatgpt',
  engineName: 'ChatGPT',
  channel: 'api',
  queued: 0,
  running: 0,
  oldestQueuedAt: null,
  ...overrides,
})
const windowGroup = (
  overrides: Partial<AdminMonitoringWindowGroup>,
): AdminMonitoringWindowGroup => ({
  provider: 'cloro',
  engine: 'chatgpt',
  engineName: 'ChatGPT',
  channel: 'api',
  completed: 0,
  failed: 0,
  notCollected: 0,
  successRate: null,
  collectorFailedTasks: null,
  ...overrides,
})
const runs = (overrides: Partial<RunFilters> = {}): RunFilters => ({
  ...EMPTY_RUN_FILTERS,
  ...overrides,
})
const slots = (overrides: Partial<SlotFilters> = {}): SlotFilters => ({
  ...EMPTY_SLOT_FILTERS,
  ...overrides,
})

describe('成功率与格式', () => {
  it('成功率 = 已完成 ÷（已完成 + 失败 + 未采集），分母为 0 时为空；显示为百分比，空值显示「—」', () => {
    expect(successRate(3, 1, 0)).toBe(0.75)
    expect(successRate(0, 0, 2)).toBe(0)
    expect(successRate(0, 0, 0)).toBeNull()
    expect(formatRate(0.75)).toBe('75%')
    expect(formatRate('0.5')).toBe('50%')
    expect(formatRate(0)).toBe('0%')
    expect(formatRate(null)).toBe('—')
  })

  it('时长按秒、分、小时、天分档；空值、负数显示「—」', () => {
    expect(formatDuration(45)).toBe('45 秒')
    expect(formatDuration('720')).toBe('12 分')
    expect(formatDuration(3 * 3600)).toBe('3 小时')
    expect(formatDuration(3 * 3600 + 5 * 60)).toBe('3 小时 5 分')
    expect(formatDuration(2 * 86400 + 4 * 3600)).toBe('2 天 4 小时')
    expect(formatDuration(86400)).toBe('1 天')
    expect(formatDuration(null)).toBe('—')
    expect(formatDuration(-1)).toBe('—')
  })

  it('距今时长；未来时间按 0，空值和无法解析显示「—」', () => {
    expect(formatAge(new Date(NOW - 90 * 60_000).toISOString(), NOW)).toBe('1 小时 30 分前')
    expect(formatAge(new Date(NOW + 60_000).toISOString(), NOW)).toBe('0 秒前')
    expect(formatAge(null, NOW)).toBe('—')
    expect(formatAge('bad', NOW)).toBe('—')
  })

  it('时间按北京时间显示；北京日期跨 0 点', () => {
    expect(formatTime('2026-12-11T16:30:05Z')).toContain('00:30:05')
    expect(formatTime(null)).toBe('—')
    expect(beijingDate(Date.parse('2026-12-11T15:59:59Z'))).toBe('2026-12-11')
    expect(beijingDate(Date.parse('2026-12-11T16:00:00Z'))).toBe('2026-12-12')
    const dates = dateOptions(NOW)
    expect(dates).toHaveLength(31)
    expect(dates[0]).toBe('2026-12-12')
    expect(dates.at(-1)).toBe('2026-11-12')
  })
})

describe('文案', () => {
  it('执行结果、轮次状态、渠道、Provider 有中文文案；未知值原样显示', () => {
    expect(OUTCOME_VALUES).toHaveLength(9)
    expect(outcomeInfo('overdue')).toEqual({ label: '逾期未处理', tone: 'bad' })
    expect(outcomeInfo('not_collected').label).toBe('未采集')
    expect(outcomeInfo('mystery')).toEqual({ label: 'mystery', tone: 'neutral' })
    expect(runStatus('partial_failed').label).toBe('部分失败')
    expect(runStatus('weird').label).toBe('weird')
    // 渠道 web 是网页端采集与旧桌面网页采集共用的值，统称「网页」；Provider 再区分两者。
    expect(channelLabel('web')).toBe('网页')
    expect(channelLabel('other')).toBe('other')
    expect(providerLabel('app_collector')).toBe('App 采集')
    expect(providerLabel('web_collector')).toBe('网页端采集')
    expect(providerLabel('domestic_collector')).toBe('桌面网页采集')
    expect(PROVIDER_OPTIONS.map((option) => option.value).slice(-3)).toEqual([
      'app_collector',
      'web_collector',
      'domestic_collector',
    ])
    expect(providerLabel('new_provider')).toBe('new_provider')
  })

  it('原因码：已知码「说明（码）」，未知码原样显示；异常租户的 topReason 可能是执行结果名', () => {
    expect(reasonText('CREDIT_INSUFFICIENT')).toBe('积分不足（CREDIT_INSUFFICIENT）')
    expect(reasonText('SOMETHING_NEW')).toBe('SOMETHING_NEW')
    expect(topReasonText('partial_failed')).toBe('部分失败')
    expect(topReasonText('TENANT_FROZEN')).toBe('团队已冻结（TENANT_FROZEN）')
  })
})

describe('分组合并与按渠道折叠', () => {
  it('实时与窗口按 (provider, engine) 合并；只在一边出现的组另一边记 0；同一引擎不同 Provider 是两组', () => {
    const merged = mergeGroups(
      [
        liveGroup({ queued: 2, running: 1, oldestQueuedAt: '2026-12-12T03:00:00Z' }),
        liveGroup({
          provider: 'app_collector',
          engine: 'doubao',
          engineName: '豆包',
          channel: 'app',
          queued: '7',
        }),
      ],
      [
        windowGroup({ completed: 9, failed: 1, notCollected: 0, successRate: 0.9 }),
        windowGroup({ provider: 'doubao_api', engine: 'doubao', engineName: '豆包', completed: 5 }),
      ],
    )
    expect(merged.map((row) => `${row.channel}:${row.provider}:${row.engine}`)).toEqual([
      'api:cloro:chatgpt',
      'api:doubao_api:doubao',
      'app:app_collector:doubao',
    ])
    expect(merged[0]).toMatchObject({
      queued: 2,
      running: 1,
      completed: 9,
      failed: 1,
      successRate: 0.9,
    })
    expect(merged[1]).toMatchObject({ queued: 0, running: 0, completed: 5, successRate: 1 })
    expect(merged[2]).toMatchObject({ queued: 7, completed: 0, successRate: null })
  })

  it('折叠固定三行 API、App、网页：合计求和、成功率由合计重新算（不是平均）、最早排队取最小', () => {
    const rows = foldByChannel(
      mergeGroups(
        [
          liveGroup({ queued: 1, oldestQueuedAt: '2026-12-12T03:00:00Z' }),
          liveGroup({
            provider: 'doubao_api',
            engine: 'doubao',
            queued: 1,
            oldestQueuedAt: '2026-12-12T01:00:00Z',
          }),
        ],
        [
          windowGroup({ completed: 1, failed: 0 }), // 组成功率 100%
          windowGroup({ provider: 'doubao_api', engine: 'doubao', completed: 1, failed: 3 }), // 组成功率 25%
        ],
      ),
    )
    expect(rows.map((row) => row.channel)).toEqual(['api', 'app', 'web'])
    const api = rows[0]!
    expect(api).toMatchObject({ queued: 2, completed: 2, failed: 3, notCollected: 0 })
    expect(api.successRate).toBeCloseTo(0.4) // 2 ÷ 5，不是 (1 + 0.25) ÷ 2
    expect(api.oldestQueuedAt).toBe('2026-12-12T01:00:00Z')
    expect(api.collectorFailedTasks).toBeNull()
    expect(rows[1]).toMatchObject({ queued: 0, completed: 0, successRate: null, groups: [] })
    expect(rows[2]).toMatchObject({ successRate: null, collectorFailedTasks: 0, groups: [] })
  })

  it('网页渠道：桌面网页的失败采集任务单列求和，不进成功率；网页端采集与桌面网页同在 web 行', () => {
    const rows = foldByChannel(
      mergeGroups(
        [],
        [
          windowGroup({
            provider: 'domestic_collector',
            engine: 'doubao',
            channel: 'web',
            collectorFailedTasks: 3,
          }),
          windowGroup({
            provider: 'domestic_collector',
            engine: 'kimi',
            channel: 'web',
            completed: 2,
            collectorFailedTasks: '1',
          }),
          // 网页端采集的终态失败计入未采集，没有失败的采集任务。
          windowGroup({
            provider: 'web_collector',
            engine: 'ernie',
            channel: 'web',
            completed: 2,
            notCollected: 2,
          }),
        ],
      ),
    )
    const web = rows[2]!
    expect(web.collectorFailedTasks).toBe(4)
    expect(web.successRate).toBeCloseTo(4 / 6)
    expect(web.groups.map((group) => group.provider)).toContain('web_collector')
    expect(web.groups[0]).toMatchObject({ collectorFailedTasks: 3, successRate: null })
  })

  it('不认识的渠道追加在三行之后；两边都没有数据时三行全为 0', () => {
    expect(foldByChannel(mergeGroups(null, null)).map((row) => row.groups.length)).toEqual([
      0, 0, 0,
    ])
    const rows = foldByChannel(mergeGroups([liveGroup({ channel: 'future', queued: 1 })], []))
    expect(rows.map((row) => row.channel)).toEqual(['api', 'app', 'web', 'future'])
  })
})

describe('原因筛选项', () => {
  it('异常的排在前面，再按数量倒序、原因码字典序；当前选中但不在分布里的码追加在末尾', () => {
    const options = reasonOptions(
      [
        { code: 'MONITORING_NOT_DUE', count: 30, tenants: 10, normal: true },
        { code: 'TENANT_FROZEN', count: 2, tenants: 1, normal: false },
        { code: 'UNKNOWN', count: '5', tenants: 2, normal: false },
        { code: 'CREDIT_INSUFFICIENT', count: 5, tenants: 3, normal: false },
        { code: 'SCHEDULE_DISABLED', count: 30, tenants: 4, normal: true },
      ],
      'GONE_CODE',
    )
    expect(options.map((option) => option.value)).toEqual([
      'CREDIT_INSUFFICIENT',
      'UNKNOWN',
      'TENANT_FROZEN',
      'MONITORING_NOT_DUE',
      'SCHEDULE_DISABLED',
      'GONE_CODE',
    ])
    expect(options[0]).toMatchObject({
      label: '积分不足（CREDIT_INSUFFICIENT）',
      count: 5,
      normal: false,
    })
    expect(options.at(-1)).toMatchObject({ label: 'GONE_CODE', count: 0, normal: false })
    expect(reasonOptions(null)).toEqual([])
    expect(reasonOptions([{ code: 'A', count: 1, tenants: 1, normal: false }], 'A')).toHaveLength(1)
  })
})

describe('查询串：系统租户开关与窗口', () => {
  it('system=1 才算打开；窗口默认 today，未知值退回 today', () => {
    expect(systemFromQuery({ system: '1' })).toBe(true)
    expect(systemFromQuery({ system: 'true' })).toBe(false)
    expect(systemFromQuery({})).toBe(false)
    expect(windowFromQuery({ window: '7d' })).toBe('7d')
    expect(windowFromQuery({ window: '30d' })).toBe('today')
  })
})

describe('查询串：轮次筛选', () => {
  it('默认值不写进 URL；状态多值按固定顺序、重复键；失败率写百分比；非 GUID 的 ID 不写', () => {
    expect(runFiltersToQuery(EMPTY_RUN_FILTERS)).toEqual({})
    expect(hasRunFilters(EMPTY_RUN_FILTERS)).toBe(false)
    expect(
      runFiltersToQuery(
        runs({
          state: 'finished',
          status: ['failed', 'partial_failed', 'failed'],
          tenantId: TENANT,
          siteId: 'not-a-guid',
          provider: 'doubao_api',
          minFailurePercent: 50,
          range: '3d',
        }),
      ),
    ).toEqual({
      state: 'finished',
      status: ['partial_failed', 'failed'],
      tenantId: TENANT,
      provider: 'doubao_api',
      minFailure: '50',
      range: '3d',
    })
    expect(hasRunFilters(runs({ siteId: 'not-a-guid' }))).toBe(true)
  })

  it('从 URL 还原：未知取值丢弃，单个 status 也接受；往返一致', () => {
    const filters = runFiltersFromQuery({
      state: 'finished',
      status: 'failed',
      tenantId: 'x',
      siteId: SITE,
      provider: 'unknown_provider',
      minFailure: '120',
      range: '30d',
    })
    expect(filters).toEqual(runs({ state: 'finished', status: ['failed'], siteId: SITE }))
    const full = runs({
      state: 'all',
      status: ['queued'],
      provider: 'cloro',
      stuckMinutes: 30,
      range: '6h',
    })
    expect(runFiltersFromQuery(runFiltersToQuery(full))).toEqual(full)
  })

  it('互斥组合在前端去掉：进行中不带失败率，已结束不带卡住时长，两者同时只保留失败率', () => {
    expect(runFiltersToQuery(runs({ minFailurePercent: 30 }))).toEqual({})
    expect(runFiltersToQuery(runs({ state: 'finished', stuckMinutes: 30 }))).toEqual({
      state: 'finished',
    })
    expect(
      runFiltersToQuery(runs({ state: 'all', stuckMinutes: 30, minFailurePercent: 10 })),
    ).toEqual({
      state: 'all',
      minFailure: '10',
    })
    expect(runFiltersFromQuery({ stuck: '0' }).stuckMinutes).toBeNull()
    expect(runFiltersFromQuery({ stuck: '14401' }).stuckMinutes).toBeNull()
    expect(runFiltersFromQuery({ stuck: '1.5' }).stuckMinutes).toBeNull()
  })

  it('请求参数：失败率换成 0–1；时间范围按 now 换成 [now − N, now)；系统租户开关只在打开时传', () => {
    const query = buildRunsQuery(
      runs({
        state: 'finished',
        status: ['failed'],
        minFailurePercent: 25,
        range: '7d',
        tenantId: TENANT,
      }),
      true,
      NOW,
    )
    expect(query).toEqual({
      state: 'finished',
      status: ['failed'],
      tenantId: TENANT,
      minFailureRate: 0.25,
      from: new Date(NOW - 168 * 3_600_000).toISOString(),
      to: new Date(NOW).toISOString(),
      includeSystemTenants: true,
    })
    expect(buildRunsQuery(EMPTY_RUN_FILTERS, false, NOW)).toEqual({ state: 'active' })
    expect(buildRunsQuery(runs({ stuckMinutes: 60 }), false, NOW)).toEqual({
      state: 'active',
      stuckMinutes: 60,
    })
  })

  it('列表键只含范围档位，不随时间推进变化；系统租户开关会改变键', () => {
    expect(runFiltersKey(runs({ range: '24h' }), false)).toBe(
      runFiltersKey(runs({ range: '24h' }), false),
    )
    expect(runFiltersKey(EMPTY_RUN_FILTERS, false)).not.toBe(runFiltersKey(EMPTY_RUN_FILTERS, true))
  })
})

describe('查询串：时隙筛选', () => {
  it('默认值不写；outcome 按固定顺序；problemOnly 写 1；非法日期与过长原因码丢弃', () => {
    expect(slotFiltersToQuery(EMPTY_SLOT_FILTERS)).toEqual({})
    expect(
      slotFiltersToQuery(
        slots({
          date: '2026-12-01',
          kind: 'app',
          outcome: ['failed', 'overdue'],
          skipCode: ' CREDIT_INSUFFICIENT ',
          problemOnly: true,
          tenantId: TENANT,
          siteId: SITE,
        }),
      ),
    ).toEqual({
      date: '2026-12-01',
      kind: 'app',
      outcome: ['overdue', 'failed'],
      skipCode: 'CREDIT_INSUFFICIENT',
      problemOnly: '1',
      tenantId: TENANT,
      siteId: SITE,
    })
    expect(slotFiltersToQuery(slots({ date: '12/01', skipCode: 'X'.repeat(65) }))).toEqual({})
  })

  it('从 URL 还原：未知类型与结果丢弃；往返一致', () => {
    expect(
      slotFiltersFromQuery({ kind: 'weekly', outcome: ['failed', 'nope'], problemOnly: 'true' }),
    ).toEqual(slots({ outcome: ['failed'] }))
    const full = slots({
      date: '2026-12-10',
      kind: 'daily',
      outcome: ['skipped'],
      skipCode: 'UNKNOWN',
      problemOnly: true,
    })
    expect(slotFiltersFromQuery(slotFiltersToQuery(full))).toEqual(full)
  })

  it('网页端计划：kind=web 可从 URL 还原，类型与变体都显示「网页端计划」', () => {
    expect(KINDS).toEqual(['daily', 'app', 'web', 'custom'])
    expect(slotFiltersFromQuery({ kind: 'web' })).toEqual(slots({ kind: 'web' }))
    expect(slotFiltersToQuery(slots({ kind: 'web' }))).toEqual({ kind: 'web' })
    expect(kindLabel('web')).toBe('网页端计划')
    expect(variantLabel('web')).toBe('网页端计划')
    expect(
      variantLabel('web', {
        mainLocalTime: '10:30',
      } as Parameters<typeof variantLabel>[1]),
    ).toBe('网页端计划 10:30')
  })

  it('夹具：网页端计划的时隙归入 web，汇总固定四行', async () => {
    const { handleAdminMonitoring } = await import('./admin-monitoring-fixture.mjs')
    type Page = {
      items: { schedule: { name: string; kind: string; variant: string } }[]
      summary: { byKind: { kind: string; total: number }[] }
    }
    const url = new URL('http://fixture/admin/monitoring/schedule-slots?kind=web')
    const page = handleAdminMonitoring<Page>('GET', '/admin/monitoring/schedule-slots', url, {
      isAdmin: true,
    })!.body
    expect(page.items.length).toBeGreaterThan(0)
    for (const item of page.items)
      expect(item.schedule).toMatchObject({
        name: 'jogeoai:auto-prompt-monitoring:web:v1',
        kind: 'web',
        variant: 'web',
      })
    expect(page.summary.byKind.map((row) => row.kind)).toEqual(['daily', 'app', 'web', 'custom'])
    expect(page.summary.byKind.find((row) => row.kind === 'web')!.total).toBe(page.items.length)
  })

  it('请求参数与键：汇总键只含日期与开关；「清空筛选」不把日期算作筛选', () => {
    expect(buildSlotsQuery(slots({ outcome: ['failed'], problemOnly: true }), true)).toEqual({
      outcome: ['failed'],
      problemOnly: true,
      includeSystemTenants: true,
    })
    expect(buildSlotsQuery(EMPTY_SLOT_FILTERS, false)).toEqual({})
    expect(slotSummaryKey(slots({ kind: 'app' }), false)).toBe(
      slotSummaryKey(EMPTY_SLOT_FILTERS, false),
    )
    expect(slotSummaryKey(slots({ date: '2026-12-01' }), false)).not.toBe(
      slotSummaryKey(EMPTY_SLOT_FILTERS, false),
    )
    expect(slotFiltersKey(slots({ kind: 'app' }), false)).not.toBe(
      slotFiltersKey(EMPTY_SLOT_FILTERS, false),
    )
    expect(hasSlotFilters(slots({ date: '2026-12-01' }))).toBe(false)
    expect(hasSlotFilters(slots({ problemOnly: true }))).toBe(true)
    expect(buildOverdueQuery(false)).toEqual({})
    expect(buildOverdueQuery(true)).toEqual({ includeSystemTenants: true })
  })
})

describe('轮询与错误', () => {
  it('失败退避 15 → 30 → 60 秒，上限 60 秒；401 / 403 停止', () => {
    expect([0, 1, 2, 3, 4].map(liveDelay)).toEqual([15_000, 15_000, 30_000, 60_000, 60_000])
    expect(isAuthStop(new ApiError('x', 401, 'AUTHENTICATION_REQUIRED'))).toBe(true)
    expect(isAuthStop(new ApiError('x', 403, 'ADMIN_REQUIRED'))).toBe(true)
    expect(isAuthStop(new ApiError('x', 500, 'HTTP_500'))).toBe(false)
    expect(isAuthStop(new Error('network'))).toBe(false)
  })

  it('错误码有中文提示，没有对应码时退回后端文案', () => {
    expect(monitoringErrorMessage(new ApiError('后端', 400, 'INVALID_QUERY'))).toBe(
      '筛选条件不合法，请调整后重试。',
    )
    expect(monitoringErrorMessage(new ApiError('后端说明', 500, 'HTTP_500'))).toBe('后端说明')
  })
})

describe('顶部状态条', () => {
  it('key 池计数与状态文案；容量按平台展开', () => {
    expect(
      poolCounts({
        totalKeys: '4',
        availableKeys: 2,
        coolingKeys: 1,
        exhaustedKeys: 1,
        invalidKeys: 0,
        status: 'low',
        knownCreditsRemaining: null,
        earliestCycleResetsAt: null,
        nextAvailableAt: null,
      }),
    ).toEqual({ available: 2, cooling: 1, exhausted: 1, invalid: 0, total: 4 })
    expect(poolStatus('low')).toEqual({ label: '余额偏低', tone: 'warn' })
    expect(poolStatus('odd').label).toBe('odd')
    const view = {
      capacity: {
        platform: 'doubao',
        available: false,
        activeBindings: 1,
        expectedUncollected: '3',
        measuredWeekly: null,
        rateLimitWeekly: 100,
        weeklyCapacity: 100,
        weeklyDemand: 103,
      },
      queue: { platformCode: 'doubao', waiting: '12', inProgress: 2 },
    } as AppCapacityQueue
    expect(capacityRows([view])).toEqual([
      {
        platform: 'doubao',
        available: false,
        waiting: 12,
        inProgress: 2,
        weeklyCapacity: 100,
        weeklyDemand: 103,
        expectedUncollected: 3,
      },
    ])
  })
})
