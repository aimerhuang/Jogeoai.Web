import { readFileSync } from 'node:fs'
import { createSSRApp, h, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import type { SitePlatform } from '@/api/collection'
import { TooltipProvider } from '@/components/ui/tooltip'
import EngineAvatars from '@/views/Prompts/components/EngineAvatars.vue'
import EstimateBar from '@/views/Prompts/create/EstimateBar.vue'
import SelectedList from '@/views/Prompts/create/SelectedList.vue'
import TargetScopePicker from '@/views/Prompts/create/TargetScopePicker.vue'
import {
  brandedCounts,
  brandTerms,
  buildImportRows,
  capExclusions,
  contentKey,
  existingKeySet,
  importGroupSummary,
  detectBranded,
  groupKey,
  groupPickerOptions,
  groupScopeTargets,
  groupSelected,
  pendingGroupNames,
  instantCollectionEstimate,
  keywordError,
  normalizeKeyword,
  mergeSelected,
  parseImportText,
  quotaState,
  recommendationDirection,
  scopeCost,
  creationScope,
  scopeTargetsFrom,
  selectScopeTarget,
  selectedIssues,
  type SelectedPrompt,
} from '@/views/Prompts/create/logic'

const item = (content: string, extra: Partial<SelectedPrompt> = {}): SelectedPrompt => ({
  key: content,
  content,
  groupName: content,
  branded: 'unbranded',
  brandedManual: false,
  source: 'batch_import',
  ...extra,
})

describe('规范化与去重键（对齐后端）', () => {
  it('NFKC、空白折叠、小写、locale 小写', () => {
    expect(contentKey('  ＡＩ   写作\t工具 ', 'zh-CN')).toBe('ai 写作 工具|zh-cn')
    expect(groupKey(' AI  写作工具 ')).toBe(groupKey('ai 写作工具'))
  })
})

describe('批量导入解析', () => {
  it('每行一句：空行忽略，分组等于提问句', () => {
    const result = parseImportText('2026 年跑鞋怎么选\n\n  耐克和阿迪达斯哪个更值得买  \n', 'line')
    expect(result.errors).toEqual([])
    expect(result.rows).toEqual([
      { line: 1, content: '2026 年跑鞋怎么选', groupName: '2026 年跑鞋怎么选' },
      { line: 3, content: '耐克和阿迪达斯哪个更值得买', groupName: '耐克和阿迪达斯哪个更值得买' },
    ])
  })
  it('每行一句：超过 100 字的提问截断作为分组名', () => {
    const long = '跑'.repeat(150)
    expect(parseImportText(long, 'line').rows[0]!.groupName).toHaveLength(100)
  })
  it('两行一组：第一行分组、第二行提问，缺提问时标出分组行号', () => {
    const result = parseImportText(
      '跑鞋\n有哪些适合跑马拉松的跑鞋\n\n品牌对比\n耐克和阿迪达斯哪个好\n孤立分组',
      'pair',
    )
    expect(result.rows).toEqual([
      { line: 2, content: '有哪些适合跑马拉松的跑鞋', groupName: '跑鞋' },
      { line: 5, content: '耐克和阿迪达斯哪个好', groupName: '品牌对比' },
    ])
    expect(result.errors).toEqual([{ line: 6, code: 'MISSING_PROMPT' }])
  })
  it('超长提问报错，超过 200 条截断并报错', () => {
    expect(parseImportText('x'.repeat(10001), 'line').errors).toEqual([
      { line: 1, code: 'PROMPT_TOO_LONG' },
    ])
    const many = Array.from({ length: 201 }, (_, i) => `问题 ${i}`).join('\n')
    const result = parseImportText(many, 'line')
    expect(result.rows).toHaveLength(200)
    expect(result.errors).toEqual([{ line: 201, code: 'TOO_MANY_ROWS' }])
  })
})

describe('品牌词预判（对齐后端 ClassifyBrand）', () => {
  const terms = brandTerms({ name: 'Nike', aliases: ['耐克'] })
  it('中文包含匹配、英文按词边界', () => {
    expect(detectBranded('耐克跑鞋质量怎么样', terms)).toBe('branded')
    expect(detectBranded('nike 和 adidas 哪个好', terms)).toBe('branded')
    expect(detectBranded('nikeplus 是什么', terms)).toBe('unbranded')
    expect(detectBranded('好用的跑鞋推荐', terms)).toBe('unbranded')
  })
})

describe('AI 推荐方向与核心词校验', () => {
  it('场景 → 标签 → 兜底', () => {
    expect(recommendationDirection({ scenario: ' 选购对比 ', tags: ['价格'] })).toBe('选购对比')
    expect(recommendationDirection({ scenario: null, tags: ['', '价格'] })).toBe('价格')
    expect(recommendationDirection({ tags: [] })).toBe('AI 推荐')
  })
  it('核心词 1–20 字', () => {
    expect(keywordError('  ')).toBe('请输入核心词')
    expect(keywordError('a'.repeat(21))).toBe('核心词最多 20 字')
    expect(keywordError('AI 写作工具')).toBe('')
  })
})

describe('已选清单', () => {
  const existing = new Set([contentKey('已有提问', 'zh-CN')])
  it('合并时跳过与已选、已有重复的候选', () => {
    const merged = mergeSelected(
      [item('a')],
      [item('A '), item('已有提问'), item('b')],
      'zh-CN',
      existing,
    )
    expect(merged.items.map((i) => i.content)).toEqual(['a', 'b'])
    expect(merged.skipped).toBe(2)
  })
  it('逐条校验：空、清单内重复、已有重复、空分组', () => {
    const issues = selectedIssues(
      [item('x'), item('X'), item(''), item('已有提问'), item('y', { groupName: ' ' })],
      'zh-CN',
      existing,
    )
    expect([...issues.entries()]).toEqual([
      ['X', 'DUPLICATE_IN_LIST'],
      ['', 'EMPTY'],
      ['已有提问', 'DUPLICATE_EXISTING'],
      ['y', 'EMPTY_GROUP'],
    ])
  })
  it('按分组聚合，同名归入已有分组并统计新建数', () => {
    const groups = [{ groupId: 'g1', name: 'AI 写作工具' }]
    const result = groupSelected(
      [
        item('p1', { groupName: 'ai  写作工具' }),
        item('p2', { groupName: '新方向' }),
        item('p3', { groupName: '新方向' }),
      ],
      groups,
    )
    expect(result.groups.map((g) => [g.name, g.groupId, g.items.length])).toEqual([
      ['AI 写作工具', 'g1', 1],
      ['新方向', null, 2],
    ])
    expect(result.newGroupCount).toBe(1)
  })
  it('提交行：已有分组发 groupId、新分组发 groupName，只有手动改过才发 brandedStatus', () => {
    const rows = buildImportRows(
      [
        item('p1', { groupName: 'AI 写作工具', branded: 'branded' }),
        item('p2', {
          groupName: '新方向',
          branded: 'branded',
          brandedManual: true,
          source: 'keyword_expand',
        }),
      ],
      { locale: 'zh-CN', tagIds: ['t1'], groups: [{ groupId: 'g1', name: 'ai 写作工具' }] },
    )
    expect(rows).toEqual([
      { content: 'p1', locale: 'zh-CN', source: 'batch_import', tagIds: ['t1'], groupId: 'g1' },
      {
        content: 'p2',
        locale: 'zh-CN',
        source: 'keyword_expand',
        tagIds: ['t1'],
        groupName: '新方向',
        brandedStatus: 'branded',
      },
    ])
  })
  it('类型分布', () => {
    expect(brandedCounts([item('a', { branded: 'branded' }), item('b')])).toEqual({
      branded: 1,
      unbranded: 1,
    })
  })
})

describe('分组选择', () => {
  const groups = [
    { groupId: 'g1', name: '餐饮客户' },
    { groupId: 'g2', name: '新建空分组' },
  ]

  it('列出全部已有分组（含空分组），不受已选问题当前分组文字过滤', () => {
    const { options, create } = groupPickerOptions(groups, ['餐饮厨房主管'], '')
    expect(options).toEqual([
      { name: '餐饮客户', existing: true },
      { name: '新建空分组', existing: true },
      { name: '餐饮厨房主管', existing: false },
    ])
    expect(create).toBeNull()
  })

  it('按规范化名去重；搜索按包含过滤，同名时不再提供新建', () => {
    expect(groupPickerOptions(groups, [' 餐饮客户 ', '餐饮客户'], '').options).toHaveLength(2)
    const search = groupPickerOptions(groups, [], '餐饮')
    expect(search.options.map((o) => o.name)).toEqual(['餐饮客户'])
    expect(search.create).toBe('餐饮')
    expect(groupPickerOptions(groups, [], ' 新建空分组 ').create).toBeNull()
  })

  it('本批将新建的分组只取非默认分组', () => {
    expect(pendingGroupNames([item('问题一'), item('问题二', { groupName: '自定义组' })])).toEqual([
      '自定义组',
    ])
  })

  it('已选清单不再用原生 datalist（它按当前文字过滤，预填分组时新分组看不到）', () => {
    const source = readFileSync(
      new URL('../src/views/Prompts/create/SelectedList.vue', import.meta.url),
      'utf8',
    )
    expect(source).not.toContain('<datalist')
    expect(source).toContain('<GroupPicker')
  })
})

describe('额度', () => {
  it('不限与超出', () => {
    expect(quotaState(11, null, 50)).toEqual({ label: '额度 11/不限', over: 0 })
    expect(quotaState(11, 30, 25)).toEqual({ label: '额度 11/30', over: 6 })
  })
})

describe('评审门 C 修复', () => {
  it('已有提问按各自 locale 计算去重键：不同语言的同文提问不算重复（对齐后端 FindDuplicate）', () => {
    const keys = existingKeySet([{ content: '跑鞋推荐', locale: 'en-US' }])
    expect(keys.has(contentKey('跑鞋推荐', 'zh-CN'))).toBe(false)
    expect(keys.has(contentKey(' 跑鞋推荐 ', 'EN-us'))).toBe(true)
    const issues = selectedIssues([item('跑鞋推荐')], 'zh-CN', keys)
    expect(issues.size).toBe(0)
  })
  it('排除问题：去空白与重复、跳过超长，保留最新的且满足条数与总字数上限', () => {
    expect(capExclusions(['  ', 'a', 'B', 'A ', 'x'.repeat(1001)])).toEqual(['B', 'A'])
    const many = Array.from({ length: 400 }, (_, i) => `q${i}`)
    const capped = capExclusions(many)
    expect(capped).toHaveLength(300)
    expect(capped.at(-1)).toBe('q399')
    expect(capped[0]).toBe('q100')
    const long = Array.from({ length: 100 }, (_, i) => `${i}`.padStart(1000, 'z'))
    const byChars = capExclusions(long)
    expect(byChars.reduce((sum, value) => sum + value.length, 0)).toBeLessThanOrEqual(60000)
    expect(byChars.at(-1)).toBe(long.at(-1))
  })
  it('核心词按后端口径（NFKC + 空白折叠）计数', () => {
    expect(normalizeKeyword('  ＡＩ   写作\t工具 ')).toBe('AI 写作 工具')
    expect(keywordError(`${'词'.repeat(10)}    ${'词'.repeat(9)}`)).toBe('')
    expect(keywordError('㈱'.repeat(7))).toBe('核心词最多 20 字')
  })
  it('两行一组：分组名超过 100 字时标出分组行号，不截断', () => {
    const result = parseImportText(`${'组'.repeat(101)}\n提问一\n短分组\n提问二`, 'pair')
    expect(result.errors).toEqual([{ line: 1, code: 'GROUP_TOO_LONG' }])
    expect(result.rows).toEqual([{ line: 4, content: '提问二', groupName: '短分组' }])
  })
  it('导入预览分组：按规范化名称去重，列出新建与归入已有', () => {
    const summary = importGroupSummary(
      [
        { groupName: '跑鞋' },
        { groupName: ' 跑鞋 ' },
        { groupName: 'AI 写作' },
        { groupName: 'ai  写作' },
        { groupName: '选购对比' },
      ],
      [{ groupId: 'g1', name: '选购对比' }],
    )
    expect(summary).toEqual({ created: ['跑鞋', 'AI 写作'], existing: ['选购对比'] })
  })
})

describe('默认语言取已有提问中最常用的语言', () => {
  it('品牌默认语言与实际提问语言不同时以提问为准', async () => {
    const { dominantLocale } = await import('@/views/Prompts/create/logic')
    expect(
      dominantLocale([{ locale: 'zh-CN' }, { locale: 'zh-CN' }, { locale: 'en-US' }], 'en-US'),
    ).toBe('zh-CN')
    expect(dominantLocale([], 'en-US')).toBe('en-US')
  })
})

describe('平台范围选择项（每个平台一项）', () => {
  const platform = (platformKey: string, extra: Partial<SitePlatform> = {}): SitePlatform => ({
    platformKey,
    displayName: platformKey,
    group: 'domestic',
    available: true,
    unavailableMessage: null,
    creditsPerAnswer: 10,
    enabled: true,
    frequency: 'daily',
    frequencyAnchor: null,
    checksPerPrompt: 1,
    ...extra,
  })
  const render = async (component: Component, props: Record<string, unknown>) => {
    const app = createSSRApp({
      render: () => h(TooltipProvider, null, { default: () => h(component, props) }),
    })
    app.component('RouterLink', { render: () => h('a') })
    const html = await renderToString(app)
    return html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
  }
  const listed = [
    platform('google-ai-overview', { group: 'international', checksPerPrompt: '2' }),
    platform('doubao'),
    platform('qwen', { enabled: false }),
    platform('ernie', { available: false, unavailableMessage: '该平台暂不可用' }),
  ]
  const targets = scopeTargetsFrom(listed, listed)

  it('全系统停用或套餐不含的平台（已启用但不在目录中）不列出', () => {
    const hidden = platform('chatgpt', { group: 'international', available: false })
    expect(scopeTargetsFrom([...listed, hidden], listed)).toEqual(targets)
  })

  it('新增提问选中列出的全部平台时省略范围，部分选择照常提交', () => {
    expect(creationScope(['ernie', 'doubao', 'google-ai-overview'], targets)).toBeUndefined()
    expect(creationScope(['doubao'], targets)).toEqual(['doubao'])
    // 没有可选平台时不能当成「全部」。
    expect(creationScope([], [])).toEqual([])
  })

  it('只列已启用的平台，每个平台一项；暂不可用的照常列出，按国内 / 国外分组', () => {
    expect(targets).toEqual([
      {
        platformKey: 'google-ai-overview',
        displayName: 'Google AI Overview',
        group: 'international',
        available: true,
        creditsPerAnswer: 10,
        checksPerPrompt: 2,
      },
      {
        platformKey: 'doubao',
        displayName: '豆包',
        group: 'domestic',
        available: true,
        creditsPerAnswer: 10,
        checksPerPrompt: 1,
      },
      {
        platformKey: 'ernie',
        displayName: '文心一言',
        group: 'domestic',
        available: false,
        creditsPerAnswer: 10,
        checksPerPrompt: 1,
      },
    ])
    expect(
      groupScopeTargets(targets).map((section) => [
        section.label,
        section.targets.map((target) => target.platformKey),
      ]),
    ).toEqual([
      ['国内大模型', ['doubao', 'ernie']],
      ['国外大模型', ['google-ai-overview']],
    ])
    expect(selectScopeTarget(['doubao'], 'doubao')).toEqual(['doubao'])
    expect(selectScopeTarget(['doubao'], 'ernie')).toEqual(['doubao', 'ernie'])
  })

  it('预估计入全部可用平台；不采国内的提问只计国外平台', () => {
    expect(scopeCost(targets)).toEqual({ checks: 3, credits: 30 })
    expect(scopeCost(targets, true)).toEqual({ checks: 2, credits: 20 })
    expect(scopeCost(targets.filter((target) => !target.available))).toEqual({
      checks: 0,
      credits: 0,
    })
  })

  it('选择器：平台名各出现一次，没有渠道与模式标签；暂不可用的可以选择并说明', async () => {
    const text = await render(TargetScopePicker, { targets, modelValue: ['doubao', 'ernie'] })
    expect(text).toMatch(
      /已选 2\/3.*国内大模型 豆包 文心一言 该平台暂不可用 国外大模型 Google AI Overview/,
    )
    expect(text.match(/豆包/g)).toHaveLength(1)
    expect(text).not.toMatch(/ App|网页|快速|深度/)
  })

  it('平台头像：每个平台一个图标，暂不可用的在说明里注明', async () => {
    const html = await renderToString(
      createSSRApp({
        render: () =>
          h(TooltipProvider, null, { default: () => h(EngineAvatars, { platforms: targets }) }),
      }),
    )
    expect(html).toContain('监测平台：Google AI Overview、豆包、文心一言（暂不可用）')
  })

  it('已选清单逐条说明国内平台不采集的原因；只选了国内平台时说明完全不采集', async () => {
    const list = (selected: typeof targets) =>
      render(SelectedList, {
        modelValue: [item('怎么选跑鞋'), item('跑'.repeat(201)), item('看看 www.a.com')],
        locale: 'zh-CN',
        groups: [],
        existingKeys: new Set<string>(),
        targets: selected,
      })
    const mixed = await list(targets)
    expect(mixed.match(/国内平台不采集：/g)).toHaveLength(2)
    expect(mixed).toContain('国内平台不采集：超过 200 字')
    expect(mixed).toContain('国内平台不采集：含网址')
    expect(await list(targets.filter((target) => target.group === 'domestic'))).toContain(
      '所选平台都不会采集这条提问：超过 200 字',
    )
    expect(await list(targets.filter((target) => target.group !== 'domestic'))).not.toContain(
      '不采集',
    )
  })

  it('底部预估：平台数为已选平台总数，说明未计入的条数与平台', async () => {
    const estimate = {
      unitPrice: 10,
      sampleCount: 1,
      addedChecksPerRound: 13,
      addedCreditsPerRound: 130,
      availableCredits: 1000,
      shortfall: 0,
      blockers: [],
    }
    const props = {
      estimate,
      loading: false,
      error: '',
      selectedCount: 5,
      targetCount: 3,
      localBlockers: [],
    }
    const text = await render(EstimateBar, { ...props, ineligibleCount: 2 })
    expect(text).toMatch(/5 条 × 3 平台，每日约 130\.0 积分/)
    expect(text).toContain('2 条不采集国内平台，未计入预计消耗')
    expect(text).toContain('创建后立即采集一轮')
    expect(text).not.toContain('另计')
    expect(await render(EstimateBar, props)).not.toContain('未计入')
    expect(await render(EstimateBar, { ...props, unavailableNames: ['文心一言'] })).toContain(
      '文心一言暂不可用，未计入预计消耗',
    )
    const short = { ...props, estimate: { ...estimate, availableCredits: 50 } }
    expect(await render(EstimateBar, { ...short, hasDomesticChecks: true })).toContain(
      '余额不足，首轮可能只采集一部分',
    )
    expect(await render(EstimateBar, short)).toContain('余额不足，首轮顺延到下次计划采集')
  })
})

describe('创建后立即采集一轮的预估（PRD R5.1）', () => {
  const estimate = (added: number, available: number) =>
    ({
      unitPrice: 10,
      sampleCount: 1,
      currentPromptCount: 3,
      currentChecksPerRound: 30,
      currentCreditsPerRound: 300,
      addedChecksPerRound: added / 10,
      addedCreditsPerRound: added,
      totalChecksPerRound: 30 + added / 10,
      totalCreditsPerRound: 300 + added,
      availableCredits: available,
      shortfall: 0,
      blockers: [],
    }) as never
  it('立即采集 = 本次新增的每轮检测与积分；缺口只看这一轮', () => {
    expect(instantCollectionEstimate(estimate(60, 490))).toEqual({
      checks: 6,
      credits: 60,
      shortfall: 0,
      partial: false,
    })
    expect(instantCollectionEstimate(estimate(60, 40))).toEqual({
      checks: 6,
      credits: 60,
      shortfall: 20,
      partial: false,
    })
  })
  it('积分不足时，国内平台可按剩余积分先采一部分；一条都不够时不采', () => {
    expect(instantCollectionEstimate(estimate(700, 500), true)?.partial).toBe(true)
    expect(instantCollectionEstimate(estimate(700, 9), true)?.partial).toBe(false)
    expect(instantCollectionEstimate(estimate(700, 700), true)?.partial).toBe(false)
  })
  it('没有预估时返回 null', () => {
    expect(instantCollectionEstimate(null)).toBeNull()
  })
})
