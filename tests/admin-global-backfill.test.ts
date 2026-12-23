import { readFileSync } from 'node:fs'
import { effectScope } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import {
  adminMonitoringApi,
  GLOBAL_BACKFILL_TIMEOUT_MS,
  type GlobalBackfillToday,
} from '@/api/adminMonitoring'
import { MODEL_BACKFILL_TIMEOUT_MS } from '@/api/modelVisibility'
import request, { ApiError } from '@/utils/request'
import {
  backfillCell,
  backfillSummary,
  GLOBAL_BACKFILL_DESCRIPTION,
  globalBackfillError,
  isUnknownOutcome,
  newBackfillKey,
} from '@/views/Admin/backfill/logic'
import {
  useGlobalBackfill,
  type GlobalBackfillDeps,
} from '@/views/Admin/Monitoring/useGlobalBackfill'

const empty: GlobalBackfillToday = {
  brandCount: 0,
  apiStarted: 0,
  appQueued: 0,
  appRequeued: 0,
  leased: 0,
  creditInsufficient: 0,
  skipped: 0,
  replayed: 0,
  items: [],
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}
function setup(deps: GlobalBackfillDeps) {
  const scope = effectScope()
  const backfill = scope.run(() => useGlobalBackfill(deps))!
  return { backfill, scope }
}

describe('全局补采接口', () => {
  it('POST /admin/monitoring/backfill-today：总是带 JSON 对象、带 Idempotency-Key、长超时', async () => {
    const post = vi.spyOn(request, 'post').mockResolvedValue(empty)
    try {
      const controller = new AbortController()
      await adminMonitoringApi.backfillToday(
        'admin-global-backfill:key-1',
        undefined,
        controller.signal,
      )
      expect(post).toHaveBeenCalledWith(
        '/admin/monitoring/backfill-today',
        {},
        {
          signal: controller.signal,
          timeout: GLOBAL_BACKFILL_TIMEOUT_MS,
          headers: { 'Idempotency-Key': 'admin-global-backfill:key-1' },
        },
      )
      await adminMonitoringApi.backfillToday('admin-global-backfill:key-2', '采集端恢复后补采')
      expect(post).toHaveBeenLastCalledWith(
        '/admin/monitoring/backfill-today',
        { reason: '采集端恢复后补采' },
        expect.objectContaining({
          headers: { 'Idempotency-Key': 'admin-global-backfill:key-2' },
        }),
      )
    } finally {
      post.mockRestore()
    }
    // 与按模型「补采今日」同一个长超时（逐个品牌同步处理，远超默认 30 秒）。
    expect(GLOBAL_BACKFILL_TIMEOUT_MS).toBe(MODEL_BACKFILL_TIMEOUT_MS)
    expect(GLOBAL_BACKFILL_TIMEOUT_MS).toBeGreaterThan(30_000)
  })
  it('幂等键符合后端 8–191 个字符，每次生成都不同', () => {
    const first = newBackfillKey('global')
    const second = newBackfillKey('global')
    expect(first).toMatch(/^admin-global-backfill:/)
    expect(first.length).toBeGreaterThanOrEqual(8)
    expect(first.length).toBeLessThanOrEqual(191)
    expect(first).not.toBe(second)
    expect(newBackfillKey('model')).toMatch(/^admin-model-backfill:/)
  })
})

describe('全局补采流程', () => {
  it('确认后用新键发起，请求中不可关闭、不可重复发起；成功后显示结果，关闭后清空', async () => {
    const slow = deferred<GlobalBackfillToday>()
    const run = vi.fn<NonNullable<GlobalBackfillDeps['run']>>().mockReturnValueOnce(slow.promise)
    let index = 0
    const { backfill, scope } = setup({ run, newKey: () => `key-0000000${++index}` })
    backfill.request()
    expect(backfill.confirming.value).toBe(true)
    const running = backfill.start()
    expect(backfill.confirming.value).toBe(false)
    expect(run).toHaveBeenCalledWith('key-00000001', expect.any(AbortSignal))
    expect(backfill.open.value).toBe(true)
    expect(backfill.loading.value).toBe(true)
    // 请求中：不能再打开确认框、不能再发起、不能关闭。
    backfill.request()
    expect(backfill.confirming.value).toBe(false)
    expect(await backfill.start()).toBe(false)
    expect(await backfill.retry()).toBe(false)
    backfill.close()
    expect(backfill.open.value).toBe(true)
    expect(run).toHaveBeenCalledTimes(1)
    slow.resolve({ ...empty, brandCount: 3 })
    expect(await running).toBe(true)
    expect(backfill.loading.value).toBe(false)
    expect(backfill.result.value?.brandCount).toBe(3)
    backfill.close()
    expect(backfill.open.value).toBe(false)
    expect(backfill.result.value).toBeNull()
    scope.stop()
  })
  it('超时后「重试」沿用同一个键；关闭后再点是新的一次点击、新键', async () => {
    const run = vi
      .fn<NonNullable<GlobalBackfillDeps['run']>>()
      .mockRejectedValueOnce(new ApiError('请求超时，请稍后重试。', 0, 'HTTP_0'))
      .mockResolvedValue(empty)
    let index = 0
    const { backfill, scope } = setup({ run, newKey: () => `key-0000000${++index}` })
    expect(await backfill.start()).toBe(false)
    expect(backfill.error.value).toContain('沿用同一次请求')
    expect(backfill.error.value).toContain('不会重复下发')
    expect(await backfill.retry()).toBe(true)
    expect(run.mock.calls.map((call) => call[0])).toEqual(['key-00000001', 'key-00000001'])
    expect(backfill.error.value).toBe('')
    backfill.close()
    expect(await backfill.start()).toBe(true)
    expect(run.mock.calls.at(-1)![0]).toBe('key-00000002')
    scope.stop()
  })
  it('卸载时取消进行中的请求，迟到的结果不写入', async () => {
    const slow = deferred<GlobalBackfillToday>()
    let signal: AbortSignal | undefined
    const { backfill, scope } = setup({
      run: (_key, current) => {
        signal = current
        return slow.promise
      },
      newKey: () => 'key-00000001',
    })
    const running = backfill.start()
    scope.stop()
    expect(signal?.aborted).toBe(true)
    slow.resolve({ ...empty, brandCount: 9 })
    expect(await running).toBe(false)
    expect(backfill.result.value).toBeNull()
  })
  it('错误只显示固定提示，不显示服务端原文', () => {
    expect(globalBackfillError(new ApiError('raw', 403, 'ADMIN_REQUIRED'))).toBe(
      '当前账号没有系统管理员权限。',
    )
    expect(globalBackfillError(new ApiError('raw', 401, 'HTTP_401'))).toContain('登录已过期')
    expect(globalBackfillError(new ApiError('raw', 400, 'INVALID_IDEMPOTENCY_KEY'))).toContain(
      '重新补采',
    )
    expect(globalBackfillError(new ApiError('raw', 400, 'INVALID_REASON'))).toContain('500')
    for (const failure of [
      new ApiError('raw', 0, 'HTTP_0'),
      new ApiError('raw', 502, 'HTTP_502'),
    ]) {
      expect(isUnknownOutcome(failure)).toBe(true)
      expect(globalBackfillError(failure)).toContain('不会重复下发')
      expect(globalBackfillError(failure)).not.toContain('raw')
    }
    expect(isUnknownOutcome(new ApiError('raw', 400, 'X'))).toBe(false)
    expect(globalBackfillError(new ApiError('raw', 400, 'SOMETHING_NEW'))).toBe(
      '补采请求未被接受，请稍后重试。',
    )
    expect(globalBackfillError(new Error('raw'))).toBe('请求失败，请重试。')
  })
})

describe('全局补采文案', () => {
  it('确认说明：范围、重新下发、跳过正在采集、暂停平台排队、业务限制与扣费口径', () => {
    for (const text of [
      '全部品牌的全部启用平台',
      '排队中、等待重试、失败或未生成的都会补',
      '设备正在采集的组合跳过',
      '平台暂停时照常排队，恢复后才会采集',
      '积分不足、监控暂停、团队冻结、套餐不含的模型',
      '按每日监控口径扣品牌积分，采到才扣',
      '不限次数',
      'API、App 与网页渠道',
      '网页端只把从未发出的任务原地重新下发，可能已发出但未采到的组合新建任务再问一次',
    ])
      expect(GLOBAL_BACKFILL_DESCRIPTION).toContain(text)
  })
})

describe('夹具镜像全局补采', () => {
  it('权限先于校验；缺键 / 键长度不符 / 原因超长 400；新键只补当时还缺的，同一个键按重放返回', async () => {
    const { handleAdminMonitoring } = await import('./admin-monitoring-fixture.mjs')
    type Reply = GlobalBackfillToday & { error?: { code: string } }
    const call = (key?: string, isAdmin = true, body: unknown = {}) =>
      handleAdminMonitoring<Reply>('POST', '/admin/monitoring/backfill-today', null, {
        isAdmin,
        idempotencyKey: key,
        body,
      })!
    expect(call(undefined, false).status).toBe(403)
    expect(call(undefined).body.error?.code).toBe('IDEMPOTENCY_KEY_REQUIRED')
    expect(call('short').body.error?.code).toBe('INVALID_IDEMPOTENCY_KEY')
    expect(call('key-aaaaaaaa', true, { reason: 'x'.repeat(501) }).body.error?.code).toBe(
      'INVALID_REASON',
    )
    const first: GlobalBackfillToday = call('key-aaaaaaaa').body
    expect(first).toMatchObject({
      brandCount: 8,
      apiStarted: 1,
      appQueued: 2,
      appRequeued: 7,
      webQueued: 2,
      webRequeued: 1,
      leased: 5,
      creditInsufficient: 3,
      replayed: 0,
    })
    // 结果单元格：重新下发、正在采集中、暂停平台。
    const brand = first.items.find((item) => item.siteName === '示例品牌三')!
    expect(backfillCell(brand.app)).toMatchObject({
      label: '已重新下发',
      detail: '重新下发 4 个 · 正在采集中 1 个',
      note: '平台暂停中：Kimi，恢复后才会采集',
    })
    expect(backfillCell(brand.api)).toMatchObject({ label: '无需补采', detail: '正在采集中 2 个' })
    expect(backfillCell(brand.web, 'web')).toMatchObject({
      label: '无需补采',
      detail: '正在采集中 1 个',
    })
    // 网页端：新排队 + 重新下发、积分不足、没有网页端目标（不适用）、只有网页端缺（如文心）。
    const web = (site: string) =>
      backfillCell(first.items.find((item) => item.siteName === site)!.web, 'web')
    expect(web('示例品牌一')).toMatchObject({
      label: '已排队',
      detail: '新排队 2 个组合 · 重新下发 1 个 · 预计 20 积分',
    })
    expect(web('示例品牌二')).toMatchObject({
      label: '积分不足',
      detail: '预计需 30 积分 · 未补采',
    })
    expect(web('示例品牌四')).toMatchObject({ label: '—', tone: null, detail: '' })
    expect(web('示例品牌七')).toMatchObject({
      label: '已排队',
      detail: '新排队 1 个组合 · 预计 10 积分',
    })
    expect(backfillSummary(first).map((stat) => stat.key)).toEqual([
      'brandCount',
      'apiStarted',
      'appQueued',
      'appRequeued',
      'webQueued',
      'webRequeued',
      'leased',
      'creditInsufficient',
      'skipped',
    ])

    const replay = call('key-aaaaaaaa').body
    expect(replay).toMatchObject({ apiStarted: 0, appQueued: 0, webQueued: 0, replayed: 5 })
    const next = call('key-bbbbbbbb').body
    expect(next).toMatchObject({
      apiStarted: 0,
      appQueued: 0,
      webQueued: 0,
      webRequeued: 4,
      replayed: 0,
    })
    expect(Number(next.leased)).toBeGreaterThan(Number(first.leased))
  })
})

describe('任务监控页入口', () => {
  const page = readFileSync(
    new URL('../src/views/Admin/Monitoring/index.vue', import.meta.url),
    'utf8',
  )
  it('「全局补采」按钮先确认，再打开结果弹窗；重试走同一次点击', () => {
    expect(page).toMatch(/<Button[\s\S]*?@click="backfill\.request"[\s\S]*?'全局补采'/)
    expect(page).toMatch(
      /<ConfirmDialog\s+v-if="backfill\.confirming\.value"[\s\S]*?:description="GLOBAL_BACKFILL_DESCRIPTION"[\s\S]*?@confirm="backfill\.start"/,
    )
    expect(page).toMatch(
      /<BackfillResultDialog\s+v-if="backfill\.open\.value"[\s\S]*?@retry="backfill\.retry"/,
    )
  })
})
