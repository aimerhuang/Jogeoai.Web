import { createRenderer, createSSRApp, type App } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Home from '@/views/Home/index.vue'
import { validateInput } from '@/views/Home/form'
import { useFreeCheckForm } from '@/views/Home/useFreeCheckForm'
import { freeCheckApi } from '@/api/freeCheck'
import { ApiError } from '@/utils/request'
import {
  clearLastFreeCheck,
  lastFreeCheck,
  recentFreeChecks,
  rememberFreeCheck,
} from '@/utils/freeCheckStorage'
import type { Schema } from '@/types'
import { deferred, storageFixture } from './fixtures'

vi.mock('@/api/freeCheck', () => ({ freeCheckApi: { availability: vi.fn(), create: vi.fn() } }))
const input = { brandName: '品牌甲', category: '咖啡', competitorName: '品牌乙' }
const token = 'a'.repeat(64)
const available: Schema<'FreeCheckAvailability'> = {
  available: true,
  reasonCode: null,
  platforms: [{ engine: 'doubao', displayName: '豆包' }],
  questionCount: 3,
  dailyRemaining: 10,
}
const created: Schema<'FreeCheckCreated'> = {
  token,
  platforms: available.platforms,
  totalChecks: 3,
  collectDeadlineAt: '2026-12-01T08:00:00Z',
  expiresAt: '2026-12-31T08:00:00Z',
}
const mounted: App[] = []
const renderer = createRenderer({
  patchProp() {},
  insert() {},
  remove() {},
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null,
})
const openReport = vi.fn()
function mountForm() {
  let form!: ReturnType<typeof useFreeCheckForm>
  const app = renderer.createApp({
    setup() {
      form = useFreeCheckForm(openReport)
      return () => null
    },
  })
  app.mount({})
  mounted.push(app)
  return form
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', storageFixture())
  vi.mocked(freeCheckApi.availability).mockResolvedValue(available)
})
afterEach(() => {
  mounted.splice(0).forEach((app) => app.unmount())
  vi.unstubAllGlobals()
})

describe('首页输入与领域规则一致', () => {
  it('规范化宽字符和空白；一个辅助平面汉字计一个字符', () => {
    const brandName = '𠀀'.repeat(30)
    const result = validateInput({
      brandName: `　${brandName}  `,
      category: 'Ａ＆Ｂ　　２',
      competitorName: "犬·猫-O'Neil+C.1",
    })
    expect(result.errors).toEqual({})
    expect(result.input).toEqual({
      brandName,
      category: 'A&B 2',
      competitorName: "犬·猫-O'Neil+C.1",
    })
    expect(validateInput({ ...input, brandName: brandName + '甲' }).errors.brandName).toContain(
      '30',
    )
  })
  it.each([
    '',
    '  ',
    'http://品牌',
    'ＷＷＷ．实例',
    '开头\n',
    '\t末尾',
    'a\u200bb',
    '\u0085',
    '\u2028',
    '\u2029',
    '咖啡/茶',
    '品牌😃',
    '\ud800',
  ])('拒绝不合法的品类字段 %j', (category) => {
    expect(Object.keys(validateInput({ ...input, category }).errors)).toEqual(['category'])
  })
  it('按规范化后的名称比较品牌与竞品，保留大小写展开后有区别的名称', () => {
    expect(
      validateInput({ ...input, brandName: 'Ａcme', competitorName: 'acME' }).errors.competitorName,
    ).toBeTruthy()
    expect(validateInput({ ...input, brandName: 'ß', competitorName: 'SS' }).errors).toEqual({})
    expect(validateInput({ ...input, brandName: 'I', competitorName: 'ı' }).errors).toEqual({})
  })
})

describe('首页表单的真实请求入口', () => {
  it.each([
    'FREE_CHECK_DISABLED',
    'FREE_CHECK_UNAVAILABLE',
    'FREE_CHECK_SCHEMA_NOT_MIGRATED',
    'FREE_CHECK_DAILY_LIMIT',
    'FREE_CHECK_IP_LIMIT',
  ])('不可用时显示原因并阻止提交 %s', async (reasonCode) => {
    vi.mocked(freeCheckApi.availability).mockResolvedValue({
      ...available,
      available: false,
      platforms: [],
      dailyRemaining: 0,
      reasonCode,
    })
    const form = mountForm()
    Object.assign(form.input, input)
    await vi.waitFor(() => expect(form.checking.value).toBe(false))
    expect(form.canSubmit.value).toBe(false)
    expect(form.statusText.value).toMatch(/暂未开放|没有可用|名额已用完/)
    expect(form.quotaReached.value).toBe(reasonCode.endsWith('_LIMIT'))
    await form.submit()
    expect(freeCheckApi.create).not.toHaveBeenCalled()
  })
  it('查询失败仍禁止创建，可重新检查并展示可用平台子集', async () => {
    vi.mocked(freeCheckApi.availability).mockRejectedValueOnce(new Error('连接失败'))
    const form = mountForm()
    expect(form.canSubmit.value).toBe(false)
    await vi.waitFor(() => expect(form.statusText.value).toBe('连接失败'))
    await form.loadAvailability()
    expect(form.canSubmit.value).toBe(true)
    expect(form.statusText.value).toContain('本次可采集 豆包')
  })
  it('换行粘贴和字段错误不会发请求，修正后只建一份并保存回看令牌', async () => {
    const inFlight = deferred<typeof created>()
    vi.mocked(freeCheckApi.create).mockReturnValue(inFlight.promise)
    const form = mountForm()
    await vi.waitFor(() => expect(form.canSubmit.value).toBe(true))
    Object.assign(form.input, input)
    const cancel = vi.fn()
    form.paste(
      {
        clipboardData: { getData: () => '奶\n茶' },
        preventDefault: cancel,
      } as unknown as ClipboardEvent,
      'category',
    )
    expect(cancel).toHaveBeenCalledOnce()
    await form.submit()
    expect(freeCheckApi.create).not.toHaveBeenCalled()
    expect(form.errors.value.category).toBeTruthy()
    form.update('category', '　咖啡　')
    const submit = form.submit()
    await form.submit()
    expect(freeCheckApi.create).toHaveBeenCalledExactlyOnceWith(input)
    inFlight.resolve(created)
    await submit
    expect(lastFreeCheck()?.token).toBe(token)
    expect(openReport).toHaveBeenCalledExactlyOnceWith(token)
  })
  it('建单时配额变化禁用表单并出现注册引导，400 字段提示定位到原字段', async () => {
    const form = mountForm()
    await vi.waitFor(() => expect(form.canSubmit.value).toBe(true))
    Object.assign(form.input, input)
    vi.mocked(freeCheckApi.create).mockRejectedValueOnce(
      new ApiError('字段错误', 400, 'INVALID_FREE_CHECK_REQUEST', {}, { field: 'brandName' }),
    )
    await form.submit()
    expect(form.errors.value).toEqual({ brandName: '字段错误' })
    vi.mocked(freeCheckApi.create).mockRejectedValueOnce(
      new ApiError('配额耗尽', 429, 'FREE_CHECK_IP_LIMIT'),
    )
    await form.submit()
    expect(form.quotaReached.value).toBe(true)
    expect(form.canSubmit.value).toBe(false)
    expect(openReport).not.toHaveBeenCalled()
  })
  it('fillExample 填入有效示例并支持失焦与输入即时校验', () => {
    const form = mountForm()
    form.update('brandName', 'http://bad.com')
    form.touch('brandName')
    expect(form.errors.value.brandName).toContain('网址')
    form.update('brandName', '飞书')
    expect(form.errors.value.brandName).toBeUndefined()
    form.fillExample()
    expect(form.input.brandName).toBe('飞书')
    expect(form.input.category).toBe('企业协同办公')
    expect(form.input.competitorName).toBe('钉钉')
    expect(form.errors.value).toEqual({})
  })
})

describe('免费体检本地历史记录', () => {
  it('最多保存最近 5 条带元数据的记录，并兼容旧键与清理逻辑', () => {
    const tokens = Array.from({ length: 6 }, (_, i) => String(i).repeat(64))
    for (const [idx, itemToken] of tokens.entries()) {
      rememberFreeCheck(itemToken, {
        brandName: `品牌${idx}`,
        category: '品类',
        competitorName: `竞品${idx}`,
      })
    }
    const recent = recentFreeChecks()
    expect(recent).toHaveLength(5)
    expect(recent[0]?.token).toBe(tokens[5])
    expect(recent[0]?.brandName).toBe('品牌5')
    expect(recent.some((item) => item.token === tokens[0])).toBe(false)
    expect(lastFreeCheck()?.token).toBe(tokens[5])

    clearLastFreeCheck(tokens[5]!)
    expect(lastFreeCheck()).toBeNull()
    expect(recentFreeChecks()).toHaveLength(4)
  })
})

it('首页区块、实际的平台标识与回看入口都能渲染，首屏不含三字段表单且没有等待时长承诺', async () => {
  rememberFreeCheck(token, { brandName: '品牌甲', category: '协同办公', competitorName: '品牌乙' })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/free-check', '/login', '/register', '/check/:token'].map((path) => ({
      path,
      component: Home,
    })),
  })
  await router.push('/')
  const html = await renderToString(createSSRApp(Home).use(router))
  const text = html.replace(/<[^>]*>/g, '')
  let index = -1
  for (const label of [
    '让 AI 找到并推荐你的品牌',
    '把 AI 搜索表现变成看得见的增长线索',
    '只看单次回答截图，很难持续带来商机',
    '三步开始监测并优化品牌曝光',
    '常见问题',
    '看看你的品牌在 AI 回答中排第几',
    '回到顶部',
  ]) {
    const next = text.indexOf(label, index + 1)
    expect(next, label).toBeGreaterThan(index)
    index = next
  }
  for (const platform of ['豆包', 'DeepSeek', '腾讯元宝', '千问', 'Kimi', '智谱清言'])
    expect(text).toContain(platform)
  expect(html).toContain(`href="/check/${token}"`)
  expect(text).toContain('品牌甲 vs 品牌乙')
  expect(text).toContain('向当前可用的 AI 平台排队发起真实采集')
  expect(text).not.toContain('AI App')
  expect(html).not.toContain('id="check-brandName"')
  expect(text).not.toMatch(/(?:\d+|几|数)\s*(?:秒|分钟|小时)|客户评价|客户见证/)
  // 极简化：删除的操作提示与重复区块不再出现
  for (const removed of [
    '切换行业示例',
    '切换创作闭环示例',
    '面向 B2B 企业',
    '一套工作台覆盖',
    '能力演示',
  ])
    expect(text).not.toContain(removed)
})
