// 管理员补采夹具的共用部分（内存，数据为虚构的测试夹具）：模型配置夹具的按模型「补采今日」与任务监控夹具的「全局补采」共用。
// 契约按后端定稿（12-23-domestic-channel-unify-api design §9.5「补采」）：每个品牌一组 result，含 platforms[] 明细，不分采集渠道。
//   - 不限次数：每个新的 Idempotency-Key 都按「当时状态」重新检查；同一个键重试时，已新排队的品牌按 replayed 返回，
//     只重新下发（没有新排队）的再检查一次（重置本身幂等）。
//   - queuedCount 新排队、requeuedCount 原任务重新下发、leasedCount 正在采集跳过、skippedForCredits 因积分不足未补采，
//     都是「提问 × 平台」组合数，等于各平台之和；管理员补采须足额，不足时该品牌整体跳过，国内与国外分开判断时为 partial。
//   - status：queued / partial / nothing_to_backfill / skipped / not_applicable。

const platform = (platformKey, counts = {}) => ({
  platformKey,
  queuedCount: 0,
  requeuedCount: 0,
  leasedCount: 0,
  skippedForCredits: 0,
  reasonCode: null,
  ...counts,
})
/** 由平台明细求和得到品牌结果；每个组合按 10 积分估算（重新下发的已预留，不再计）。 */
export function backfillResult(status, platforms = [], extra = {}) {
  const sum = (key) => platforms.reduce((total, item) => total + item[key], 0)
  const queuedCount = sum('queuedCount')
  const skippedForCredits = sum('skippedForCredits')
  return {
    status,
    queuedCount,
    requeuedCount: sum('requeuedCount'),
    leasedCount: sum('leasedCount'),
    skippedForCredits,
    estimatedCredits: (queuedCount || skippedForCredits) * 10,
    deadlineAt: queuedCount ? '2026-12-24T03:31:00Z' : null,
    reasonCode: null,
    message: null,
    replayed: false,
    platforms,
    ...extra,
  }
}
const skipped = (reasonCode, message, platforms = []) =>
  backfillResult('skipped', platforms, { reasonCode, message })
const nothing = (platforms = [], message = '本周期的组合都已采到。') =>
  backfillResult('nothing_to_backfill', platforms, { reasonCode: 'NOTHING_TO_BACKFILL', message })

/**
 * 第一次检查（虚构的品牌与团队），每项为 [团队, 品牌, 结果]：新排队 + 重新下发 + 正在采集、部分排队、只重新下发、
 * 积分不足、冻结、处理失败、无需补采、没有可补采的平台。
 */
export const FIRST_PASS = [
  [
    '示例团队甲',
    '示例品牌一',
    backfillResult(
      'queued',
      [
        platform('doubao', { queuedCount: 2, requeuedCount: 1, leasedCount: 1 }),
        platform('kimi', { queuedCount: 2 }),
        platform('ernie', { reasonCode: 'PLATFORM_UNAVAILABLE' }),
      ],
      { message: '已排入补采 4 个组合，重新下发 1 个。' },
    ),
  ],
  [
    '示例团队甲',
    '示例品牌二',
    backfillResult(
      'partial',
      [
        platform('doubao', { queuedCount: 3 }),
        platform('chatgpt', { skippedForCredits: 2, reasonCode: 'CREDIT_INSUFFICIENT' }),
      ],
      { reasonCode: 'CREDIT_INSUFFICIENT', message: '国外平台积分不足，未补采。' },
    ),
  ],
  [
    '示例团队乙',
    '示例品牌三',
    backfillResult('queued', [
      platform('qwen', { requeuedCount: 4, leasedCount: 1 }),
      platform('deepseek', { leasedCount: 2 }),
    ]),
  ],
  [
    '示例团队乙',
    '示例品牌四',
    skipped('CREDIT_INSUFFICIENT', '积分不足，未补采。', [
      platform('doubao', { skippedForCredits: 3, reasonCode: 'CREDIT_INSUFFICIENT' }),
    ]),
  ],
  ['示例团队丙', '示例品牌五', skipped('TENANT_FROZEN', '团队已冻结，未补采。')],
  [
    '示例团队丁',
    '示例品牌六',
    skipped('BACKFILL_FAILED', '处理该品牌时发生内部错误，未能确认补采结果。'),
  ],
  ['示例团队丁', '示例品牌七', nothing()],
  [
    '示例团队戊',
    '示例品牌八',
    backfillResult('not_applicable', [], { message: '品牌没有启用的平台。' }),
  ],
]

/** 品牌列表 → 逐品牌结果（固定的虚构 ID）。 */
export function backfillItems(brands, idPrefix = 'b') {
  return brands.map(([tenantName, siteName, result], index) => ({
    tenantId: `00000000-0000-0000-0000-0000000${idPrefix}${String(index + 1).padStart(4, '0')}`,
    tenantName,
    siteId: `00000000-0000-0000-0000-0000001${idPrefix}${String(index + 1).padStart(4, '0')}`,
    siteName,
    result: structuredClone(result),
  }))
}

/** 换一个新键再查一次：上次下发的任务仍开着，再次原地重新下发（不新排队）；其余结果不变。 */
export function nextPass(items) {
  return items.map((item) => {
    if (!['queued', 'partial'].includes(item.result.status))
      return { ...item, result: { ...item.result, replayed: false } }
    const platforms = item.result.platforms.map((row) => ({
      ...row,
      queuedCount: 0,
      requeuedCount: row.queuedCount + row.requeuedCount,
    }))
    const { status, reasonCode, message } = item.result
    return { ...item, result: backfillResult(status, platforms, { reasonCode, message }) }
  })
}

/** 同一个键重试：新排队过的品牌按重放返回，其余再检查一次（结果相同）。 */
export function replayPass(items) {
  return items.map((item) => ({
    ...item,
    result: { ...item.result, replayed: item.result.queuedCount > 0 },
  }))
}

/** 幂等键校验（后端 CollectionCoverageRules.RequireIdempotencyKey）：必填时缺键 400，长度不在 8–191 之间 400。 */
export function idempotencyKeyFailure(key, required) {
  const value = typeof key === 'string' ? key.trim() : ''
  if (!value)
    return required
      ? { code: 'IDEMPOTENCY_KEY_REQUIRED', message: '请求头 Idempotency-Key 必填。' }
      : null
  if (value.length < 8 || value.length > 191)
    return { code: 'INVALID_IDEMPOTENCY_KEY', message: 'Idempotency-Key 长度须为 8–191 个字符。' }
  return null
}

/**
 * 有状态的补采会话：scope 区分品牌集合（全局一份，按模型每个引擎一份）。
 * 第一次（任何键）返回 brands；之后换新键返回 nextPass(上一次)；同一个键返回 replayPass(那一次)。
 */
export function createBackfillSession(brands = FIRST_PASS, idPrefix = 'b') {
  const byKey = new Map()
  let latest = null
  return function run(key) {
    const stored = key ? byKey.get(key) : undefined
    if (stored) return { items: replayPass(stored) }
    const items = latest ? nextPass(latest) : backfillItems(brands, idPrefix)
    latest = items
    if (key) byKey.set(key, items)
    return { items }
  }
}

/** 按模型补采：同一批品牌只剩该模型一个平台，数量为各平台之和。 */
export function brandsForEngine(engine, brands = FIRST_PASS) {
  return brands.map(([tenant, site, result]) => {
    if (!result.platforms.length) return [tenant, site, result]
    const row = platform(engine, {
      queuedCount: result.queuedCount,
      requeuedCount: result.requeuedCount,
      leasedCount: result.leasedCount,
      // 只有一个平台时不会「部分排队」。
      skippedForCredits: result.status === 'skipped' ? result.skippedForCredits : 0,
    })
    const single = result.status === 'partial' ? { reasonCode: null, message: null } : {}
    const { reasonCode, message } = { ...result, ...single }
    const status = result.status === 'partial' ? 'queued' : result.status
    return [tenant, site, backfillResult(status, [row], { reasonCode, message })]
  })
}
