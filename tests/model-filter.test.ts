import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import ModelFilter from '@/components/common/ModelFilter.vue'
import ModelSelect from '@/components/common/ModelSelect.vue'
import PromptScopeFilter from '@/components/common/PromptScopeFilter.vue'
import type { OptionSource } from '@/composables/analyticsOptions'

const source = (data?: OptionSource['data'], extra: Partial<OptionSource> = {}): OptionSource => ({
  data,
  loading: false,
  error: '',
  ...extra,
})
const engines = source([
  { value: 'doubao', label: '豆包', group: 'domestic' },
  { value: 'kimi', label: 'Kimi', group: 'domestic' },
  { value: 'chatgpt', label: 'ChatGPT', group: 'international' },
])

const render = (component: unknown, props: Record<string, unknown>) =>
  renderToString(createSSRApp({ render: () => h(component as never, props) }))

describe('模型筛选控件', () => {
  it.each([
    [[], '全部模型'],
    [['doubao', 'kimi'], '国内大模型'],
    [['chatgpt'], 'ChatGPT'],
    [['doubao', 'chatgpt'], '2 个模型'],
  ])('已选 %j 时触发器显示 %s', async (selected, label) => {
    const html = await render(ModelFilter, { source: engines, selected })
    expect(html).toContain(`aria-label="按模型筛选：${label}"`)
  })

  it.each([
    [[], 3, ['国内', '国外']],
    [['doubao', 'kimi'], 2, ['国内']],
    [['chatgpt'], 1, ['国外']],
    [['doubao', 'chatgpt'], 2, ['国内', '国外']],
  ])('已选 %j 时触发器显示 %i 个模型图标', async (selected, marks, groups) => {
    const html = await render(ModelFilter, { source: engines, selected })
    expect(html.match(/data-model-filter-mark/g) ?? []).toHaveLength(marks)
    expect(html.match(/data-model-filter-group/g) ?? []).toHaveLength(groups.length)
    for (const group of groups) expect(html).toContain(`>${group}</span>`)
  })

  it('加载中禁用，失败但有已选模型时仍可打开以取消', async () => {
    expect(
      await render(ModelFilter, { source: source(undefined, { loading: true }), selected: [] }),
    ).toMatch(/<button[^>]* disabled[ =>]/)
    const failed = await render(ModelFilter, {
      source: source(undefined, { error: '网络错误' }),
      selected: ['kimi'],
    })
    expect(failed).toContain('aria-label="按模型筛选：Kimi"')
    expect(failed).not.toMatch(/<button[^>]* disabled[ =>]/)
  })
})

describe('模型单选下拉', () => {
  it('渲染模型触发器，加载中禁用', async () => {
    expect(await render(ModelSelect, { source: engines, modelValue: '' })).toContain(
      'data-model-select',
    )
    expect(
      await render(ModelSelect, { source: source(undefined, { loading: true }), modelValue: '' }),
    ).toMatch(/<button[^>]* disabled[ =>]/)
  })
})

describe('提问范围控件', () => {
  const groups = source([{ value: 'g1', label: '品牌词', count: 3 }])
  const tags = source([{ value: '高意向', label: '高意向' }])
  const prompts = source([{ value: 'p1', label: '推荐一款 CRM' }])

  it('未选显示全部提问，选择后显示已选项数', async () => {
    expect(
      await render(PromptScopeFilter, {
        groupOptions: groups,
        tagOptions: tags,
        groupIds: [],
        tags: [],
      }),
    ).toContain('aria-label="提问范围：全部提问"')
    expect(
      await render(PromptScopeFilter, {
        groupOptions: groups,
        tagOptions: tags,
        promptOptions: prompts,
        groupIds: ['g1'],
        tags: ['高意向'],
        promptIds: ['p1'],
      }),
    ).toContain('aria-label="提问范围：已选 3 项"')
  })

  it('没有传入提问选项时不计入具体提问', async () => {
    expect(
      await render(PromptScopeFilter, {
        groupOptions: groups,
        tagOptions: tags,
        groupIds: [],
        tags: [],
        promptIds: ['p1'],
      }),
    ).toContain('aria-label="提问范围：全部提问"')
  })
})
