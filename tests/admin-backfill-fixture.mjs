// 管理员补采夹具的共用部分（内存，数据为虚构的测试夹具）：模型配置夹具的按模型「补采今日」与任务监控夹具的「全局补采」共用。
// 契约按 Jogeoai.Api 的 ModelBackfillTodayModels.cs / GlobalBackfillTodayModels.cs（2026-12-17）复刻：
//   - 不限次数：每个新的 Idempotency-Key 都按「当时状态」重新检查；同一个键重试时，API 已发起的运行与 App 已插入的补采时隙
//     按 replayed 返回，只重新下发（没有插入时隙）的 App 部分会再检查一次（重置本身幂等）。
//   - App 渠道结果带 requeuedCount（本周期还开着的任务原地重新下发）、leasedCount（设备正在采，跳过）、
//     pausedPlatforms（暂停的平台照常下发，恢复后才会采集）；只重新下发时 status 仍为 queued、pairCount 为 0。
//   - API 渠道 leasedCount 为今天已有排队或进行中检测的组合数。
//   - 2026-12-21 起逐品牌多一个网页端渠道 web（结构同 App）：品牌没有网页端目标或「网页采集」关闭时不适用；
//     只有从未发出的任务原地重新下发，可能已发出但未采到的组合新建任务再问一次（夹具不区分，按 App 同样处理）。
//   - 汇总：apiStarted / appQueued / webQueued 为本次新建的运行 / 时隙数（不含重放），appRequeued / webRequeued 按渠道、
//     leased 为三个渠道组合数之和，creditInsufficient、skipped、replayed 按「品牌 × 渠道」计（三个渠道合计），渠道不适用的不计。

export const channelResult = (status, reasonCode, message, extra = {}) => ({
  status,
  reasonCode,
  message,
  pairCount: 0,
  estimatedCredits: 0,
  replayed: false,
  requeuedCount: 0,
  leasedCount: 0,
  pausedPlatforms: [],
  ...extra,
})
const notApplicable = (message, reasonCode = null) =>
  channelResult('notApplicable', reasonCode, message)
const skipped = (code, message, extra) => channelResult('skipped', code, message, extra)
const nothing = (message, extra) =>
  channelResult('nothingToBackfill', 'NOTHING_TO_BACKFILL', message, extra)

/**
 * 第一次检查（虚构的品牌与团队）：覆盖发起、新排队 + 重新下发、只重新下发、暂停平台、正在采集中、积分不足、冻结、暂停监控、
 * 渠道未开放、处理失败；每项为 [团队, 品牌, API, App, 网页端]。
 */
export const FIRST_PASS = [
  [
    '示例团队甲',
    '示例品牌一',
    channelResult('started', null, '已发起补采：6 个组合；1 个组合正在采集中。', {
      pairCount: 6,
      estimatedCredits: 60,
      leasedCount: 1,
    }),
    channelResult('queued', null, '已排入补采 2 个组合，重新下发 3 个。', {
      pairCount: 2,
      estimatedCredits: 24,
      requeuedCount: 3,
    }),
    channelResult('queued', null, '已排入网页端补采 2 个组合，重新下发 1 个。', {
      pairCount: 2,
      estimatedCredits: 20,
      requeuedCount: 1,
    }),
  ],
  [
    '示例团队甲',
    '示例品牌二',
    skipped('CREDIT_INSUFFICIENT', '积分不足，未补采。', { pairCount: 4, estimatedCredits: 40 }),
    skipped('CREDIT_INSUFFICIENT', '积分不足，未补采。', { pairCount: 2, estimatedCredits: 24 }),
    skipped('CREDIT_INSUFFICIENT', '余额不足，未补采：本次需要 30 积分，当前可用 4 积分。', {
      pairCount: 3,
      estimatedCredits: 30,
    }),
  ],
  [
    '示例团队乙',
    '示例品牌三',
    nothing('2 个组合正在采集中。', { leasedCount: 2 }),
    channelResult('queued', null, '重新下发 4 个组合；1 个组合正在采集中。', {
      requeuedCount: 4,
      leasedCount: 1,
      pausedPlatforms: ['kimi'],
    }),
    nothing('1 个组合正在采集中。', { leasedCount: 1 }),
  ],
  [
    '示例团队乙',
    '示例品牌四',
    notApplicable('品牌没有 API 监控目标。'),
    channelResult('queued', null, '已排入补采 3 个组合。', {
      pairCount: 3,
      estimatedCredits: 36,
      pausedPlatforms: ['doubao', 'qwen'],
    }),
    notApplicable('品牌没有网页端监控目标。'),
  ],
  [
    '示例团队丙',
    '示例品牌五',
    skipped('TENANT_FROZEN', '团队已冻结，未补采。'),
    skipped('TENANT_FROZEN', '团队已冻结，未补采。'),
    skipped('TENANT_FROZEN', '团队已冻结，未补采。'),
  ],
  [
    '示例团队丁',
    '示例品牌六',
    skipped('MONITORING_PAUSED', '监控已暂停，未补采。'),
    notApplicable('团队未开放 App 渠道。', 'APP_CHANNEL_NOT_OPEN'),
    skipped('MONITORING_PAUSED', '品牌监控已暂停，未补采。'),
  ],
  [
    '示例团队丁',
    '示例品牌七',
    skipped('BACKFILL_FAILED', '处理该品牌时发生内部错误，未能确认补采结果。'),
    nothing('本周期的组合都已采到。'),
    // 只有网页端缺：如文心（App 渠道没有文心）。
    channelResult('queued', null, '已排入网页端补采 1 个组合。', {
      pairCount: 1,
      estimatedCredits: 10,
    }),
  ],
  [
    '示例团队戊',
    '示例品牌八',
    skipped('SITE_ARCHIVED', '品牌已归档，未补采。'),
    nothing('本周期的组合都已采到。'),
    skipped('SITE_ARCHIVED', '品牌已归档，未补采。'),
  ],
]

/** 品牌列表 → 逐品牌结果（固定的虚构 ID）。 */
export function backfillItems(brands, idPrefix = 'b') {
  return brands.map(([tenantName, siteName, api, app, web], index) => ({
    tenantId: `00000000-0000-0000-0000-0000000${idPrefix}${String(index + 1).padStart(4, '0')}`,
    tenantName,
    siteId: `00000000-0000-0000-0000-0000001${idPrefix}${String(index + 1).padStart(4, '0')}`,
    siteName,
    api: structuredClone(api),
    app: structuredClone(app),
    web: structuredClone(web ?? notApplicable('品牌没有网页端监控目标。')),
  }))
}

/** 上次下发的 App / 网页端任务仍开着（还没发出）：再次原地重新下发，不新排队。 */
function requeueAgain(result) {
  if (result.status !== 'queued') return { ...result, replayed: false }
  const open = Number(result.pairCount) + Number(result.requeuedCount)
  return channelResult('queued', null, `重新下发 ${open} 个组合。`, {
    requeuedCount: open,
    leasedCount: result.leasedCount,
    pausedPlatforms: result.pausedPlatforms,
  })
}

/**
 * 换一个新键再查一次：上次发起的 API 组合今天已有排队检测，算「正在采集中」；上次下发的 App / 网页端任务仍开着，
 * 再次原地重新下发（不新排队）；其余结果不变。
 */
export function nextPass(items) {
  return items.map((item) => {
    const api = item.api
    const nextApi =
      api.status === 'started'
        ? nothing(`${api.pairCount + api.leasedCount} 个组合正在采集中。`, {
            leasedCount: api.pairCount + api.leasedCount,
          })
        : { ...api, replayed: false }
    return { ...item, api: nextApi, app: requeueAgain(item.app), web: requeueAgain(item.web) }
  })
}

/** 同一个键重试：已建立的运行与已插入的时隙按重放返回，只重新下发的 App / 网页端部分再检查一次（结果相同）。 */
export function replayPass(items) {
  return items.map((item) => {
    const again = (result, replayable) =>
      replayable ? { ...result, replayed: true } : { ...result }
    return {
      ...item,
      api: again(item.api, item.api.status === 'started'),
      app: again(item.app, item.app.status === 'queued' && Number(item.app.pairCount) > 0),
      web: again(item.web, item.web.status === 'queued' && Number(item.web.pairCount) > 0),
    }
  })
}

/** 汇总计数（与后端同口径）。 */
export function backfillTotals(items) {
  const results = items
    .flatMap((item) => [item.api, item.app, item.web])
    .filter((result) => result.status !== 'notApplicable')
  const fresh = results.filter((result) => !result.replayed)
  const sum = (key) => results.reduce((total, result) => total + Number(result[key] ?? 0), 0)
  const newSlots = (channel) =>
    items.filter(
      (item) =>
        item[channel].status === 'queued' &&
        !item[channel].replayed &&
        Number(item[channel].pairCount) > 0,
    ).length
  const requeued = (channel) =>
    items.reduce((total, item) => total + Number(item[channel].requeuedCount ?? 0), 0)
  return {
    brandCount: items.length,
    apiStarted: items.filter((item) => item.api.status === 'started' && !item.api.replayed).length,
    appQueued: newSlots('app'),
    appRequeued: requeued('app'),
    webQueued: newSlots('web'),
    webRequeued: requeued('web'),
    leased: sum('leasedCount'),
    creditInsufficient: fresh.filter((result) => result.reasonCode === 'CREDIT_INSUFFICIENT')
      .length,
    skipped: fresh.filter(
      (result) =>
        result.reasonCode !== 'CREDIT_INSUFFICIENT' &&
        ['skipped', 'nothingToBackfill'].includes(result.status),
    ).length,
    replayed: results.length - fresh.length,
  }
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
 * 第一次（任何键）返回 FIRST_PASS；之后换新键返回 nextPass(上一次)；同一个键返回 replayPass(那一次)。
 */
export function createBackfillSession(brands = FIRST_PASS, idPrefix = 'b') {
  const byKey = new Map()
  let latest = null
  return function run(key) {
    const stored = key ? byKey.get(key) : undefined
    let items
    if (stored) items = replayPass(stored)
    else {
      items = latest ? nextPass(latest) : backfillItems(brands, idPrefix)
      latest = items
      if (key) byKey.set(key, items)
    }
    return { ...backfillTotals(items), items }
  }
}
