import { readFileSync } from 'node:fs'
import { effectScope } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import {
  adminMonitoringApi,
  GLOBAL_BACKFILL_TIMEOUT_MS,
  type GlobalBackfillToday,
} from '@/api/adminMonitoring'
import {
  MODEL_BACKFILL_TIMEOUT_MS,
  type BackfillBrand,
  type BackfillPlatformResult,
  type BackfillResult,
} from '@/api/modelVisibility'
import request, { ApiError } from '@/utils/request'
import {
  backfillCell,
  backfillReason,
  backfillSummary,
  GLOBAL_BACKFILL_DESCRIPTION,
  GLOBAL_BACKFILL_RESULT_DESCRIPTION,
  globalBackfillError,
  isUnknownOutcome,
  MODEL_BACKFILL_RESULT_DESCRIPTION,
  modelBackfillDescription,
  newBackfillKey,
} from '@/views/Admin/backfill/logic'
import {
  useGlobalBackfill,
  type GlobalBackfillDeps,
} from '@/views/Admin/Monitoring/useGlobalBackfill'

const empty: GlobalBackfillToday = { items: [] }
const platform = (
  platformKey: string,
  overrides: Partial<BackfillPlatformResult> = {},
): BackfillPlatformResult => ({
  platformKey,
  queuedCount: 0,
  requeuedCount: 0,
  leasedCount: 0,
  skippedForCredits: 0,
  reasonCode: null,
  ...overrides,
})
const result = (overrides: Partial<BackfillResult> = {}): BackfillResult => ({
  status: 'queued',
  queuedCount: 0,
  requeuedCount: 0,
  leasedCount: 0,
  skippedForCredits: 0,
  estimatedCredits: 0,
  deadlineAt: null,
  reasonCode: null,
  message: null,
  replayed: false,
  platforms: [],
  ...overrides,
})
const brand = (siteName: string, value: BackfillResult): BackfillBrand => ({
  tenantId: 't',
  tenantName: '团队',
  siteId: siteName,
  siteName,
  result: value,
})
const stats = (items: BackfillBrand[]) =>
  Object.fromEntries(backfillSummary({ items }).map((stat) => [stat.key, stat.value]))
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
    const view = { items: [brand('品牌', result())] }
    slow.resolve(view)
    expect(await running).toBe(true)
    expect(backfill.loading.value).toBe(false)
    expect(backfill.result.value).toEqual(view)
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
    slow.resolve(empty)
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

describe('补采文案', () => {
  it('确认说明：范围、重新下发、跳过正在采集、没有可用渠道的平台、业务限制与扣费口径', () => {
    for (const text of [
      '全部品牌的全部启用平台',
      '排队中、等待重试的重新下发，失败或未生成的重新排队',
      '正在采集的组合跳过；没有可用采集渠道的平台不新排队',
      '积分不足、监控暂停、团队冻结、套餐不含的模型',
      '按每日监控口径扣品牌积分，采到才扣',
      '不限次数',
    ])
      expect(GLOBAL_BACKFILL_DESCRIPTION).toContain(text)
    const model = modelBackfillDescription('文心一言')
    for (const text of ['用到「文心一言」的品牌', '只补该模型', '采到才扣', '不限次数'])
      expect(model).toContain(text)
    // 结果的品牌数不含系统 / 已删除团队，可能小于列表的 affectedBrands：确认框不引用品牌数。
    expect(model).not.toMatch(/\d+ 个品牌/)
  })
  it('所有说明都不分采集渠道', () => {
    for (const text of [
      GLOBAL_BACKFILL_DESCRIPTION,
      GLOBAL_BACKFILL_RESULT_DESCRIPTION,
      MODEL_BACKFILL_RESULT_DESCRIPTION,
      modelBackfillDescription('豆包'),
    ])
      expect(text).not.toMatch(/API|App|网页/)
  })
})

describe('补采结果', () => {
  it('原因码显示中文，未知码退回服务端说明', () => {
    expect(backfillReason(result({ reasonCode: 'TENANT_FROZEN' }))).toBe('团队已冻结')
    expect(backfillReason(result({ reasonCode: 'PLATFORM_UNAVAILABLE' }))).toBe(
      '没有可用的采集渠道',
    )
    expect(backfillReason(result({ reasonCode: 'SITE_ARCHIVED', message: '品牌已归档。' }))).toBe(
      '品牌已归档。',
    )
    expect(backfillReason(result({ reasonCode: 'toString', message: '原文' }))).toBe('原文')
  })
  it('已排队：合计与逐平台明细；只重新下发时单独说明；没有可用渠道的平台写明原因', () => {
    expect(
      backfillCell(
        result({
          queuedCount: 4,
          requeuedCount: '1',
          leasedCount: 1,
          estimatedCredits: 40,
          message: '服务端说明',
          platforms: [
            platform('doubao', { queuedCount: 2, requeuedCount: 1, leasedCount: 1 }),
            platform('kimi', { queuedCount: '2' }),
            platform('ernie', { reasonCode: 'PLATFORM_UNAVAILABLE' }),
            platform('deepseek', { reasonCode: 'NOTHING_TO_BACKFILL' }),
          ],
        }),
      ),
    ).toEqual({
      label: '已排队',
      tone: 'good',
      detail: '新排队 4 · 重新下发 1 · 正在采集 1 · 预计 40 积分',
      platforms: '豆包 3（正在采集 1） · Kimi 2 · 文心一言（没有可用的采集渠道）',
      title: '服务端说明',
    })
    expect(
      backfillCell(
        result({ requeuedCount: 4, platforms: [platform('kimi', { requeuedCount: 4 })] }),
      ),
    ).toMatchObject({ label: '已重新下发', detail: '重新下发 4', platforms: 'Kimi 4' })
  })
  it('部分已排队：警示样式，写明哪个平台积分不足；不是积分原因时写明原因', () => {
    expect(
      backfillCell(
        result({
          status: 'partial',
          queuedCount: 3,
          skippedForCredits: 2,
          estimatedCredits: 30,
          reasonCode: 'CREDIT_INSUFFICIENT',
          platforms: [
            platform('doubao', { queuedCount: 3 }),
            platform('kimi', { skippedForCredits: 2, reasonCode: 'CREDIT_INSUFFICIENT' }),
          ],
        }),
      ),
    ).toMatchObject({
      label: '部分已排队',
      tone: 'warn',
      detail: '新排队 3 · 积分不足 2 · 预计 30 积分',
      platforms: '豆包 3 · Kimi 2（积分不足）',
    })
    expect(
      backfillCell(
        result({ status: 'partial', queuedCount: 1, reasonCode: 'SCHEDULED_SLOT_PENDING' }),
      ).detail,
    ).toBe('新排队 1 · 定时采集进行中')
  })
  it('重试返回用中性样式并写明没有重复下发', () => {
    expect(backfillCell(result({ queuedCount: 3, replayed: true }))).toMatchObject({
      label: '已排队',
      tone: 'neutral',
      detail: '新排队 3 · 重试返回，未重复下发',
    })
  })
  it('积分不足、处理失败、跳过、无需补采与没有可补采的平台', () => {
    expect(
      backfillCell(
        result({
          status: 'skipped',
          reasonCode: 'CREDIT_INSUFFICIENT',
          skippedForCredits: 4,
          estimatedCredits: '40.5',
        }),
      ),
    ).toMatchObject({ label: '积分不足', tone: 'warn', detail: '预计需 40.5 积分 · 未补采' })
    expect(
      backfillCell(result({ status: 'skipped', reasonCode: 'BACKFILL_FAILED' })),
    ).toMatchObject({ label: '处理失败', tone: 'bad' })
    expect(backfillCell(result({ status: 'skipped', reasonCode: 'TENANT_FROZEN' }))).toMatchObject({
      label: '未补采',
      tone: 'neutral',
      detail: '团队已冻结',
    })
    const nothing = { status: 'nothing_to_backfill', reasonCode: 'NOTHING_TO_BACKFILL' } as const
    expect(backfillCell(result(nothing))).toMatchObject({
      label: '无需补采',
      detail: '本周期已采到或还没到定时采集时间',
    })
    expect(backfillCell(result({ ...nothing, leasedCount: 2 })).detail).toBe('正在采集 2')
    expect(
      backfillCell(result({ status: 'not_applicable', message: '品牌没有启用的平台。' })),
    ).toEqual({ label: '—', tone: null, detail: '', platforms: '', title: '品牌没有启用的平台。' })
  })
  it('汇总按品牌或组合计数：积分不足的品牌不重复算进其他跳过，重试返回不算新排队', () => {
    const items = [
      brand('一', result({ queuedCount: 2, requeuedCount: 1, leasedCount: '3' })),
      brand('二', result({ status: 'partial', queuedCount: 1, skippedForCredits: 4 })),
      brand(
        '三',
        result({ status: 'skipped', reasonCode: 'CREDIT_INSUFFICIENT', skippedForCredits: 5 }),
      ),
      brand('四', result({ status: 'skipped', reasonCode: 'TENANT_FROZEN' })),
      brand('五', result({ status: 'nothing_to_backfill' })),
      brand('六', result({ status: 'not_applicable' })),
    ]
    expect(backfillSummary({ items })).toEqual([
      { key: 'brands', label: '检查品牌', unit: '', value: '6' },
      { key: 'queued', label: '新排队', unit: '组合', value: '3', tone: 'good' },
      { key: 'requeued', label: '重新下发', unit: '组合', value: '1', tone: 'good' },
      { key: 'leased', label: '正在采集', unit: '组合', value: '3' },
      { key: 'creditInsufficient', label: '积分不足', unit: '组合', value: '9', tone: 'warn' },
      { key: 'skipped', label: '其他跳过', unit: '品牌', value: '2' },
    ])
    expect(stats([brand('一', result({ queuedCount: 2, replayed: true }))])).toMatchObject({
      brands: '1',
      queued: '0',
      replayed: '1',
    })
    expect(stats([])).toMatchObject({ brands: '0', queued: '0', skipped: '0' })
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
    const first = call('key-aaaaaaaa').body.items
    expect(stats(first)).toEqual({
      brands: '8',
      queued: '7',
      requeued: '5',
      leased: '4',
      creditInsufficient: '5',
      skipped: '3',
    })
    const cell = (site: string) =>
      backfillCell(first.find((item) => item.siteName === site)!.result)
    expect(cell('示例品牌一').platforms).toBe(
      '豆包 3（正在采集 1） · Kimi 2 · 文心一言（没有可用的采集渠道）',
    )
    expect(cell('示例品牌二')).toMatchObject({
      label: '部分已排队',
      platforms: '豆包 3 · ChatGPT 2（积分不足）',
    })
    // 同一个键：新排队过的品牌按重放返回，不再计入新排队。
    expect(stats(call('key-aaaaaaaa').body.items)).toMatchObject({ queued: '0', replayed: '2' })
    // 换新键：上次排队的任务还开着，只重新下发。
    expect(stats(call('key-bbbbbbbb').body.items)).toMatchObject({ queued: '0', requeued: '12' })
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
