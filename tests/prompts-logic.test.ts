import { readFileSync } from 'node:fs'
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
  addedPlatforms,
  instantCollectionMessage,
  monitoringStartNotice,
  NO_VISIBLE_SCOPE_LABEL,
  scopeDraft,
  scopeHasNoVisiblePlatform,
  scopePatch,
  mentionDelta,
  mentionRate,
  mergePerformance,
  promptPlatforms,
  sortByRate,
  type Performance,
} from '@/views/Prompts/logic'
import type { DomesticIneligibleReason } from '@/api/prompts'
import { ApiError } from '@/utils/request'
import {
  domesticNotice,
  domesticPromptIssue,
  domesticReason,
  domesticReasonLabel,
  editedDomesticReason,
} from '@/views/Prompts/domesticEligibility'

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
  it('同一提问跨平台、跨版本的多行按分子分母合并，不被后到的行覆盖', () => {
    const chatgpt = {
      ...perf('a', 2, 4),
      platformKey: 'chatgpt',
      promptVersionId: 'v1',
      promptSnapshot: '旧问题',
      lastCapturedAt: '2026-10-20T08:00:00Z',
    }
    const doubao = {
      ...perf('a', 0, 8),
      // int64 字段可能以字符串返回
      visibility: { numerator: '0', denominator: '8', value: 0 },
      platformKey: 'doubao',
      promptVersionId: 'v2',
      promptSnapshot: '新问题',
      lastCapturedAt: '2026-10-21T09:00:00Z',
      ownCitationRate: { numerator: 1, denominator: 8, value: 0.125 },
    }
    expect(mergePerformance(undefined, chatgpt)).toBe(chatgpt)
    const merged = mergePerformance(mergePerformance(undefined, chatgpt), doubao)
    expect(merged.visibility).toEqual({ numerator: 2, denominator: 12, value: 2 / 12 })
    expect(mentionRate(merged)).toBeCloseTo(16.67, 2)
    expect(merged.ownCitationRate).toEqual({ numerator: 1, denominator: 8, value: 0.125 })
    expect(merged.anyCompetitorMentionRate).toEqual({ numerator: 0, denominator: 0, value: null })
    expect(merged.checkCount).toBe(12)
    expect(merged.brandMentions).toBe(2)
    expect(merged.lastCapturedAt).toBe('2026-10-21T09:00:00Z')
    expect(merged.promptSnapshot).toBe('新问题')
    expect(merged.platformKey).toBeNull()
    expect(merged.promptVersionId).toBeNull()
    const samePlatform = mergePerformance(chatgpt, {
      ...chatgpt,
      promptSnapshot: null,
      lastCapturedAt: null,
    })
    expect(samePlatform.platformKey).toBe('chatgpt')
    expect(samePlatform.promptSnapshot).toBe('旧问题')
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

describe('promptPlatforms（按提问的平台范围显示头像）', () => {
  const platforms = [{ platformKey: 'chatgpt' }, { platformKey: 'gemini' }]
  it('all 显示品牌启用的全部平台；字段缺省按 all', () => {
    expect(promptPlatforms({ targetScope: 'all', platformKeys: null }, platforms)).toEqual(
      platforms,
    )
    expect(promptPlatforms({ targetScope: undefined, platformKeys: undefined }, platforms)).toEqual(
      platforms,
    )
  })
  it('custom 只显示所选且仍启用的平台；交集为空返回空', () => {
    expect(
      promptPlatforms({ targetScope: 'custom', platformKeys: ['gemini', 'gone'] }, platforms),
    ).toEqual([{ platformKey: 'gemini' }])
    expect(promptPlatforms({ targetScope: 'custom', platformKeys: ['gone'] }, platforms)).toEqual(
      [],
    )
  })
})

describe('列表行内选择平台（PRD R1）', () => {
  const platforms = ['a', 'b', 'c'].map((platformKey) => ({ platformKey }))
  const all = { targetScope: 'all', platformKeys: null }
  const custom = (...keys: string[]) => ({ targetScope: 'custom', platformKeys: keys })

  it('打开时：all 勾选全部；custom 只勾选仍启用的已选平台', () => {
    expect(scopeDraft(all, platforms)).toEqual(['a', 'b', 'c'])
    expect(scopeDraft(custom('b', 'gone'), platforms)).toEqual(['b'])
  })
  it('没有变化不保存（包括 custom 只含已停用旧平台的差异）', () => {
    expect(scopePatch(all, ['a', 'b', 'c'], platforms)).toBeNull()
    expect(scopePatch(custom('b', 'gone'), ['b'], platforms)).toBeNull()
  })
  it('全部勾选保存为全部平台；部分勾选保存为排序后的自定义平台', () => {
    expect(scopePatch(custom('a'), ['c', 'b', 'a'], platforms)).toEqual({ resetTargetScope: true })
    expect(scopePatch(all, ['b', 'a'], platforms)).toEqual({ platformKeys: ['a', 'b'] })
    expect(scopePatch(custom('a'), ['b', 'gone'], platforms)).toEqual({ platformKeys: ['b'] })
  })
  it('草稿为空时绝不提交（空数组在 PATCH 里表示恢复全部平台）', () => {
    expect(scopePatch(custom('a'), [], platforms)).toBeNull()
    expect(scopePatch(custom('a'), ['gone'], platforms)).toBeNull()
  })
  it('新增平台只取原先未监测的，国内与国外都计入', () => {
    expect(addedPlatforms(custom('a'), ['a', 'b', 'c'], platforms)).toEqual([
      { platformKey: 'b' },
      { platformKey: 'c' },
    ])
    expect(addedPlatforms(all, ['a'], platforms)).toEqual([])
    expect(addedPlatforms(custom('a', 'b'), ['a'], platforms)).toEqual([])
  })
})

describe('自定义范围的已选平台全部在全系统停用（targetScope=custom、platformKeys=[]）', () => {
  const platforms = [{ platformKey: 'a' }, { platformKey: 'b' }]
  const hiddenOnly = { targetScope: 'custom', platformKeys: [] as string[] }

  it('显示为「自定义（当前无可用平台）」，绝不当作全部平台', () => {
    expect(scopeHasNoVisiblePlatform(hiddenOnly)).toBe(true)
    expect(emptyScopeText(hiddenOnly).label).toBe(NO_VISIBLE_SCOPE_LABEL)
    expect(NO_VISIBLE_SCOPE_LABEL).toBe('自定义（当前无可用平台）')
    expect(promptPlatforms(hiddenOnly, platforms)).toEqual([])
    expect(scopeDraft(hiddenOnly, platforms)).toEqual([])
  })
  it('其他情况不受影响：all 不算；品牌停用所选平台仍显示「平台已停用」', () => {
    expect(scopeHasNoVisiblePlatform({ targetScope: 'all', platformKeys: null })).toBe(false)
    expect(scopeHasNoVisiblePlatform({ targetScope: undefined, platformKeys: undefined })).toBe(
      false,
    )
    const gone = { targetScope: 'custom', platformKeys: ['gone'] }
    expect(scopeHasNoVisiblePlatform(gone)).toBe(false)
    expect(emptyScopeText(gone).label).toBe('平台已停用')
  })
  it('未改动时不保存；只有显式全选才恢复全部平台', () => {
    expect(scopePatch(hiddenOnly, [], platforms)).toBeNull()
    expect(scopePatch(hiddenOnly, ['b'], platforms)).toEqual({ platformKeys: ['b'] })
    expect(scopePatch(hiddenOnly, ['a', 'b'], platforms)).toEqual({ resetTargetScope: true })
  })
})

describe('不能采集国内平台的提问', () => {
  it.each([
    ['EMPTY', ' \u3000\n '],
    ['TOO_LONG', '跑'.repeat(201)],
    ['TOO_LONG', '👟'.repeat(101)],
    ['MULTILINE', '第一行\n第二行'],
    ['MULTILINE', '第一行\u2028第二行'],
    ['CONTROL_CHARACTER', '跑鞋\t推荐'],
    ['CONTAINS_URL', '看看 HTTPS://a.com 怎么样'],
    ['CONTAINS_URL', '看看www.a.com怎么样'],
  ])('本地规则：%s', (reason, content) => {
    expect(domesticPromptIssue(content)).toBe(reason)
  })
  it('可以采集：正好 200 字、首尾空白不计、不是网址的 www', () => {
    for (const content of [
      '跑'.repeat(200),
      ` \u0085${'跑'.repeat(200)}\n`,
      'awww.a 是什么',
      'www. 是什么意思',
    ])
      expect(domesticPromptIssue(content), content).toBeNull()
  })
  it('多条规则同时命中时取最靠前的一条，与后端同序', () => {
    const url = 'https://a.com'
    expect(domesticPromptIssue(`${'跑'.repeat(200)}\n\t${url}`)).toBe('TOO_LONG')
    expect(domesticPromptIssue(`跑\t鞋\n${url}`)).toBe('MULTILINE')
    expect(domesticPromptIssue(`跑\t鞋 ${url}`)).toBe('CONTROL_CHARACTER')
  })

  it('列表以服务端返回为准；人工排除与未知原因的文案', () => {
    expect(domesticReason(null)).toBeNull()
    expect(domesticReason({ eligible: true, reasonCode: null })).toBeNull()
    const excluded = domesticReason({ eligible: false, reasonCode: 'EXCLUDED_BY_OPERATOR' })
    expect(domesticReasonLabel(excluded)).toBe('已由平台运营设为不采集')
    expect(domesticReasonLabel(domesticReason({ eligible: false, reasonCode: null }))).toBe(
      '其他原因',
    )
  })
  it('编辑：内容未改时用服务端判定，改动后按本地规则；人工排除不随内容变化', () => {
    const prompt = (reasonCode: DomesticIneligibleReason | null, content = '怎么选跑鞋') => ({
      content,
      domesticEligibility: { eligible: !reasonCode, reasonCode },
    })
    expect(editedDomesticReason(prompt('CONTAINS_URL'), '怎么选跑鞋 ')).toBe('CONTAINS_URL')
    expect(editedDomesticReason(prompt('CONTAINS_URL'), '换个问法')).toBeNull()
    expect(editedDomesticReason(prompt(null), '跑'.repeat(201))).toBe('TOO_LONG')
    expect(editedDomesticReason(prompt('EXCLUDED_BY_OPERATOR'), '换个问法')).toBe(
      'EXCLUDED_BY_OPERATOR',
    )
    expect(editedDomesticReason(null, 'www.a.com')).toBe('CONTAINS_URL')
  })
  it('录入提示随所选平台变化', () => {
    const domestic = { group: 'domestic' as const }
    const international = { group: 'international' as const }
    expect(domesticNotice(null, [domestic])).toBe('')
    expect(domesticNotice('TOO_LONG', [domestic, international])).toBe(
      '国内平台不采集：超过 200 字',
    )
    expect(domesticNotice('TOO_LONG', [])).toBe('国内平台不采集：超过 200 字')
    expect(domesticNotice('TOO_LONG', [domestic])).toBe('所选平台都不会采集这条提问：超过 200 字')
    expect(domesticNotice('TOO_LONG', [international])).toBe('')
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
    expect(
      instantCollectionMessage(view({ status: 'started', checkCount: 6, estimatedCredits: 60 })),
    ).toEqual({
      kind: 'success',
      text: '已开始采集：6 次检测，约 60 积分',
    })
  })
  it('部分积分不足：警示并带未采集条数；当前一轮未结束时说明稍后自动开始', () => {
    expect(
      instantCollectionMessage(
        view({ status: 'started', checkCount: 50, estimatedCredits: 500, skippedForCredits: 20 }),
      ),
    ).toEqual({
      kind: 'warning',
      text: '已开始采集：50 次检测，约 500 积分；另有 20 条因积分不足未采集',
    })
    expect(instantCollectionMessage(view({ reasonCode: 'SCHEDULED_SLOT_PENDING' }))).toEqual({
      kind: 'info',
      text: '当前一轮采集结束后自动开始',
    })
  })
  it('当天已采集与各跳过原因', () => {
    expect(instantCollectionMessage(view({ status: 'already_collected' }))).toEqual({
      kind: 'info',
      // 本周期主备都没采到的也在其中，不能说成「已采集」。
      text: '这些提问与平台本周期已处理过，不重复采集；未采到的下一轮继续采集',
    })
    const credit = instantCollectionMessage(
      view({ reasonCode: 'CREDIT_INSUFFICIENT', estimatedCredits: 60, shortfall: 20 }),
    )
    expect(credit?.kind).toBe('warning')
    expect(credit?.text).toContain('还差 20')
    expect(instantCollectionMessage(view({ reasonCode: 'MONITORING_PAUSED' }))?.text).toContain(
      '已暂停',
    )
    expect(
      instantCollectionMessage(
        view({ reasonCode: 'TARGET_UNAVAILABLE', message: '豆包服务尚未配置' }),
      )?.text,
    ).toContain('豆包服务尚未配置')
    expect(
      instantCollectionMessage(view({ reasonCode: 'INSTANT_COLLECTION_FAILED', message: 'x' }))
        ?.text,
    ).toBe('未能立即采集：x')
    expect(instantCollectionMessage(view({ reasonCode: 'PLATFORM_UNAVAILABLE' }))?.text).toContain(
      '暂不可用',
    )
    // 没有说明文字时不显示原码。
    for (const reasonCode of ['TARGET_UNAVAILABLE', 'CLORO_KEY_POOL_EXHAUSTED', 'SOME_NEW_CODE'])
      expect(instantCollectionMessage(view({ reasonCode }))?.text).not.toContain(reasonCode)
  })
})

describe('保存监控配置后的立即采集只含国内平台', () => {
  const view = (patch: Record<string, unknown>) =>
    ({ status: 'skipped', checkCount: 0, estimatedCredits: 0, ...patch }) as never
  const text = (patch: Record<string, unknown>) =>
    instantCollectionMessage(view(patch), 'domestic')?.text

  it('每种结果都写明是国内平台', () => {
    expect(text({ status: 'started', checkCount: 6, estimatedCredits: 60 })).toBe(
      '国内平台已开始采集：6 次检测，约 60 积分',
    )
    expect(
      text({ status: 'started', checkCount: 5, estimatedCredits: 50, skippedForCredits: 2 }),
    ).toBe('国内平台已开始采集：5 次检测，约 50 积分；另有 2 条因积分不足未采集')
    expect(text({ status: 'already_collected' })).toBe(
      '国内平台本周期已处理过，不重复采集；未采到的下一轮继续采集',
    )
    expect(text({ reasonCode: 'SCHEDULED_SLOT_PENDING' })).toBe(
      '当前一轮采集结束后国内平台自动开始',
    )
    for (const reasonCode of [
      'CREDIT_INSUFFICIENT',
      'MONITORING_PAUSED',
      'MONITORING_TARGETS_REQUIRED',
      'MONITORING_SELECTION_EMPTY',
      'PLATFORM_UNAVAILABLE',
      'SOME_NEW_CODE',
    ]) {
      expect(text({ reasonCode })).toContain('国内平台')
      expect(text({ reasonCode })).not.toContain(reasonCode)
    }
  })
})

describe('首次开启监控的提示', () => {
  it('只在平台都暂不可用时提示，文案中性，不要求联系管理员', () => {
    const notice = monitoringStartNotice(
      new ApiError('请联系管理员检查采集配置。', 503, 'MONITORING_PROVIDER_UNAVAILABLE'),
    )
    expect(notice).toContain('暂不可用')
    expect(notice).not.toMatch(/渠道|管理员|采集配置|App|网页/)
    for (const failure of [
      new ApiError('x', 409, 'MONITORING_TARGETS_REQUIRED'),
      new ApiError('x', 503, 'PLATFORM_CONVERSION_PENDING'),
      new Error('网络错误'),
    ])
      expect(monitoringStartNotice(failure)).toBe('')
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

describe('编辑提问弹窗布局', () => {
  it('高度不超过视口，只有表单滚动，标题与保存按钮始终可见', () => {
    const source = readFileSync(
      new URL('../src/views/Prompts/components/PromptDialog.vue', import.meta.url),
      'utf8',
    )
    expect(source).toMatch(
      /<DialogContent\s+class="max-h-\[92dvh\][^"]*grid-rows-\[auto_minmax\(0,1fr\)_auto\]/,
    )
    expect(source).toMatch(/<form class="[^"]*overflow-y-auto/)
  })
})
