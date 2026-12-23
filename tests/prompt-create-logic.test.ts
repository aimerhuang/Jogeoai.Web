import { readFileSync } from 'node:fs'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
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
  groupSelected,
  pendingGroupNames,
  instantCollectionEstimate,
  keywordError,
  normalizeKeyword,
  mergeSelected,
  parseImportText,
  quotaState,
  recommendationDirection,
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

describe('平台范围选择项（模型 × 回答模式，复用品牌监控矩阵）', () => {
  type Target = import('@/types').Schema<'CollectionTargetView'>
  const item = (
    provider: string,
    engine: string,
    answerMode: 'fast' | 'deep',
    extra: Partial<Target> = {},
  ): Target => ({
    targetId: `${engine}-${answerMode}`,
    provider,
    engine,
    displayName: engine,
    captureMode: provider === 'cloro' ? 'scraped' : 'api',
    evidenceClass: 'api_response',
    country: 'CN',
    locale: 'zh-CN',
    enabled: true,
    availability: 'available',
    answerCapability: 'supported',
    citationCapability: 'conditional',
    searchQueryCapability: 'conditional',
    targetKey: `${provider}|${engine}|${answerMode}`,
    monitoringEligible: true,
    supportedAnswerModes: ['fast', 'deep'],
    defaultAnswerMode: 'fast',
    answerMode,
    frequency: 'daily',
    ...extra,
  })

  it('提问范围忽略安卓目标：Google 只保留一项，勾选不联动其他目标', async () => {
    const { scopeTargetsFrom, scopeTargetLabel, selectScopeTarget } =
      await import('@/views/Prompts/create/logic')
    const desktop = item('cloro', 'google-ai-mode', 'fast', { device: 'desktop', targetKey: 'd' })
    const android = { ...desktop, device: 'android', targetKey: 'a' }
    const targets = scopeTargetsFrom([android, desktop])
    expect(targets.map((t) => [t.targetKey, scopeTargetLabel(t), t.group])).toEqual([
      ['d', 'Google AI Mode', 'international'],
    ])
    expect(JSON.stringify(targets)).not.toContain('device')
    expect(scopeTargetsFrom([android])).toEqual([])
    expect(selectScopeTarget([], 'd')).toEqual(['d'])
    expect(selectScopeTarget(['d'], 'd')).toEqual(['d'])
  })

  it('平台范围按「国内大模型」「国外大模型」两组列出；App 项带 App 标签，没有「（安卓）」', async () => {
    const { scopeTargetsFrom, groupScopeTargets } = await import('@/views/Prompts/create/logic')
    const { default: TargetScopePicker } =
      await import('@/views/Prompts/create/TargetScopePicker.vue')
    const desktop = item('cloro', 'google-ai-overview', 'fast', {
      device: 'desktop',
      targetKey: 'd',
    })
    const android = { ...desktop, device: 'android', targetKey: 'a' }
    const targets = scopeTargetsFrom([
      android,
      desktop,
      item('doubao_api', 'doubao', 'fast'),
      item('app_collector', 'doubao', 'fast', {
        captureMode: 'app',
        channel: 'app',
        supportedAnswerModes: ['fast'],
      }),
    ])
    expect(
      groupScopeTargets(targets).map((section) => [
        section.label,
        section.targets.map((t) => t.targetKey),
      ]),
    ).toEqual([
      ['国内大模型', ['doubao_api|doubao|fast', 'app_collector|doubao|fast']],
      ['国外大模型', ['d']],
    ])
    const html = await renderToString(
      createSSRApp({ render: () => h(TargetScopePicker, { targets, modelValue: [] }) }),
    )
    const text = html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, '')
    expect(text).toMatch(/国内大模型.*豆包.*豆包App.*国外大模型.*GoogleAIOverview/)
    expect(text).not.toMatch(/安卓|网页/)
    // 弹层内容只在打开时渲染，核对模板：名称 → App 标签，没有安卓分支。
    for (const file of [
      'Prompts/create/TargetScopePicker.vue',
      'Prompts/components/PromptModelsPopover.vue',
    ]) {
      const source = readFileSync(new URL(`../src/views/${file}`, import.meta.url), 'utf8')
      const name = source.indexOf('{{ target.displayName }}</span>')
      const badge = source.indexOf('<AppChannelBadge')
      expect(name, file).toBeGreaterThan(-1)
      expect(badge, file).toBeGreaterThan(name)
      expect(source, file).toContain('groupScopeTargets')
      expect(source, file).not.toMatch(/安卓|android|device/)
    }
  })

  it('平铺已启用单元格，选择值为 targetKey；同一模型两种模式都启用时才带快速 / 深度标签', async () => {
    const { scopeTargetsFrom } = await import('@/views/Prompts/create/logic')
    const targets = scopeTargetsFrom([
      item('cloro', 'chatgpt', 'fast', { supportedAnswerModes: ['fast'] }),
      item('doubao_api', 'doubao', 'deep', { defaultAnswerMode: 'deep' }),
      item('doubao_api', 'doubao', 'fast', { defaultAnswerMode: 'deep' }),
      item('deepseek_api', 'deepseek', 'deep'),
      item('packy_qwen', 'qwen', 'fast', { enabled: false, availability: 'disabled' }),
      item('domestic_collector', 'kimi', 'fast', {
        monitoringEligible: false,
        captureMode: 'consumer_web',
      }),
    ])
    expect(targets.map((t) => [t.displayName, t.targetKey, t.modeTag])).toEqual([
      ['ChatGPT', 'cloro|chatgpt|fast', null],
      ['豆包', 'doubao_api|doubao|fast', '快速'],
      ['豆包', 'doubao_api|doubao|deep', '深度'],
      ['DeepSeek', 'deepseek_api|deepseek|deep', null],
    ])
    expect(targets.every((t) => t.availability === 'available')).toBe(true)
    // 没有来源文案、没有网页采集目标。
    expect(JSON.stringify(targets)).not.toMatch(/Cloro|Packy|官方 API|consumer_web/)
  })

  it('同一平台分别保留 API 和 App 的选择键、可用性和模式，在行内摘要中也按渠道区分', async () => {
    const { scopeTargetsFrom, scopeTargetLabel } = await import('@/views/Prompts/create/logic')
    const { promptEngines, addedTargetKeys } = await import('@/views/Prompts/logic')
    const targets = scopeTargetsFrom([
      item('doubao_api', 'doubao', 'deep'),
      item('doubao_api', 'doubao', 'fast'),
      item('app_collector', 'doubao', 'fast', {
        captureMode: 'app',
        channel: 'app',
        fixedFrequency: null,
        supportedAnswerModes: ['fast'],
      }),
      item('app_collector', 'ernie', 'fast', {
        channel: 'app',
        fixedFrequency: null,
        supportedAnswerModes: ['fast'],
        availability: 'unavailable',
      }),
    ])
    expect(targets.map((t) => [t.targetKey, t.channel, scopeTargetLabel(t)])).toEqual([
      ['doubao_api|doubao|fast', 'api', '豆包（快速）'],
      ['doubao_api|doubao|deep', 'api', '豆包（深度）'],
      ['app_collector|doubao|fast', 'app', '豆包 App'],
      ['app_collector|ernie|fast', 'app', '文心 App'],
    ])
    expect(targets[3]?.availability).toBe('unavailable')
    const custom = {
      targetScope: 'custom',
      targetKeys: ['doubao_api|doubao|fast', 'app_collector|doubao|fast'],
    }
    expect(
      promptEngines(
        custom,
        targets.map((t) => ({ ...t, label: t.displayName })),
      ).map((t) => t.rowKey),
    ).toEqual(['api:doubao', 'app:doubao'])
    expect(
      addedTargetKeys({ targetScope: 'custom', targetKeys: [] }, custom.targetKeys, targets),
    ).toEqual(['doubao_api|doubao|fast'])
  })

  it('网页端目标（web_collector）单独一项、名称带「 网页」后缀；旧桌面网页采集不出现；不计入 API 补采预估', async () => {
    const { scopeTargetsFrom, scopeTargetLabel } = await import('@/views/Prompts/create/logic')
    const { promptEngines, addedTargetKeys } = await import('@/views/Prompts/logic')
    const targets = scopeTargetsFrom([
      item('doubao_api', 'doubao', 'fast'),
      item('web_collector', 'doubao', 'fast', {
        captureMode: 'consumer_web',
        channel: 'web',
        supportedAnswerModes: ['fast'],
      }),
      item('web_collector', 'ernie', 'fast', {
        captureMode: 'consumer_web',
        channel: 'web',
        supportedAnswerModes: ['fast'],
      }),
      item('domestic_collector', 'kimi', 'fast', {
        monitoringEligible: false,
        captureMode: 'consumer_web',
        channel: 'web',
      }),
    ])
    expect(targets.map((t) => [t.rowKey, t.channel, scopeTargetLabel(t), t.group])).toEqual([
      ['api:doubao', 'api', '豆包', 'domestic'],
      ['web:doubao', 'web', '豆包 网页', 'domestic'],
      ['web:ernie', 'web', '文心 网页', 'domestic'],
    ])
    expect(
      promptEngines(
        { targetScope: 'all', targetKeys: [] },
        targets.map((t) => ({ ...t, label: t.displayName })),
      ).map((t) => [t.rowKey, t.channel]),
    ).toEqual([
      ['api:doubao', 'api'],
      ['web:doubao', 'web'],
      ['web:ernie', 'web'],
    ])
    expect(
      addedTargetKeys(
        { targetScope: 'custom', targetKeys: ['doubao_api|doubao|fast'] },
        targets.map((t) => t.targetKey),
        targets,
      ),
    ).toEqual([])
  })

  it('团队夹具：选择项与新增监测问题夹具的可监控目标键一致', async () => {
    const team = await import('./team-fixture.mjs')
    const view = team.handleTeam(
      'GET',
      '/sites/brand-a/targets',
      new URL('http://fixture.test/sites/brand-a/targets'),
      {},
    ) as {
      body: import('@/types').Schema<'SiteTargetsView'>
    }
    const { scopeTargetsFrom } = await import('@/views/Prompts/create/logic')
    const targets = scopeTargetsFrom(view.body.items)
    expect(targets.map((t) => t.targetKey).sort()).toEqual(
      [...team.monitoringTargets('brand-a')].sort(),
    )
    expect(targets.filter((t) => t.engine === 'doubao').map((t) => t.modeTag)).toEqual([
      '快速',
      '深度',
    ])
    expect(targets.some((t) => t.engine === 'tencent_yuanbao')).toBe(false)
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
    })
    expect(instantCollectionEstimate(estimate(60, 40))).toEqual({
      checks: 6,
      credits: 60,
      shortfall: 20,
    })
  })
  it('没有预估时返回 null', () => {
    expect(instantCollectionEstimate(null)).toBeNull()
  })
})
