import { describe, expect, it } from 'vitest'
import {
  aggregateMention,
  brandedLabel,
  buildPerformanceParams,
  canDisable,
  canWritePrompts,
  emptyScopeText,
  initialMonitoringMethod,
  formatDeltaPoints,
  formatRate,
  addedTargetKeys,
  instantCollectionMessage,
  NO_VISIBLE_SCOPE_LABEL,
  scopeDraft,
  scopeHasNoVisiblePlatform,
  scopePatch,
  mentionDelta,
  mentionRate,
  mergePerformance,
  promptEngines,
  sortByRate,
  type Performance,
} from '@/views/Prompts/logic'

const perf = (promptId: string, numerator: number, denominator: number): Performance => ({
  promptId,
  promptSnapshot: null,
  checkCount: denominator,
  eligibleChecks: denominator,
  brandMentions: numerator,
  missingSnapshotChecks: 0,
  lastCapturedAt: null,
  visibility: { numerator, denominator, value: denominator ? numerator / denominator : null },
  anyCompetitorMentionRate: { numerator: 0, denominator: 0, value: null },
  ownCitationRate: { numerator: 0, denominator: 0, value: null },
})

describe('prompts logic', () => {
  it('问题类型：品牌词 / 非品牌词，其他状态兜底「未分类」', () => {
    expect(brandedLabel('branded')).toBe('品牌词')
    expect(brandedLabel('unbranded')).toBe('非品牌词')
    expect(brandedLabel('unknown')).toBe('未分类')
    expect(brandedLabel('')).toBe('未分类')
  })
  it('提及率按 0–100 百分数取值，分母为零视为不可用', () => {
    expect(mentionRate(perf('a', 3, 12))).toBeCloseTo(25)
    expect(mentionRate(perf('a', 0, 12))).toBe(0)
    expect(mentionRate(perf('a', 0, 0))).toBeNull()
    expect(mentionRate(undefined)).toBeNull()
    expect(formatRate(25)).toBe('25.0%')
    expect(formatRate(null)).toBe('—')
  })
  it('分组提及率合并分子分母，而不是平均各提问的比率', () => {
    const map = new Map([
      ['a', perf('a', 9, 10)],
      ['b', perf('b', 1, 90)],
    ])
    const result = aggregateMention([{ promptId: 'a' }, { promptId: 'b' }, { promptId: 'x' }], map)
    expect(result.numerator).toBe(10)
    expect(result.denominator).toBe(100)
    expect(result.rate).toBeCloseTo(10)
    expect(aggregateMention([{ promptId: 'x' }], map).rate).toBeNull()
  })
  it('同一提问跨来源、跨版本的多行按分子分母合并，不被后到的行覆盖', () => {
    const cloro = {
      ...perf('a', 2, 4),
      source: 'cloro|scraped|observed_surface',
      promptVersionId: 'v1',
      promptSnapshot: '旧问题',
      lastCapturedAt: '2026-10-20T08:00:00Z',
    }
    const domestic = {
      ...perf('a', 0, 8),
      // int64 字段可能以字符串返回
      visibility: { numerator: '0', denominator: '8', value: 0 },
      source: 'domestic_collector|scraped|observed_surface',
      promptVersionId: 'v2',
      promptSnapshot: '新问题',
      lastCapturedAt: '2026-10-21T09:00:00Z',
      ownCitationRate: { numerator: 1, denominator: 8, value: 0.125 },
    }
    expect(mergePerformance(undefined, cloro)).toBe(cloro)
    const merged = mergePerformance(mergePerformance(undefined, cloro), domestic)
    expect(merged.visibility).toEqual({ numerator: 2, denominator: 12, value: 2 / 12 })
    expect(mentionRate(merged)).toBeCloseTo(16.67, 2)
    expect(merged.ownCitationRate).toEqual({ numerator: 1, denominator: 8, value: 0.125 })
    expect(merged.anyCompetitorMentionRate).toEqual({ numerator: 0, denominator: 0, value: null })
    expect(merged.checkCount).toBe(12)
    expect(merged.brandMentions).toBe(2)
    expect(merged.lastCapturedAt).toBe('2026-10-21T09:00:00Z')
    expect(merged.promptSnapshot).toBe('新问题')
    expect(merged.source).toBeNull()
    expect(merged.promptVersionId).toBeNull()
    const sameSource = mergePerformance(cloro, { ...cloro, promptSnapshot: null, lastCapturedAt: null })
    expect(sameSource.source).toBe('cloro|scraped|observed_surface')
    expect(sameSource.promptSnapshot).toBe('旧问题')
  })
  it('环比用百分点表示；任一侧缺失则无环比', () => {
    expect(mentionDelta(30, 25)).toEqual({ value: 5, improved: true, flat: false })
    expect(formatDeltaPoints(mentionDelta(30, 25))).toBe('+5.0 pp')
    expect(formatDeltaPoints(mentionDelta(20, 25))).toBe('−5.0 pp')
    expect(mentionDelta(25, 25)?.flat).toBe(true)
    expect(mentionDelta(null, 25)).toBeNull()
  })
  it('排序把无值放最后，升降序只影响有值项', () => {
    const items = [
      { id: 'none', rate: null },
      { id: 'low', rate: 5 },
      { id: 'high', rate: 50 },
    ]
    expect(sortByRate(items, (i) => i.rate, 'desc').map((i) => i.id)).toEqual([
      'high',
      'low',
      'none',
    ])
    expect(sortByRate(items, (i) => i.rate, 'asc').map((i) => i.id)).toEqual([
      'low',
      'high',
      'none',
    ])
  })
  it('至少保留一个启用提问；摘要未就绪时不允许停用', () => {
    expect(canDisable({ enabled: true }, 1)).toBe(false)
    expect(canDisable({ enabled: true }, 2)).toBe(true)
    expect(canDisable({ enabled: true }, null)).toBe(false)
    expect(canDisable({ enabled: false }, null)).toBe(true)
  })
  it('分析参数只在有筛选时附带 engine 与 tag', () => {
    const window = { from: 'f', to: 't', days: 7, timeZone: 'Asia/Shanghai' }
    expect(buildPerformanceParams(window, [], '')).toEqual({
      from: 'f',
      to: 't',
      timeZone: 'Asia/Shanghai',
      aggregationMode: 'observed',
      limit: 100,
      sort: 'visibility',
    })
    expect(buildPerformanceParams(window, ['chatgpt'], '品牌词')).toMatchObject({
      engine: ['chatgpt'],
      tag: ['品牌词'],
    })
  })
})

describe('promptEngines（R5.4 按提问平台显示头像）', () => {
  const targets = [
    { targetKey: 'k1', engine: 'chatgpt', label: 'ChatGPT' },
    { targetKey: 'k2', engine: 'chatgpt', label: 'ChatGPT' },
    { targetKey: 'k3', engine: 'gemini', label: 'Gemini' },
  ]
  it('all 显示全部可监控平台并按引擎去重', () => {
    expect(promptEngines({ targetScope: 'all', targetKeys: null }, targets).map((e) => e.engine)).toEqual(['chatgpt', 'gemini'])
  })
  it('custom 只显示所选且仍启用的平台；交集为空返回空', () => {
    expect(promptEngines({ targetScope: 'custom', targetKeys: ['k3'] }, targets).map((e) => e.engine)).toEqual(['gemini'])
    expect(promptEngines({ targetScope: 'custom', targetKeys: ['gone'] }, targets)).toEqual([])
  })
  it('未迁移时字段缺省按 all', () => {
    expect(promptEngines({ targetScope: undefined, targetKeys: undefined }, targets)).toHaveLength(2)
  })
})

describe('列表行内选择模型（PRD R1）', () => {
  const targets = [
    { targetKey: 'a', availability: 'available' },
    { targetKey: 'b', availability: 'available' },
    { targetKey: 'c', availability: 'unavailable' },
  ]
  const all = { targetScope: 'all', targetKeys: null }
  const custom = (...keys: string[]) => ({ targetScope: 'custom', targetKeys: keys })

  it('打开时：all 勾选全部；custom 只勾选仍启用的已选平台', () => {
    expect(scopeDraft(all, targets)).toEqual(['a', 'b', 'c'])
    expect(scopeDraft(custom('b', 'gone'), targets)).toEqual(['b'])
  })
  it('没有变化不保存（包括 custom 只含已停用旧键的差异）', () => {
    expect(scopePatch(all, ['a', 'b', 'c'], targets)).toBeNull()
    expect(scopePatch(custom('b', 'gone'), ['b'], targets)).toBeNull()
  })
  it('全部勾选保存为全部平台；部分勾选保存为排序后的自定义键', () => {
    expect(scopePatch(custom('a'), ['c', 'b', 'a'], targets)).toEqual({ resetTargetScope: true })
    expect(scopePatch(all, ['b', 'a'], targets)).toEqual({ targetKeys: ['a', 'b'] })
    expect(scopePatch(custom('a'), ['b', 'gone'], targets)).toEqual({ targetKeys: ['b'] })
  })
  it('草稿为空时绝不提交（空数组在 PATCH 里表示恢复全部平台）', () => {
    expect(scopePatch(custom('a'), [], targets)).toBeNull()
    expect(scopePatch(custom('a'), ['gone'], targets)).toBeNull()
  })
  it('新增平台只计可用且原先未监测的单元格', () => {
    expect(addedTargetKeys(custom('a'), ['a', 'b', 'c'], targets)).toEqual(['b'])
    expect(addedTargetKeys(all, ['a'], targets)).toEqual([])
    expect(addedTargetKeys(custom('a', 'b'), ['a'], targets)).toEqual([])
  })
})

describe('自定义范围的已选平台全部在全系统停用（targetScope=custom、targetKeys=[]）', () => {
  const targets = [
    { targetKey: 'a', engine: 'chatgpt', label: 'ChatGPT', availability: 'available' },
    { targetKey: 'b', engine: 'gemini', label: 'Gemini', availability: 'available' },
  ]
  const hiddenOnly = { targetScope: 'custom', targetKeys: [] as string[] }

  it('显示为「自定义（当前无可用平台）」，绝不当作全部平台', () => {
    expect(scopeHasNoVisiblePlatform(hiddenOnly)).toBe(true)
    expect(emptyScopeText(hiddenOnly).label).toBe(NO_VISIBLE_SCOPE_LABEL)
    expect(NO_VISIBLE_SCOPE_LABEL).toBe('自定义（当前无可用平台）')
    expect(emptyScopeText(hiddenOnly).label).not.toContain('全部')
    expect(promptEngines(hiddenOnly, targets)).toEqual([])
    expect(scopeDraft(hiddenOnly, targets)).toEqual([])
  })
  it('其他情况不受影响：all 不算；品牌停用所选平台仍显示「平台已停用」', () => {
    expect(scopeHasNoVisiblePlatform({ targetScope: 'all', targetKeys: null })).toBe(false)
    expect(scopeHasNoVisiblePlatform({ targetScope: undefined, targetKeys: undefined })).toBe(false)
    expect(scopeHasNoVisiblePlatform({ targetScope: 'custom', targetKeys: ['gone'] })).toBe(false)
    expect(emptyScopeText({ targetScope: 'custom', targetKeys: ['gone'] }).label).toBe('平台已停用')
  })
  it('未改动时不保存；只有显式全选才恢复全部平台', () => {
    expect(scopePatch(hiddenOnly, [], targets)).toBeNull()
    expect(scopePatch(hiddenOnly, ['b'], targets)).toEqual({ targetKeys: ['b'] })
    expect(scopePatch(hiddenOnly, ['a', 'b'], targets)).toEqual({ resetTargetScope: true })
  })
})

describe('立即采集结果提示（PRD R5.3）', () => {
  const view = (patch: Record<string, unknown>) =>
    ({ status: 'skipped', runId: null, checkCount: 0, estimatedCredits: 0, ...patch }) as never
  it('未触发时不提示', () => {
    expect(instantCollectionMessage(null)).toBeNull()
    expect(instantCollectionMessage(undefined)).toBeNull()
  })
  it('已开始：带检测数与积分', () => {
    expect(instantCollectionMessage(view({ status: 'started', checkCount: 6, estimatedCredits: 60 }))).toEqual({
      kind: 'success',
      text: '已开始采集：6 次检测，约 60 积分',
    })
  })
  it('当天已采集与各跳过原因', () => {
    expect(instantCollectionMessage(view({ status: 'already_collected' }))?.kind).toBe('info')
    const credit = instantCollectionMessage(
      view({ reasonCode: 'CREDIT_INSUFFICIENT', estimatedCredits: 60, shortfall: 20 }),
    )
    expect(credit?.kind).toBe('warning')
    expect(credit?.text).toContain('还差 20')
    expect(instantCollectionMessage(view({ reasonCode: 'MONITORING_PAUSED' }))?.text).toContain('已暂停')
    expect(
      instantCollectionMessage(view({ reasonCode: 'TARGET_UNAVAILABLE', message: '豆包服务尚未配置' }))?.text,
    ).toContain('豆包服务尚未配置')
    expect(instantCollectionMessage(view({ reasonCode: 'INSTANT_COLLECTION_FAILED', message: 'x' }))?.text).toBe(
      '未能立即采集：x',
    )
  })
})

describe('提问页的可写判断与监控状态首次读取（design.md 7.2.1、7.3）', () => {
  it('owner / admin / member 可写，首次读取为 POST（幂等启动，行为不变）', () => {
    for (const role of ['owner', 'admin', 'member']) {
      expect(canWritePrompts(role), role).toBe(true)
      expect(initialMonitoringMethod(canWritePrompts(role)), role).toBe('POST')
    }
  })
  it('viewer（含系统管理员只读视角合成的 viewer）和空角色不可写，首次读取为 GET', () => {
    for (const role of ['viewer', '', null, undefined, 'unknown']) {
      expect(canWritePrompts(role), String(role)).toBe(false)
      expect(initialMonitoringMethod(canWritePrompts(role)), String(role)).toBe('GET')
    }
  })
})
