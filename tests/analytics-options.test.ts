import { beforeEach, describe, expect, it, vi } from 'vitest'
import { monitoringApi } from '@/api/answer'
import { collectionApi } from '@/api/collection'
import { loadEngineOptions } from '@/composables/analyticsOptions'

vi.mock('@/api/answer', () => ({ monitoringApi: { models: vi.fn() } }))
vi.mock('@/api/collection', () => ({ collectionApi: { targets: vi.fn(), catalog: vi.fn() } }))

const platform = (platformKey: string, enabled = true, group = 'domestic') =>
  ({ platformKey, enabled, displayName: platformKey, group, frequency: 'daily' }) as never
const unsaved = (platformKey: string) =>
  ({
    platformKey,
    enabled: false,
    displayName: platformKey,
    group: 'domestic',
    frequency: null,
  }) as never
const model = (platformKey: string, rangeChecks: number) => ({ platformKey, rangeChecks }) as never

describe('loadEngineOptions', () => {
  beforeEach(() => {
    vi.mocked(monitoringApi.models).mockResolvedValue([])
    vi.mocked(collectionApi.targets).mockResolvedValue({
      configVersion: 1,
      platforms: [
        platform('chatgpt', false, 'international'),
        platform('doubao'),
        platform('ernie', false),
        platform('deepseek'),
      ],
    } as never)
    vi.mocked(collectionApi.catalog).mockResolvedValue([
      platform('doubao'),
      platform('qwen'),
      platform('chatgpt', true, 'international'),
      platform('perplexity', true, 'international'),
      platform('gemini', true, 'international'),
    ])
  })

  it('依次列出启用平台、停用平台与目录中其余国外模型，每个平台一项', async () => {
    const options = await loadEngineOptions('site', new AbortController().signal)
    expect(options).toEqual([
      { value: 'doubao', label: '豆包', group: 'domestic' },
      { value: 'deepseek', label: 'DeepSeek', group: 'domestic' },
      { value: 'chatgpt', label: 'ChatGPT', group: 'international' },
      { value: 'ernie', label: '文心一言', group: 'domestic' },
      { value: 'perplexity', label: 'Perplexity', group: 'international' },
      { value: 'gemini', label: 'Gemini', group: 'international' },
    ])
  })

  it('品牌没有保存任何国外平台时也固定列出国外模型，不追加从未保存过的国内平台', async () => {
    vi.mocked(collectionApi.targets).mockResolvedValue({
      configVersion: 1,
      platforms: [platform('doubao'), unsaved('qwen')],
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
    vi.mocked(monitoringApi.models).mockResolvedValue([model('ernie', 1), model('gemini', 0)])
    vi.mocked(collectionApi.targets).mockResolvedValue({
      configVersion: 1,
      platforms: [platform('doubao'), platform('chatgpt', false, 'international')],
    } as never)
    vi.mocked(collectionApi.catalog).mockResolvedValue([
      platform('doubao'),
      platform('chatgpt', true, 'international'),
    ])
    const options = await loadEngineOptions('site', new AbortController().signal)
    expect(options.map((option) => option.value)).toEqual(['doubao', 'chatgpt', 'ernie'])
  })
})
