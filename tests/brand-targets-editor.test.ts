import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import { collectionApi } from '@/api/collection'
import type { Schema } from '@/types'
import { ApiError } from '@/utils/request'
import { setCellFrequency } from '@/views/Team/monitoringMatrix'
import { brandSavedMessage, useBrandTargetsEditor } from '@/views/Team/useBrandTargetsEditor'

vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/api/collection', () => ({
  collectionApi: { updateTargets: vi.fn(), estimateTargets: vi.fn() },
}))
vi.mock('@/composables/usePlanLimit', () => ({
  usePlanLimit: () => ({ notify: () => false, message: () => null }),
}))

type SiteTargets = Schema<'SiteTargetsView'>

const targetsView = (configVersion: number): SiteTargets =>
  ({ configVersion, followsTeamDefault: false, items: [] }) as unknown as SiteTargets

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
})

function setup() {
  const siteId = ref('site-a')
  const targets = {
    data: shallowRef<SiteTargets | undefined>(targetsView(3)),
    error: ref(''),
    reload: vi.fn(),
  }
  const catalog = {
    data: shallowRef<Schema<'CollectionTargetView'>[] | undefined>([]),
    error: ref(''),
    reload: vi.fn(),
  }
  const onSaved = vi.fn()
  const onError = vi.fn()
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
      onError,
    }),
  )!
  return { siteId, targets, catalog, editor, active, onSaved, onError }
}

const doubaoApi: Schema<'CollectionTargetView'> = {
  provider: 'doubao_api',
  engine: 'doubao',
  displayName: '豆包',
  captureMode: 'api',
  country: 'CN',
  locale: 'zh-CN',
  availability: 'available',
  enabled: true,
  targetId: null,
  monitoringEligible: true,
  answerCapability: 'supported',
  citationCapability: 'conditional',
  searchQueryCapability: 'conditional',
  evidenceClass: 'api_response',
  answerMode: 'fast',
  supportedAnswerModes: ['fast', 'deep'],
  defaultAnswerMode: 'deep',
  frequency: 'daily',
  targetKey: 'doubao-api-key',
}
const doubaoApp: Schema<'CollectionTargetView'> = {
  ...doubaoApi,
  provider: 'app_collector',
  channel: 'app',
  captureMode: 'app',
  defaultAnswerMode: 'fast',
  supportedAnswerModes: ['fast'],
  fixedFrequency: null,
  frequency: 'weekly',
  targetKey: 'doubao-app-key',
}

describe('品牌监控编辑器保存：迟到响应', () => {
  it('同一品牌：回写目标并提示，返回 true', async () => {
    const { targets, editor, onSaved } = setup()
    const saved = targetsView(4)
    vi.mocked(collectionApi.updateTargets).mockResolvedValue(saved)
    expect(await editor.save()).toBe(true)
    expect(vi.mocked(collectionApi.updateTargets).mock.calls[0]![0]).toBe('site-a')
    expect(vi.mocked(collectionApi.updateTargets).mock.calls[0]![1]).toMatchObject({
      expectedVersion: 3,
      scope: 'monitoring',
    })
    expect(targets.data.value).toBe(saved)
    expect(toast.success).toHaveBeenCalledWith('已保存，下一次执行起生效')
    expect(onSaved).toHaveBeenCalledWith(saved)
    expect(editor.saving.value).toBe(false)
  })

  it('品牌只修改 API 频率时，保留已启用的同平台 App 目标；保存后草稿不再有修改', async () => {
    const { targets, catalog, editor } = setup()
    catalog.data.value = [doubaoApi, doubaoApp]
    targets.data.value = { ...targetsView(3), items: [doubaoApi, doubaoApp] }
    await nextTick()
    expect(editor.dirty.value).toBe(false)
    editor.draft.value = setCellFrequency(
      editor.draft.value,
      'api:doubao',
      'fast',
      'every_three_days',
    )
    expect(editor.dirty.value).toBe(true)
    expect(editor.canSave.value).toBe(true)
    const save = vi.mocked(collectionApi.updateTargets).mockResolvedValue({
      ...targetsView(4),
      items: [{ ...doubaoApi, frequency: 'every_three_days' }, doubaoApp],
    })
    await editor.save()
    expect(save.mock.lastCall?.[1].targets).toEqual([
      {
        provider: 'doubao_api',
        engine: 'doubao',
        captureMode: 'api',
        country: 'CN',
        locale: 'zh-CN',
        answerMode: 'fast',
        frequency: 'every_three_days',
        enabled: true,
      },
      {
        provider: 'app_collector',
        engine: 'doubao',
        captureMode: 'app',
        country: 'CN',
        locale: 'zh-CN',
        answerMode: 'fast',
        frequency: 'weekly',
        enabled: true,
      },
    ])
    await nextTick()
    expect(editor.dirty.value).toBe(false)
    expect(editor.draft.value[0]!.cells.fast.frequency).toBe('every_three_days')
  })

  it('取消恢复为已保存配置；目录同内容重载保留未保存的修改', async () => {
    const { targets, catalog, editor } = setup()
    catalog.data.value = [doubaoApi]
    targets.data.value = { ...targetsView(3), items: [doubaoApi] }
    await nextTick()
    const generation = editor.generation.value
    editor.draft.value = setCellFrequency(editor.draft.value, 'api:doubao', 'fast', 'weekly')
    catalog.data.value = [{ ...doubaoApi }]
    await nextTick()
    expect(editor.dirty.value).toBe(true)
    editor.reset()
    expect(editor.dirty.value).toBe(false)
    expect(editor.generation.value).toBe(generation + 1)
  })

  it('冲突重载期间不能从不完整的目录写回配置', async () => {
    const { catalog, editor } = setup()
    catalog.data.value = undefined
    expect(editor.loading.value).toBe(true)
    expect(await editor.save()).toBe(false)
    expect(collectionApi.updateTargets).not.toHaveBeenCalled()
    catalog.data.value = []
    expect(editor.loading.value).toBe(false)
  })

  it('409 版本冲突：提示已加载最新配置，重载目标与目录并通知调用方', async () => {
    const { targets, catalog } = setup()
    const onConflict = vi.fn()
    const scope = effectScope()
    scopes.push(scope)
    const withConflict = scope.run(() =>
      useBrandTargetsEditor({
        siteId: () => 'site-a',
        targets,
        catalog,
        canEdit: () => true,
        active: () => true,
        onConflict,
        onError: vi.fn(),
      }),
    )!
    vi.mocked(collectionApi.updateTargets).mockRejectedValueOnce(
      new ApiError('conflict', 409, 'CONFIG_VERSION_CONFLICT'),
    )
    expect(await withConflict.save()).toBe(false)
    expect(toast.error).toHaveBeenCalledWith('配置已被他人修改，已加载最新配置')
    expect(targets.reload).toHaveBeenCalled()
    expect(catalog.reload).toHaveBeenCalled()
    expect(onConflict).toHaveBeenCalledOnce()
  })

  it('保存期间品牌已切换：成功响应不回写新品牌、不提示', async () => {
    const { siteId, targets, editor, onSaved } = setup()
    const pending = deferred<SiteTargets>()
    vi.mocked(collectionApi.updateTargets).mockReturnValue(pending.promise)
    const saving = editor.save()
    siteId.value = 'site-b'
    await nextTick()
    const current = targetsView(9)
    targets.data.value = current
    pending.resolve(targetsView(4))
    expect(await saving).toBe(false)
    expect(targets.data.value).toBe(current)
    expect(toast.success).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(editor.saving.value).toBe(false)
  })

  it('保存期间品牌已切换：失败响应不提示、不触发重载', async () => {
    const { siteId, targets, editor, onError } = setup()
    const pending = deferred<SiteTargets>()
    vi.mocked(collectionApi.updateTargets).mockReturnValue(pending.promise)
    const saving = editor.save()
    siteId.value = 'site-b'
    pending.reject(new Error('网络错误'))
    await saving
    expect(onError).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(targets.reload).not.toHaveBeenCalled()
    expect(editor.saving.value).toBe(false)
  })

  it('400 TARGET_NOT_ALLOWED：提示中文说明，不交给调用方显示后端原文；其他错误照旧交给 onError', async () => {
    const { editor, onError } = setup()
    vi.mocked(collectionApi.updateTargets).mockRejectedValueOnce(
      new ApiError('Target is not allowed.', 400, 'TARGET_NOT_ALLOWED'),
    )
    await editor.save()
    expect(toast.error).toHaveBeenCalledWith('该平台的 App 或网页入口当前不可用，请取消后重试')
    expect(onError).not.toHaveBeenCalled()
    const other = new ApiError('frequency invalid', 400, 'FREQUENCY_INVALID')
    vi.mocked(collectionApi.updateTargets).mockRejectedValueOnce(other)
    await editor.save()
    expect(onError).toHaveBeenCalledWith(other)
  })
})

describe('品牌监控编辑器预估', () => {
  afterEach(() => {
    vi.useRealTimers()
  })
  const estimateView = (nextSlotAt: string) =>
    ({
      balance: 100,
      blockers: [],
      cells: [],
      channels: null,
      nextSlotAt,
      nextSlotChecks: 2,
      nextSlotCredits: 20,
      nextSlotKind: 'main',
      promptCount: 2,
      sampleCount: 1,
      shortfall: 0,
      unitPrice: 10,
      weeklyChecks: 14,
      weeklyCredits: 140,
    }) as unknown as Schema<'MonitoringTargetsEstimateView'>

  it('切换品牌时丢弃上一品牌迟到的预估；不在品牌视图时不请求', async () => {
    vi.useFakeTimers()
    const { siteId, targets, catalog, editor, active } = setup()
    catalog.data.value = [doubaoApi]
    targets.data.value = { ...targetsView(3), items: [doubaoApi] }
    const pending = deferred<Schema<'MonitoringTargetsEstimateView'>>()
    const estimate = vi.mocked(collectionApi.estimateTargets).mockReturnValue(pending.promise)
    await nextTick()
    await vi.advanceTimersByTimeAsync(400)
    expect(estimate).toHaveBeenCalledOnce()
    expect(estimate.mock.calls[0]![0]).toBe('site-a')
    siteId.value = 'site-b'
    await nextTick()
    pending.resolve(estimateView('2026-12-01T01:01:00Z'))
    await Promise.resolve()
    await nextTick()
    expect(editor.estimate.value).toBeNull()
    expect(editor.currentEstimate.value).toBeNull()

    active.value = false
    targets.data.value = { ...targetsView(5), items: [doubaoApi] }
    await nextTick()
    await vi.advanceTimersByTimeAsync(400)
    expect(estimate).toHaveBeenCalledOnce()
  })

  it('预估与草稿一致时才显示；保存提示带下一次执行时间', async () => {
    vi.useFakeTimers()
    const { targets, catalog, editor } = setup()
    catalog.data.value = [doubaoApi]
    targets.data.value = { ...targetsView(3), items: [doubaoApi] }
    vi.mocked(collectionApi.estimateTargets).mockResolvedValue(estimateView('2026-12-01T01:01:00Z'))
    await nextTick()
    await vi.advanceTimersByTimeAsync(400)
    expect(editor.currentEstimate.value?.weeklyCredits).toBe(140)
    editor.draft.value = setCellFrequency(editor.draft.value, 'api:doubao', 'fast', 'weekly')
    expect(editor.currentEstimate.value).toBeNull()
    expect(brandSavedMessage('2026-12-01T01:01:00Z')).toMatch(/^已保存，.+起生效$/)
    expect(brandSavedMessage(null)).toBe('已保存，下一次执行起生效')
  })
})
