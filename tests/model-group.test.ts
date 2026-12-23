import { describe, expect, it } from 'vitest'
import {
  DOMESTIC_ENGINES,
  INTERNATIONAL_ENGINES,
  engineChoices,
  engineSelection,
  groupCheckState,
  groupOptions,
  modelFilterLabel,
  modelGroupOf,
  toggleValues,
} from '@/utils/modelGroup'

const options = [
  { value: 'doubao', label: '豆包', group: 'domestic' as const },
  { value: 'deepseek', label: 'DeepSeek', group: 'domestic' as const },
  { value: 'chatgpt', label: 'ChatGPT', group: 'international' as const },
  { value: 'gemini', label: 'Gemini', group: 'international' as const },
]

describe('国内 / 国外判定', () => {
  it('名单与后端 ModelCatalog 一致：国内 7 个、国外 6 个', () => {
    expect(DOMESTIC_ENGINES).toEqual([
      'doubao',
      'deepseek',
      'qwen',
      'zhipu_qingyan',
      'kimi',
      'tencent_yuanbao',
      'ernie',
    ])
    expect(INTERNATIONAL_ENGINES).toEqual([
      'chatgpt',
      'perplexity',
      'copilot',
      'gemini',
      'google-ai-mode',
      'google-ai-overview',
    ])
    for (const engine of DOMESTIC_ENGINES) expect(modelGroupOf(engine)).toBe('domestic')
    for (const engine of INTERNATIONAL_ENGINES)
      expect(modelGroupOf(engine, 'app_collector')).toBe('international')
  })

  it('名单优先于接入方；名单外按接入方，判定不了归国内', () => {
    expect(modelGroupOf('doubao', 'cloro')).toBe('domestic')
    expect(modelGroupOf('grok', 'cloro')).toBe('international')
    expect(modelGroupOf('grok', 'CLORO')).toBe('international')
    expect(modelGroupOf('grok', 'luna')).toBe('domestic')
    expect(modelGroupOf('grok')).toBe('domestic')
    expect(modelGroupOf(undefined)).toBe('domestic')
    expect(modelGroupOf('ChatGPT')).toBe('international')
  })

  it('选项按组拆开、组内保持顺序、空组不返回', () => {
    const sections = groupOptions([{ value: 'gemini' }, { value: 'kimi' }, { value: 'chatgpt' }])
    expect(sections.map((s) => [s.label, s.options.map((o) => o.value)])).toEqual([
      ['国内大模型', ['kimi']],
      ['国外大模型', ['gemini', 'chatgpt']],
    ])
    expect(groupOptions([{ value: 'kimi' }]).map((s) => s.group)).toEqual(['domestic'])
  })
})

describe('模型控件触发器文字', () => {
  it('未选显示全部模型（全部勾选在应用时已收敛为未选）', () => {
    expect(modelFilterLabel([], options)).toBe('全部模型')
    expect(modelFilterLabel([], [])).toBe('全部模型')
  })
  it('恰好一整组显示组名', () => {
    expect(modelFilterLabel(['doubao', 'deepseek'], options)).toBe('国内大模型')
    expect(modelFilterLabel(['gemini', 'chatgpt'], options)).toBe('国外大模型')
  })
  it('单个显示模型名，其余显示 N 个模型', () => {
    expect(modelFilterLabel(['chatgpt'], options)).toBe('ChatGPT')
    expect(modelFilterLabel(['doubao', 'chatgpt'], options)).toBe('2 个模型')
    expect(modelFilterLabel(['grok'], options)).toBe('grok')
  })
  it('一组只有一个模型时显示模型名而不是组名', () => {
    expect(modelFilterLabel(['kimi'], [{ value: 'kimi', label: 'Kimi' }, ...options])).toBe('Kimi')
  })
})

describe('勾选与筛选值', () => {
  it('整组勾选、单个勾选、清空', () => {
    const domestic = ['doubao', 'deepseek']
    let checked = toggleValues([], domestic, true)
    expect(groupCheckState(domestic, checked)).toBe(true)
    expect(engineSelection(options, checked)).toEqual(['doubao', 'deepseek'])
    checked = toggleValues(checked, ['deepseek'], false)
    expect(groupCheckState(domestic, checked)).toBe('indeterminate')
    expect(engineSelection(options, checked)).toEqual(['doubao'])
    checked = toggleValues(checked, domestic, false)
    expect(groupCheckState(domestic, checked)).toBe(false)
    expect(checked).toEqual([])
  })
  it('全部勾选等同不限模型', () => {
    expect(
      engineSelection(
        options,
        options.map((o) => o.value),
      ),
    ).toEqual([])
  })
  it('已选但不在选项里的模型补进选项并按名单分组', () => {
    expect(engineChoices(options.slice(0, 1), ['perplexity'])).toEqual([
      { value: 'doubao', label: '豆包', group: 'domestic' },
      { value: 'perplexity', label: 'Perplexity', group: 'international' },
    ])
    expect(engineChoices(undefined, [])).toEqual([])
  })
})

describe('旧链接的渠道 / 设备参数', () => {
  it('去掉 device 与非 all 的 collectionScope，保留其他参数；没有可去的返回 null', async () => {
    const { withoutLegacyScope } = await import('@/utils/collectionScope')
    expect(
      withoutLegacyScope({ collectionScope: 'web', device: 'android', engine: 'kimi' }),
    ).toEqual({
      engine: 'kimi',
    })
    expect(withoutLegacyScope({ collectionScope: 'all', engine: 'kimi' })).toBeNull()
    expect(withoutLegacyScope({ collectionScope: 'all' }, ['collectionScope'])).toEqual({})
    expect(withoutLegacyScope({ status: 'pending', q: 'x' }, ['status'])).toEqual({ q: 'x' })
    expect(withoutLegacyScope({ engine: 'kimi' })).toBeNull()
  })
})
