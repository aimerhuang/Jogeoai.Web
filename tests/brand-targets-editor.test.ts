import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import {
  collectionApi,
  type CollectionPlatform,
  type InstantCollection,
  type SitePlatform,
  type SiteTargets,
  type TargetsEstimate,
} from '@/api/collection'
import { ApiError } from '@/utils/request'
import { setAllFrequencies, setPlatformEnabled } from '@/views/Team/monitoringMatrix'
import { brandSavedMessage, useBrandTargetsEditor } from '@/views/Team/useBrandTargetsEditor'

vi.mock('vue-sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))
vi.mock('@/api/collection', () => ({
  collectionApi: { updateTargets: vi.fn(), estimateTargets: vi.fn() },
}))

const platform = (platformKey: string, available = true): CollectionPlatform => ({
  platformKey,
  displayName: platformKey,
  group: 'domestic',
  available,
  unavailableMessage: available ? null : '该平台暂不可用',
  creditsPerAnswer: 10,
})
// 文心一言已启用但暂不可用。
const CATALOG = [platform('doubao'), platform('deepseek'), platform('ernie', false)]
const saved = (item: CollectionPlatform, enabled: boolean): SitePlatform => ({
  ...item,
  enabled,
  frequency: enabled ? 'daily' : null,
  frequencyAnchor: null,
  checksPerPrompt: 1,
})
const targetsView = (configVersion: number, enabled = ['doubao', 'ernie']): SiteTargets => ({
  configVersion,
  followsTeamDefault: false,
  platforms: CATALOG.map((item) => saved(item, enabled.includes(item.platformKey))),
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const scopes: ReturnType<typeof effectScope>[] = []
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup() {
  const siteId = ref('site-a')
  const targets = {
    data: shallowRef<SiteTargets | undefined>(targetsView(3)),
    error: ref(''),
    reload: vi.fn(),
  }
  const catalog = {
    data: shallowRef<CollectionPlatform[] | undefined>(CATALOG),
    error: ref(''),
    reload: vi.fn(),
  }
  const onSaved = vi.fn()
  const onError = vi.fn()
  const onConflict = vi.fn()
  const active = ref(true)
  const scope = effectScope()
  scopes.push(scope)
  const editor = scope.run(() =>
    useBrandTargetsEditor({
      siteId: () => siteId.value,
      targets,
      catalog,
      canEdit: () => true,
      active: () => active.value,
      onSaved,
      onConflict,
      onError,
    }),
  )!
  const enable = (platformKey: string) =>
    (editor.draft.value = setPlatformEnabled(editor.draft.value, platformKey, true, 'daily'))
  const enabled = () =>
    editor.draft.value.filter((row) => row.enabled).map((row) => row.platformKey)
  return { siteId, targets, catalog, editor, active, onSaved, onError, onConflict, enable, enabled }
}
const update = vi.mocked(collectionApi.updateTargets)

describe('保存', () => {
  it('改其他平台后保存：已启用但暂不可用的平台照常提交；回写目标并提示，草稿不再有修改', async () => {
    const { targets, editor, onSaved, enable } = setup()
    expect(editor.dirty.value).toBe(false)
    enable('deepseek')
    expect(editor.canSave.value).toBe(true)
    const view = targetsView(4, ['doubao', 'deepseek', 'ernie'])
    update.mockResolvedValue(view)
    expect(await editor.save()).toBe(true)
    expect(update.mock.lastCall).toEqual([
      'site-a',
      {
        expectedVersion: 3,
        platforms: ['doubao', 'deepseek', 'ernie'].map((platformKey) => ({
          platformKey,
          enabled: true,
          frequency: 'daily',
        })),
      },
    ])
    expect(targets.data.value).toBe(view)
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('已保存，下一次执行起生效')
    expect(onSaved).toHaveBeenCalledWith(view)
    await nextTick()
    expect(editor.dirty.value).toBe(false)
    expect(editor.saving.value).toBe(false)
  })

  const instant = (patch: Partial<InstantCollection>): InstantCollection => ({
    status: 'started',
    checkCount: 50,
    estimatedCredits: 500,
    skippedForCredits: 0,
    shortfall: null,
    reasonCode: null,
    message: null,
    ...patch,
  })
  it.each([
    ['success', instant({}), '国内平台已开始采集：50 次检测，约 500 积分'],
    [
      'warning',
      instant({ skippedForCredits: 20, shortfall: 200 }),
      '国内平台已开始采集：50 次检测，约 500 积分；另有 20 条因积分不足未采集',
    ],
    [
      'warning',
      instant({
        status: 'skipped',
        checkCount: 0,
        estimatedCredits: 700,
        skippedForCredits: 70,
        shortfall: 695,
        reasonCode: 'CREDIT_INSUFFICIENT',
      }),
      '积分不足，国内平台未立即采集（需要 700 积分，还差 695）；将在下一次计划采集时执行',
    ],
  ] as const)(
    '保存带回立即采集结果（%s）时在「已保存」之后提示，写明只含国内平台',
    async (kind, view, text) => {
      const { editor } = setup()
      update.mockResolvedValue({ ...targetsView(4), instantCollection: view })
      await editor.save()
      expect(vi.mocked(toast.success).mock.calls[0]).toEqual(['已保存，下一次执行起生效'])
      expect(vi.mocked(toast[kind]).mock.lastCall).toEqual([text])
    },
  )

  it('取消恢复为已保存配置；目录重新加载保留未保存的修改并更新可用性', async () => {
    const { catalog, editor, enable, enabled } = setup()
    const generation = editor.generation.value
    enable('deepseek')
    catalog.data.value = undefined
    await nextTick()
    catalog.data.value = [platform('doubao'), platform('deepseek', false), platform('ernie')]
    await nextTick()
    expect(editor.dirty.value).toBe(true)
    expect(editor.generation.value).toBe(generation)
    expect(enabled()).toEqual(['doubao', 'deepseek', 'ernie'])
    expect(editor.draft.value.map((row) => row.available)).toEqual([true, false, true])
    editor.reset()
    expect(enabled()).toEqual(['doubao', 'ernie'])
    expect(editor.generation.value).toBe(generation + 1)
  })

  it('目录重载期间不能保存', async () => {
    const { catalog, editor } = setup()
    catalog.data.value = undefined
    expect(editor.loading.value).toBe(true)
    expect(await editor.save()).toBe(false)
    expect(update).not.toHaveBeenCalled()
  })

  it('保存期间品牌已切换：成功不回写、不提示；失败不提示、不重载', async () => {
    const { siteId, targets, editor, onSaved, onError } = setup()
    const first = deferred<SiteTargets>()
    update.mockReturnValueOnce(first.promise)
    const saving = editor.save()
    siteId.value = 'site-b'
    await nextTick()
    const current = targetsView(9)
    targets.data.value = current
    first.resolve(targetsView(4))
    expect(await saving).toBe(false)
    expect(targets.data.value).toBe(current)
    expect(onSaved).not.toHaveBeenCalled()

    const second = deferred<SiteTargets>()
    update.mockReturnValueOnce(second.promise)
    const failing = editor.save()
    siteId.value = 'site-c'
    second.reject(new ApiError('x', 409, 'CONFIG_VERSION_CONFLICT'))
    await failing
    expect(onError).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(targets.reload).not.toHaveBeenCalled()
    expect(editor.saving.value).toBe(false)
  })
})

describe('保存失败按错误码处理', () => {
  async function fail(status: number, code: string) {
    const context = setup()
    context.enable('deepseek')
    const failure = new ApiError('后端原文', status, code)
    update.mockRejectedValueOnce(failure)
    expect(await context.editor.save()).toBe(false)
    await nextTick()
    return { ...context, failure }
  }
  const kept = ({ editor, enabled }: Awaited<ReturnType<typeof fail>>) => {
    expect(editor.dirty.value).toBe(true)
    expect(enabled()).toContain('deepseek')
  }

  it('409 版本冲突：提示、重载目标与目录并通知调用方，以最新配置重置草稿', async () => {
    const context = await fail(409, 'CONFIG_VERSION_CONFLICT')
    expect(toast.error).toHaveBeenCalledWith('配置已被他人修改，已加载最新配置')
    expect(context.targets.reload).toHaveBeenCalledOnce()
    expect(context.catalog.reload).toHaveBeenCalledOnce()
    expect(context.onConflict).toHaveBeenCalledOnce()
    context.targets.data.value = targetsView(4, ['doubao'])
    await nextTick()
    expect(context.enabled()).toEqual(['doubao'])
    expect(context.editor.dirty.value).toBe(false)
  })

  it('409 格式变更：保留草稿，提示刷新并带「刷新页面」按钮，不重载', async () => {
    const reload = vi.fn()
    vi.stubGlobal('window', { location: { reload } })
    const context = await fail(409, 'CONFIG_FORMAT_CHANGED')
    const [message, options] = vi.mocked(toast.error).mock.lastCall!
    expect(message).toBe('监控配置已升级，请刷新页面后重试')
    const action = options!.action as { label: string; onClick: () => void }
    expect(action.label).toBe('刷新页面')
    action.onClick()
    expect(reload).toHaveBeenCalledOnce()
    expect(context.targets.reload).not.toHaveBeenCalled()
    expect(context.onConflict).not.toHaveBeenCalled()
    kept(context)
  })

  it('503 转换未完成：保留草稿并提示稍后再试', async () => {
    const context = await fail(503, 'PLATFORM_CONVERSION_PENDING')
    expect(toast.error).toHaveBeenCalledWith('监控配置正在升级，请稍后再试')
    expect(context.targets.reload).not.toHaveBeenCalled()
    kept(context)
  })

  it('400 平台不可用：只重载目录，草稿保留，该平台显示为不可用、可以取消', async () => {
    const context = await fail(400, 'PLATFORM_UNAVAILABLE')
    expect(toast.error).toHaveBeenCalledWith('所选平台暂不可用，请取消后重试')
    expect(context.catalog.reload).toHaveBeenCalledOnce()
    expect(context.targets.reload).not.toHaveBeenCalled()
    context.catalog.data.value = [platform('doubao'), platform('deepseek', false), CATALOG[2]!]
    await nextTick()
    kept(context)
    const { editor } = context
    editor.draft.value = setPlatformEnabled(editor.draft.value, 'deepseek', false, 'daily')
    expect(editor.dirty.value).toBe(false)
  })

  it('其他错误（含其他 409，如套餐限额）交给调用方，草稿保留', async () => {
    for (const [status, code] of [
      [400, 'FREQUENCY_INVALID'],
      [409, 'PLAN_LIMIT_EXCEEDED'],
    ] as const) {
      const context = await fail(status, code)
      expect(context.onError).toHaveBeenCalledExactlyOnceWith(context.failure)
      expect(toast.error).not.toHaveBeenCalled()
      kept(context)
    }
  })
})

describe('预估', () => {
  const estimateView = (patch: Partial<TargetsEstimate> = {}): TargetsEstimate => ({
    promptCount: 2,
    weeklyChecks: 14,
    weeklyCredits: 140,
    nextSlotAt: '2026-12-01T01:01:00Z',
    nextSlotChecks: 2,
    nextSlotCredits: 20,
    balance: 100,
    shortfall: 0,
    blockers: [],
    excludedPrompts: { total: 0, byReason: [] },
    scopeLimitedPrompts: 0,
    platforms: [],
    ...patch,
  })
  const estimate = vi.mocked(collectionApi.estimateTargets)

  it('切换品牌时丢弃上一品牌迟到的预估；不在品牌视图时不请求', async () => {
    vi.useFakeTimers()
    const { siteId, targets, editor, active } = setup()
    const pending = deferred<TargetsEstimate>()
    estimate.mockReturnValue(pending.promise)
    await vi.advanceTimersByTimeAsync(400)
    expect(estimate).toHaveBeenCalledOnce()
    expect(estimate.mock.calls[0]!.slice(0, 2)).toEqual([
      'site-a',
      {
        platforms: [
          { platformKey: 'doubao', enabled: true, frequency: 'daily' },
          { platformKey: 'deepseek', enabled: false, frequency: 'daily' },
          { platformKey: 'ernie', enabled: true, frequency: 'daily' },
        ],
      },
    ])
    siteId.value = 'site-b'
    active.value = false
    await nextTick()
    pending.resolve(estimateView())
    await nextTick()
    expect(editor.estimate.value).toBeNull()
    targets.data.value = targetsView(5)
    await vi.advanceTimersByTimeAsync(400)
    expect(estimate).toHaveBeenCalledOnce()
  })

  it('预估与草稿一致时才显示；阻断项阻止保存；保存提示直接带下一次执行时间', async () => {
    vi.useFakeTimers()
    const { editor, enable } = setup()
    // 下一轮没有到期的检测（如全部 1周1次）时同样带时间。
    estimate.mockResolvedValue(estimateView({ nextSlotChecks: 0 }))
    await vi.advanceTimersByTimeAsync(400)
    expect(editor.currentEstimate.value?.weeklyCredits).toBe(140)
    update.mockResolvedValue(targetsView(4))
    await editor.save()
    expect(vi.mocked(toast.success).mock.lastCall![0]).toMatch(/^已保存，.+起生效$/)
    expect(toast.success).not.toHaveBeenCalledWith('已保存，下一次执行起生效')

    estimate.mockResolvedValue(estimateView({ blockers: ['MONITORING_TOO_LARGE'] }))
    editor.draft.value = setAllFrequencies(editor.draft.value, 'weekly')
    enable('deepseek')
    expect(editor.currentEstimate.value).toBeNull()
    await vi.advanceTimersByTimeAsync(400)
    expect(editor.blocked.value).toBe(true)
    expect(editor.canSave.value).toBe(false)
    expect(brandSavedMessage(null)).toBe('已保存，下一次执行起生效')
  })
})
