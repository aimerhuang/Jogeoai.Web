import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { BRAND_NOT_FOUND_NOTICE, useBrandRecognition } from '@/composables/useBrandRecognition'
import { ApiError } from '@/utils/request'
import {
  brandRecognitionSource,
  brandSourceError,
  emptyBrandDraft,
  mergeRecognizedBrand,
} from '@/utils/brandCreation'
import { brandApi } from '@/api/brand'
import type { Schema } from '@/types'
import { deferred } from './fixtures'

vi.mock('@/api/brand', () => ({ brandApi: { recognize: vi.fn() } }))
const result: Schema<'BrandRecognitionView'> = {
  name: '澄光',
  description: '澄光提供室内照明设计服务。',
  primaryDomain: null,
  aliases: ['澄光照明'],
  warnings: ['未找到官网，可留空'],
  provider: 'openai-compatible',
  model: 'gpt-6-luna',
  sources: [{ title: '澄光官网', url: 'https://chengguang.test/' }],
}
const scopes: ReturnType<typeof effectScope>[] = []
function setup() {
  const scope = effectScope()
  scopes.push(scope)
  const draft = ref(emptyBrandDraft()),
    context = ref('tenant-a'),
    allowed = ref(true)
  const recognition = scope.run(() =>
    useBrandRecognition(
      draft,
      () => context.value,
      () => allowed.value,
    ),
  )!
  draft.value.description = '澄光提供室内照明设计服务。'
  return { scope, draft, context, allowed, ...recognition }
}
beforeEach(() => vi.resetAllMocks())
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
})
describe('品牌信息与智能识别', () => {
  it('名称、简介或网址至少一种，URL必须HTTP(S)，长度有界', () => {
    const source = { name: '', aliases: [] as string[], description: '', url: '' }
    expect(brandSourceError(source)).toBeTruthy()
    expect(brandSourceError({ ...source, aliases: ['只有别名'] })).toBeTruthy()
    expect(brandSourceError({ ...source, name: '澄光' })).toBe('')
    expect(brandSourceError({ ...source, description: '文字' })).toBe('')
    expect(brandSourceError({ ...source, url: 'https://public.test/company' })).toBe('')
    expect(brandSourceError({ ...source, url: 'file:///etc/passwd' })).toBeTruthy()
    expect(brandSourceError({ ...source, url: 'https://user:pass@public.test' })).toBeTruthy()
    expect(brandSourceError({ ...source, description: 'a'.repeat(4001) })).toBeTruthy()
    expect(brandSourceError({ ...source, name: 'a'.repeat(201) })).toBeTruthy()
    expect(
      brandSourceError({ ...source, name: '澄光', aliases: Array(21).fill('别名') }),
    ).toBeTruthy()
  })
  it('名称、别名、简介和官网分别作为识别依据，无协议官网按 HTTPS', () => {
    expect(
      brandRecognitionSource({
        name: ' 澄光 ',
        aliases: '澄光照明，Chengguang',
        description: '室内照明设计',
        primaryDomain: 'chengguang.test',
      }),
    ).toEqual({
      name: '澄光',
      aliases: ['澄光照明', 'Chengguang'],
      description: '室内照明设计',
      url: 'https://chengguang.test',
    })
    expect(brandRecognitionSource(emptyBrandDraft())).toEqual({
      name: '',
      aliases: [],
      description: '',
      url: '',
    })
  })
  it('识别结果只补全空字段', () => {
    const merged = mergeRecognizedBrand(
      { name: '人工名称', description: '', primaryDomain: '', aliases: ' ' },
      { ...result, primaryDomain: 'chengguang.test' },
    )
    expect(merged).toEqual({
      draft: {
        name: '人工名称',
        description: result.description,
        primaryDomain: 'chengguang.test',
        aliases: '澄光照明',
      },
      filled: 3,
    })
  })
  it('只识别建议，不保存；未知官网为空，成功后仍可编辑', async () => {
    vi.mocked(brandApi.recognize).mockResolvedValue(result)
    const form = setup()
    form.draft.value.description = ''
    form.draft.value.name = '澄光'
    await form.recognize()
    expect(form.draft.value).toEqual({
      name: '澄光',
      description: result.description,
      primaryDomain: '',
      aliases: '澄光照明',
    })
    // 补上了就直接填入：不展示服务端 warnings，也没有「已补全 N 项」提示。
    expect('warnings' in form).toBe(false)
    expect(form.sources.value).toEqual(result.sources)
    expect(form.notice.value).toBe('')
    expect(form.error.value).toBe('')
    expect(brandApi.recognize).toHaveBeenCalledWith(
      { name: '澄光', aliases: null, description: null, url: null },
      expect.any(AbortSignal),
    )
    form.context.value = 'tenant-b'
    expect(form.sources.value).toEqual([])
    form.draft.value.name = '人工核对名称'
    expect(form.draft.value.name).toBe('人工核对名称')
  })
  it.each(['draft', 'context', 'cancel', 'dispose', 'role'])(
    '识别期间 %s 变化，取消请求并忽略迟到响应',
    async (change) => {
      const pending = deferred<typeof result>()
      vi.mocked(brandApi.recognize).mockReturnValue(pending.promise)
      const form = setup()
      const promise = form.recognize()
      const signal = vi.mocked(brandApi.recognize).mock.calls[0]![1]!
      if (change === 'draft') form.draft.value.name = '手动输入'
      if (change === 'context') form.context.value = 'tenant-b'
      if (change === 'cancel') form.cancel()
      if (change === 'dispose') form.scope.stop()
      if (change === 'role') form.allowed.value = false
      expect(signal.aborted).toBe(true)
      pending.resolve(result)
      await promise
      expect(form.draft.value.aliases).toBe('')
      expect(form.busy.value).toBe(false)
    },
  )
  it('有空字段却什么都没补上、或服务端没有任何资料时，只显示「未找到」', async () => {
    const empty: Schema<'BrandRecognitionView'> = {
      ...result,
      name: null,
      description: null,
      aliases: [],
      warnings: ['资料不足以形成品牌介绍，请补充业务信息。'],
    }
    vi.mocked(brandApi.recognize)
      .mockResolvedValueOnce(empty)
      .mockRejectedValueOnce(
        new ApiError(
          '未能搜索或读取到品牌资料，请粘贴介绍文字或手动填写。',
          422,
          'BRAND_SOURCE_UNAVAILABLE',
        ),
      )
      .mockResolvedValueOnce(result)
    const form = setup()
    form.draft.value.description = ''
    form.draft.value.name = '示例医疗'
    await form.recognize()
    expect(form.notice.value).toBe(BRAND_NOT_FOUND_NOTICE)
    expect(form.sources.value).toEqual([])
    expect(form.draft.value.description).toBe('')
    await form.recognize()
    expect(form.notice.value).toBe(BRAND_NOT_FOUND_NOTICE)
    expect(form.error.value).toBe('')
    // 四个字段都已填写时没有可补的，不提示「未找到」。
    form.draft.value = {
      name: '示例医疗',
      description: '已有介绍',
      primaryDomain: 'a.test',
      aliases: '示例',
    }
    await form.recognize()
    expect(form.notice.value).toBe('')
  })
  it('失败保留人工字段，可重试且不覆盖已填内容，viewer不调用模型', async () => {
    vi.mocked(brandApi.recognize)
      .mockRejectedValueOnce(new Error('识别超时'))
      .mockResolvedValue(result)
    const form = setup()
    form.draft.value.name = '人工品牌'
    await form.recognize()
    expect(form.error.value).toContain('已填内容已保留')
    expect(form.draft.value.name).toBe('人工品牌')
    await form.recognize()
    expect(form.draft.value.name).toBe('人工品牌')
    expect(form.draft.value.aliases).toBe('澄光照明')
    form.allowed.value = false
    await form.recognize()
    expect(brandApi.recognize).toHaveBeenCalledTimes(2)
  })
})
