// 可见度分析矩阵夹具（GET /sites/brand-a/analytics/prompt-matrix）：在回答记录夹具的同一批回答上现算，
// 口径同后端 PromptMatrixProjector：单元格为范围内单条曝光分 / 名次的平均值，逐日取当天最近一条回答。
// 列 = 已启用平台 + 有回答的平台，每个平台一列（同一平台不同历史来源的回答合并）；失败 / 未采集的回答不计入。
// 供冒烟预览与测试使用，不能导入 src/。
import { platformCatalog } from './team-fixture.mjs'

const catalogOrder = (engine) => {
  const index = platformCatalog.findIndex((row) => row.platformKey === engine)
  return index < 0 ? platformCatalog.length : index
}

const localDate = (instant, timeZone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(instant),
  )
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)
const ratio = (numerator, denominator) => ({
  numerator,
  denominator,
  value: denominator ? numerator / denominator : null,
})

/**
 * @param {URLSearchParams} params
 * @param {{ records: any[], prompts: { promptId: string, groupId: string | null }[], groups: { groupId: string, name: string }[], platforms?: readonly string[] }} source platforms 为已启用平台的 platformKey
 */
export function promptMatrix(params, { records, prompts, groups, platforms = [] }) {
  const timeZone = params.get('timeZone') || 'Asia/Shanghai'
  const from = Date.parse(params.get('from') ?? '') || 0
  const to = Date.parse(params.get('to') ?? '') || Date.now()
  const engines = params.getAll('engine').flatMap((value) => value.split(',')).filter(Boolean)
  const promptIds = params.getAll('promptId').flatMap((value) => value.split(',')).filter(Boolean)
  const facts = records.filter((record) => {
    const at = Date.parse(record.capturedAt)
    return (
      at >= from &&
      at < to &&
      record.status !== 'failed' &&
      record.status !== 'cancelled' &&
      (!engines.length || engines.includes(record.engine)) &&
      (!promptIds.length || promptIds.includes(record.promptId))
    )
  })

  const columns = [...new Set([...platforms, ...facts.map((fact) => fact.engine)])]
    // 列按目录顺序，目录中没有的历史平台按 platformKey 排在末尾。
    .sort((a, b) => catalogOrder(a) - catalogOrder(b) || a.localeCompare(b))
    .map((engine) => ({
      platformKey: engine,
      engine,
      displayName: platformCatalog.find((row) => row.platformKey === engine)?.displayName ?? engine,
      configured: platforms.includes(engine),
    }))

  const groupName = new Map(groups.map((group, index) => [group.groupId, { name: group.name, order: index }]))
  const byPrompt = Map.groupBy(facts, (fact) => fact.promptId)
  const rows = [...byPrompt.entries()].map(([promptId, list]) => {
    const latest = [...list].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0]
    const groupId = prompts.find((prompt) => prompt.promptId === promptId)?.groupId ?? null
    const cells = columns.map((column) => {
      const own = list.filter((fact) => fact.engine === column.platformKey)
      if (!own.length)
        return {
          platformKey: column.platformKey,
          state: column.configured ? 'no_data' : 'not_configured',
          exposure: null,
          ranking: null,
          answerCount: 0,
          mentionedCount: 0,
          running: false,
          days: [],
        }
      const mentioned = own.filter((fact) => fact.mentionState === 'mentioned').length
      const state = mentioned
        ? 'mentioned'
        : own.some((fact) => fact.mentionState === 'not_mentioned')
          ? 'not_mentioned'
          : 'pending'
      const days = [...Map.groupBy(own, (fact) => localDate(fact.capturedAt, timeZone)).entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([date, dayFacts]) => {
          const pick = [...dayFacts].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0]
          return {
            date,
            checkId: pick.checkId,
            mentionState: pick.mentionState,
            exposure: pick.metrics.exposure.value,
            ranking: pick.metrics.ranking.value,
            answerCount: dayFacts.length,
          }
        })
      return {
        platformKey: column.platformKey,
        state,
        exposure: mean(own.map((fact) => fact.metrics.exposure.value).filter((v) => v !== null)),
        ranking: mean(own.map((fact) => fact.metrics.ranking.value).filter((v) => v !== null)),
        answerCount: own.length,
        mentionedCount: mentioned,
        running: false,
        days,
      }
    })
    return {
      promptId,
      promptText: latest.promptSnapshot,
      groupId,
      groupName: groupName.get(groupId)?.name ?? null,
      cells,
      order: groupName.get(groupId)?.order ?? Number.MAX_SAFE_INTEGER,
    }
  })
  rows.sort((a, b) => a.order - b.order || a.promptText.localeCompare(b.promptText))

  const eligible = facts.filter((fact) => fact.mentionState === 'mentioned' || fact.mentionState === 'not_mentioned')
  const ranks = facts.map((fact) => fact.metrics.ranking.value).filter((v) => v !== null)
  const exposures = eligible.map((fact) => fact.metrics.exposure.value).filter((v) => v !== null)
  return {
    meta: { snapshotToken: 'v3.matrix-fixture', asOf: new Date().toISOString() },
    summary: {
      brandMentionRate: ratio(eligible.filter((fact) => fact.mentionState === 'mentioned').length, eligible.length),
      firstPositionRate: ratio(facts.filter((fact) => fact.metrics.ranking.value === 1).length, eligible.length),
      exposure: { value: mean(exposures), eligibilityReason: exposures.length ? null : 'ZERO_REQUIRED_DENOMINATOR' },
      averageRanking: { total: ranks.reduce((a, b) => a + b, 0), count: ranks.length, value: mean(ranks) },
      eligibleChecks: eligible.length,
    },
    platforms: columns,
    rows: rows.map(({ order: _order, ...row }) => row),
  }
}
