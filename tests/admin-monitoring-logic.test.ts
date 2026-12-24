import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@/utils/request'
import type {
  AdminMonitoringLiveChannel,
  AdminMonitoringOverview,
  AdminMonitoringPlatformGroup,
  AdminMonitoringRunPage,
  AdminMonitoringWindowChannel,
  CollectionCapacity,
} from '@/api/adminMonitoring'
import PlatformGroupTable from '@/views/Admin/Monitoring/components/PlatformGroupTable.vue'
import {
  beijingDate,
  buildOverdueQuery,
  buildRunsQuery,
  buildSlotsQuery,
  capacityRows,
  CHANNEL_OPTIONS,
  dateOptions,
  EMPTY_RUN_FILTERS,
  EMPTY_SLOT_FILTERS,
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
  mergePlatforms,
  monitoringErrorMessage,
  outcomeInfo,
  OUTCOME_VALUES,
  platformOptions,
  poolCounts,
  poolStatus,
  PROVIDER_OPTIONS,
  providerLabel,
  reasonLabel,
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

const live = (
  platformKey: string,
  ...channels: Partial<AdminMonitoringLiveChannel>[]
): AdminMonitoringPlatformGroup<AdminMonitoringLiveChannel> => ({
  platformKey,
  channels: channels.map((row) => ({
    channel: 'app',
    queued: 0,
    running: 0,
    oldestQueuedAt: null,
    ...row,
  })),
})
const ended = (
  platformKey: string,
  ...channels: Partial<AdminMonitoringWindowChannel>[]
): AdminMonitoringPlatformGroup<AdminMonitoringWindowChannel> => ({
  platformKey,
  channels: channels.map((row) => ({
    channel: 'app',
    completed: 0,
    failed: 0,
    notCollected: 0,
    successRate: null,
    collectorFailedTasks: null,
    backupTasks: 0,
    ...row,
  })),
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
    expect(CHANNEL_OPTIONS).toEqual([
      { value: 'app', label: 'App' },
      { value: 'web', label: '网页端' },
      { value: 'api', label: 'API' },
    ])
    // 轮次的目标只到平台：能显示，但不是 Provider 筛选项。
    expect(providerLabel('domestic_platform')).toBe('国内平台')
    expect(PROVIDER_OPTIONS.map((option) => option.value)).not.toContain('domestic_platform')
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
    expect(reasonLabel('APP_NOT_COLLECTED_CITATIONS')).toBe('未获取到足够的引用来源')
    expect(reasonLabel('CREDIT_PARTIAL')).toBe('部分提问因积分不足未采集')
    expect(reasonLabel('PLAN_RETIRED')).toBe('计划已退役')
    // 国内平台计划同时覆盖 App 与网页端。
    expect(reasonLabel('APP_SELECTION_TRIMMED')).toBe('部分提问或平台未纳入')
    expect(topReasonText('partial_failed')).toBe('部分失败')
    expect(topReasonText('TENANT_FROZEN')).toBe('团队已冻结（TENANT_FROZEN）')
  })
})

describe('按平台、再按渠道合并', () => {
  it('实时与窗口按平台和渠道合并，只在一边出现的渠道另一边记 0；平台行是各渠道合计，成功率由合计重算', () => {
    const rows = mergePlatforms(
      [
        live(
          'doubao',
          { queued: '7', running: 1, oldestQueuedAt: '2026-12-12T03:00:00Z' },
          { channel: 'web', queued: 2, oldestQueuedAt: '2026-12-12T01:00:00Z' },
        ),
      ],
      [
        ended(
          'doubao',
          // 渠道成功率分别为 100% 与 25%，合计为 2 ÷ 5，不是平均值。
          { completed: 1, successRate: 1 },
          { channel: 'api', completed: 1, failed: 1, notCollected: '2', successRate: 0.25 },
        ),
      ],
    )
    expect(rows).toHaveLength(1)
    const [doubao] = rows
    expect(doubao).toMatchObject({
      platformKey: 'doubao',
      name: '豆包',
      queued: 9,
      running: 1,
      oldestQueuedAt: '2026-12-12T01:00:00Z',
      completed: 2,
      failed: 1,
      notCollected: 2,
      collectorFailedTasks: null,
    })
    expect(doubao!.successRate).toBeCloseTo(0.4)
    expect(doubao!.channels.map((row) => row.channel)).toEqual(['app', 'web', 'api'])
    expect(doubao!.channels[1]).toMatchObject({ queued: 2, completed: 0, successRate: null })
    expect(doubao!.channels[2]).toMatchObject({ queued: 0, successRate: 0.25 })
  })

  it('备用补采数按渠道显示并计入平台合计', () => {
    const [qwen] = mergePlatforms(null, [
      ended(
        'qwen',
        { channel: 'web', completed: 20 },
        { channel: 'app', completed: 3, backupTasks: '16' },
      ),
    ])
    expect(qwen!.backupTasks).toBe(16)
    expect(qwen!.channels.map((row) => [row.channel, row.backupTasks])).toEqual([
      ['app', 16],
      ['web', 0],
    ])
  })

  it('平台按模型目录排列、国内在前，目录外的历史平台排在末尾；两边都没有数据时为空', () => {
    const rows = mergePlatforms(
      [live('old_engine', { queued: 1 }), live('chatgpt', { channel: 'api', queued: 1 })],
      [ended('ernie', { channel: 'web', completed: 1 }), ended('doubao', { completed: 1 })],
    )
    expect(rows.map((row) => row.platformKey)).toEqual(['doubao', 'ernie', 'chatgpt', 'old_engine'])
    expect(rows.at(-1)!.name).toBe('old_engine')
    expect(mergePlatforms(null, undefined)).toEqual([])
  })

  it('历史桌面网页的失败采集任务单独求和，不进成功率', () => {
    const [kimi] = mergePlatforms(null, [
      ended(
        'kimi',
        { channel: 'web', completed: 2, collectorFailedTasks: '4' },
        { channel: 'app', notCollected: 2 },
      ),
    ])
    expect(kimi).toMatchObject({ collectorFailedTasks: 4, successRate: 0.5 })
    expect(kimi!.channels[0]!.collectorFailedTasks).toBeNull()
  })

  it('渲染：默认只列平台与备用补采列；窗口没加载时显示「—」；没有数据时有说明', async () => {
    const render = (props: Partial<InstanceType<typeof PlatformGroupTable>['$props']> = {}) =>
      renderToString(
        createSSRApp({
          render: () =>
            h(PlatformGroupTable, {
              rows: mergePlatforms(
                [live('doubao', { queued: 3 })],
                [ended('doubao', { completed: 8, backupTasks: 5 })],
              ),
              now: NOW,
              liveLoaded: true,
              windowLoaded: true,
              loading: false,
              ...props,
            }),
        }),
      )
    const table = await render()
    expect(table).toContain('豆包')
    expect(table).toContain('备用补采')
    expect(table).toContain('aria-expanded="false"')
    expect(table).toContain('查看含备用补采的轮次')
    // 渠道在展开后才出现；没有桌面网页失败时不占一列。
    expect(table).not.toContain('查看该渠道的轮次')
    expect(table).not.toContain('失败的采集任务')
    const pending = await render({ windowLoaded: false })
    expect(pending).toContain('—')
    expect(pending).not.toContain('查看含备用补采的轮次')
    expect(await render({ rows: [] })).toContain('也没有已结束的检测')
    expect(await render({ rows: [], windowLoaded: false })).toContain('尚未加载')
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

  it('平台、渠道与只看备用补采写入 URL 和请求，算作筛选；取值不合法时丢弃', () => {
    const filters = runs({ state: 'all', platform: 'doubao', channel: 'web', backupOnly: true })
    const query = { state: 'all', platform: 'doubao', channel: 'web', backup: '1' }
    expect(runFiltersToQuery(filters)).toEqual(query)
    expect(runFiltersFromQuery(query)).toEqual(filters)
    expect(buildRunsQuery(filters, false, NOW)).toEqual({
      state: 'all',
      platform: 'doubao',
      channel: 'web',
      backupOnly: true,
    })
    for (const one of [{ platform: 'doubao' }, { channel: 'app' as const }, { backupOnly: true }]) {
      expect(hasRunFilters(runs(one))).toBe(true)
      expect(runFiltersKey(runs(one), false)).not.toBe(runFiltersKey(EMPTY_RUN_FILTERS, false))
    }
    expect(
      runFiltersFromQuery({ platform: 'Bad Name', channel: 'platform', backup: 'true' }),
    ).toEqual(EMPTY_RUN_FILTERS)
    expect(buildRunsQuery(runs(), false, NOW)).not.toHaveProperty('backupOnly')
  })

  it('平台选项按国内 / 国外分组；URL 带来的历史平台仍能在下拉里看到', () => {
    const [domestic, international] = platformOptions()
    expect(domestic!.options.map((item) => item.value)).toContain('ernie')
    expect(international!.options.map((item) => item.value)).toContain('chatgpt')
    expect(
      platformOptions('old_engine')
        .flatMap((section) => section.options)
        .filter((item) => item.value === 'old_engine'),
    ).toHaveLength(1)
  })

  it('夹具：轮次按平台、渠道与备用补采筛选，行内是检测实际用到的渠道', async () => {
    const { handleAdminMonitoring } = await import('./admin-monitoring-fixture.mjs')
    const read = (query: string) =>
      handleAdminMonitoring<AdminMonitoringRunPage>(
        'GET',
        '/admin/monitoring/runs',
        new URL(`http://fixture/admin/monitoring/runs?state=all&limit=100&${query}`),
        { isAdmin: true },
      )!
    const backup = read('platform=doubao&channel=web&backupOnly=true').body.items
    expect(backup.length).toBeGreaterThan(0)
    for (const run of backup) {
      expect(run.channels).toContain('web')
      expect(Number(run.backupTasks)).toBeGreaterThan(0)
      expect(run).not.toHaveProperty('channel')
    }
    expect(read('platform=chatgpt').body.items.every((run) => run.channels[0] === 'api')).toBe(true)
    expect(read('channel=desktop').status).toBe(400)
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

  it('计划类型：国内平台为现役计划并附当前时刻；App 与网页端计划只作历史，时刻只取时隙键', () => {
    expect(KINDS).toEqual(['daily', 'domestic', 'app', 'web', 'custom'])
    expect(slotFiltersFromQuery({ kind: 'domestic' })).toEqual(slots({ kind: 'domestic' }))
    expect(slotFiltersToQuery(slots({ kind: 'domestic' }))).toEqual({ kind: 'domestic' })
    expect(slotFiltersFromQuery({ kind: 'web' })).toEqual(slots({ kind: 'web' }))
    expect(kindLabel('domestic')).toBe('国内平台')
    expect(kindLabel('app')).toBe('App 采集（历史）')
    expect(kindLabel('web')).toBe('网页端计划（历史）')
    const times = { mainLocalTime: '10:30' } as Parameters<typeof variantLabel>[1]
    expect(variantLabel('domestic', times)).toBe('国内平台计划 10:30')
    expect(variantLabel('app', times)).toBe('App 计划（已停用）')
    expect(variantLabel('web', times, '20261220T1201')).toBe('网页端计划（已停用） 12:01')
  })

  it('夹具：今天只有现役计划，历史日期仍能看到 App 与网页端计划；汇总固定五行', async () => {
    const { handleAdminMonitoring } = await import('./admin-monitoring-fixture.mjs')
    type Page = {
      items: { schedule: { name: string; kind: string; variant: string } }[]
      summary: { byKind: { kind: string; total: number }[] }
    }
    const read = (query: string) =>
      handleAdminMonitoring<Page>(
        'GET',
        '/admin/monitoring/schedule-slots',
        new URL(`http://fixture/admin/monitoring/schedule-slots?${query}`),
        { isAdmin: true },
      )!.body
    const today = read('kind=domestic')
    expect(today.items.length).toBeGreaterThan(0)
    for (const item of today.items)
      expect(item.schedule).toMatchObject({
        name: 'jogeoai:auto-prompt-monitoring:domestic:v1',
        variant: 'domestic',
      })
    expect(today.summary.byKind.map((row) => row.kind)).toEqual([...KINDS])
    expect(read('kind=web').items).toEqual([])
    const yesterday = beijingDate(Date.now() - 86_400_000)
    expect(read(`kind=web&date=${yesterday}`).items.length).toBeGreaterThan(0)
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
  it('key 池计数与状态文案', () => {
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
  })
  it('采集容量每个「平台 + 渠道」一行，同一平台相邻、App 在前；带入口停用与暂停状态', () => {
    const view = (
      platformKey: string,
      channel: string,
      patch: Partial<CollectionCapacity> = {},
      available = true,
    ): CollectionCapacity => ({
      platformKey,
      channel,
      paused: false,
      pauseReason: null,
      capacity: {
        platform: platformKey,
        available,
        activeBindings: 1,
        expectedUncollected: '3',
        measuredWeekly: null,
        rateLimitWeekly: 100,
        weeklyCapacity: 100,
        weeklyDemand: 103,
      },
      queue: { platformCode: platformKey, waiting: '12', inProgress: 2 },
      ...patch,
    })
    const rows = capacityRows([
      view('qwen', 'web', { paused: true, pauseReason: 'challenge_required' }),
      view('doubao', 'web', {}, false),
      view('doubao', 'app'),
    ])
    expect(rows.map((row) => `${row.platformKey}:${row.channel}`)).toEqual([
      'doubao:app',
      'doubao:web',
      'qwen:web',
    ])
    expect(rows[0]).toEqual({
      platformKey: 'doubao',
      channel: 'app',
      available: true,
      paused: false,
      pauseReason: null,
      waiting: 12,
      inProgress: 2,
      weeklyCapacity: 100,
      weeklyDemand: 103,
      expectedUncollected: 3,
    })
    expect(rows[1]!.available).toBe(false)
    expect(rows[2]).toMatchObject({ paused: true, pauseReason: 'challenge_required' })
  })
  it('夹具概览：各渠道之和等于总数，国内平台带备用补采数', async () => {
    const { handleAdminMonitoring } = await import('./admin-monitoring-fixture.mjs')
    const { body } = handleAdminMonitoring<AdminMonitoringOverview>(
      'GET',
      '/admin/monitoring/overview',
      new URL('http://fixture/admin/monitoring/overview'),
      { isAdmin: true },
    )!
    const rows = mergePlatforms(body.live.platforms, body.window!.platforms)
    const sum = (key: 'queued' | 'completed' | 'notCollected') =>
      rows.reduce((total, row) => total + row[key], 0)
    expect(sum('queued')).toBe(Number(body.live.queued))
    expect(sum('completed')).toBe(Number(body.window!.completed))
    expect(sum('notCollected')).toBe(Number(body.window!.notCollected))
    expect(rows.find((row) => row.platformKey === 'qwen')!.backupTasks).toBeGreaterThan(0)
  })
})
