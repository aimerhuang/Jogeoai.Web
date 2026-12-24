import { effectScope, nextTick, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import type { SitePlatform } from '@/api/collection'
import {
  TEAM_MONITORING_TEXT,
  brandSubjectTag,
  canEditBrandTargets,
  defaultBrandId,
  querySiteId,
  resolveSubject,
  type TeamMonitoringBrand,
} from '@/views/Team/Monitoring/logic'
import { useFrequencyMode } from '@/views/Team/Monitoring/useFrequencyMode'
import {
  buildMonitoringMatrix,
  type MonitoringFrequency,
  type MonitoringMatrix,
} from '@/views/Team/monitoringMatrix'

const brand = (
  siteId: string,
  displayName: string,
  followsTeamDefault: boolean,
  platforms: TeamMonitoringBrand['platforms'] = [],
): TeamMonitoringBrand => ({
  siteId,
  displayName,
  followsTeamDefault,
  monitoringStarted: true,
  targetConfigVersion: 3,
  platforms,
})

describe('配置对象（品牌）', () => {
  const brands = [
    brand('a', '优联科技', true),
    brand('b', 'New Faith', false, [
      {
        platformKey: 'chatgpt',
        displayName: 'chatgpt',
        group: 'global',
        available: true,
        enabled: true,
        frequency: 'daily',
      },
    ]),
    brand('c', '云巡科技', true),
  ]

  it('defaultBrandId：当前品牌在列表中取它，否则取第一个，没有品牌为 null', () => {
    expect(defaultBrandId(brands, 'c')).toBe('c')
    expect(defaultBrandId(brands, 'zzz')).toBe('a')
    expect(defaultBrandId(brands, null)).toBe('a')
    expect(defaultBrandId([], 'a')).toBeNull()
  })

  it('resolveSubject：没有 siteId 为 none；按 siteId（不按名称）查找，未加载为 pending、找不到为 missing', () => {
    const [a, b] = brands
    expect(resolveSubject(undefined, brands)).toEqual({ kind: 'none' })
    expect(resolveSubject('', brands)).toEqual({ kind: 'none' })
    expect(resolveSubject('a', brands)).toEqual({ kind: 'brand', siteId: 'a', brand: a })
    expect(resolveSubject(['b', 'a'], brands)).toEqual({ kind: 'brand', siteId: 'b', brand: b })
    expect(resolveSubject('优联科技', brands)).toEqual({ kind: 'missing', siteId: '优联科技' })
    expect(resolveSubject('a', undefined)).toEqual({ kind: 'pending', siteId: 'a' })
    expect(querySiteId(null)).toBe('')
    expect(querySiteId(' a ')).toBe('a')
  })

  it('配置对象选择器的品牌标签：只标未开启监控', () => {
    expect(brandSubjectTag(brands[0]!)).toBe('')
    expect(brandSubjectTag(brands[1]!)).toBe('')
    expect(brandSubjectTag({ ...brands[2]!, monitoringStarted: false })).toBe('未开启监控')
  })

  it('页面文案：冲突、放弃修改、至少选择 1 项', () => {
    expect(TEAM_MONITORING_TEXT.conflict).toBe('配置已被他人修改，已加载最新配置')
    expect(TEAM_MONITORING_TEXT.discardTitle).toBe('放弃未保存的修改？')
    expect(TEAM_MONITORING_TEXT.minSelection).toBe('至少选择 1 个模型')
    expect(TEAM_MONITORING_TEXT.subjectMissing).toBe('未找到该品牌的监控配置')
    expect(TEAM_MONITORING_TEXT.frequencyMixed).toBe('当前各模型频率不一致，保存后统一为所选频率')
  })

  it('角色：viewer 不能修改品牌监控配置，其余可以', () => {
    expect(canEditBrandTargets('viewer')).toBe(false)
    expect(['owner', 'admin', 'member'].map(canEditBrandTargets)).toEqual([true, true, true])
  })
})

describe('监测设置的统一频率：切换配置对象', () => {
  const matrix = (entries: Record<string, MonitoringFrequency>): MonitoringMatrix => {
    const platforms: SitePlatform[] = Object.entries(entries).map(([platformKey, frequency]) => ({
      platformKey,
      displayName: platformKey,
      group: 'domestic',
      available: true,
      unavailableMessage: null,
      creditsPerAnswer: 10,
      enabled: true,
      frequency,
      frequencyAnchor: null,
      checksPerPrompt: 1,
    }))
    return buildMonitoringMatrix(platforms, { platforms })
  }

  it('resetKey 变化时按新的已保存配置重置设置区频率', async () => {
    const baseline = ref(matrix({ doubao: 'daily', deepseek: 'weekly' }))
    const draft = ref(baseline.value)
    const key = ref('brand:a:1')
    const scope = effectScope()
    const mode = scope.run(() =>
      useFrequencyMode({ baseline: () => baseline.value, draft, resetKey: () => key.value }),
    )!
    // 1 : 1 并列取更高频的一档。
    expect(mode.globalFrequency.value).toBe('daily')
    expect(mode.mixed.value).toBe(true)
    mode.setGlobalFrequency('weekly')
    baseline.value = matrix({ doubao: 'every_three_days' })
    draft.value = baseline.value
    key.value = 'brand:b:1'
    await nextTick()
    expect(mode.globalFrequency.value).toBe('every_three_days')
    expect(mode.mixed.value).toBe(false)
    scope.stop()
  })
})
