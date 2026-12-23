import { beforeEach, describe, expect, it, vi } from 'vitest'
import { monitoringApi } from '@/api/answer'
import { collectionApi } from '@/api/collection'
import { loadEngineOptions } from '@/composables/analyticsOptions'

vi.mock('@/api/answer', () => ({ monitoringApi: { models: vi.fn() } }))
vi.mock('@/api/collection', () => ({ collectionApi: { targets: vi.fn(), catalog: vi.fn() } }))

const target = (engine: string, enabled: boolean, provider = 'web') =>
  ({ engine, enabled, displayName: engine, provider }) as never

describe('loadEngineOptions', () => {
  beforeEach(() => {
    vi.mocked(monitoringApi.models).mockResolvedValue([])
    vi.mocked(collectionApi.targets).mockResolvedValue({
      configVersion: 1,
      items: [
        target('chatgpt', false, 'cloro'),
        target('doubao', true),
        target('doubao', false),
        target('ernie', false),
        target('deepseek', true),
      ],
    } as never)
    vi.mocked(collectionApi.catalog).mockResolvedValue([
      target('doubao', true),
      target('qwen', true),
      target('chatgpt', true, 'cloro'),
      target('perplexity', true, 'cloro'),
      target('gemini', true, 'cloro'),
    ])
  })

  it('依次列出启用目标、停用目标与目录中其余国外模型，并按 engine 去重', async () => {
    const options = await loadEngineOptions('site', new AbortController().signal)
    expect(options).toEqual([
      { value: 'doubao', label: '豆包', group: 'domestic' },
      { value: 'deepseek', label: 'DeepSeek', group: 'domestic' },
      { value: 'chatgpt', label: 'ChatGPT', group: 'international' },
      { value: 'ernie', label: '文心', group: 'domestic' },
      { value: 'perplexity', label: 'Perplexity', group: 'international' },
      { value: 'gemini', label: 'Gemini', group: 'international' },
    ])
  })

  it('品牌没有任何国外模型目标时也固定列出国外模型，不追加目录中的国内模型', async () => {
    vi.mocked(collectionApi.targets).mockResolvedValue({
      configVersion: 1,
      items: [target('doubao', true)],
    } as never)
    const options = await loadEngineOptions('site', new AbortController().signal)
    expect(options.map((option) => option.value)).toEqual([
      'doubao',
      'chatgpt',
      'perplexity',
      'gemini',
    ])
  })

  it('全系统停用后，报表窗口有历史样本的模型仍可筛选', async () => {
    vi.mocked(monitoringApi.models).mockResolvedValue([{ engine: 'ernie', rangeChecks: 1 }, { engine: 'gemini', rangeChecks: 0 }] as never)
    vi.mocked(collectionApi.targets).mockResolvedValue({
      configVersion: 1,
      items: [target('doubao', true), target('chatgpt', false, 'cloro')],
    } as never)
    vi.mocked(collectionApi.catalog).mockResolvedValue([
      target('doubao', true),
      target('chatgpt', true, 'cloro'),
    ])
    const options = await loadEngineOptions('site', new AbortController().signal)
    expect(options.map((option) => option.value)).toEqual(['doubao', 'chatgpt', 'ernie'])
  })
})
