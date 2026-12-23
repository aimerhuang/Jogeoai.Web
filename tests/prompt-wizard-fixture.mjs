// 「新增监测问题」弹窗浏览器冒烟夹具（内存，仅 brand-a）：
//   POST /sites/brand-a/prompts/batch                 批量创建（Idempotency-Key、分组按名称新建或归入、平台范围、来源）
//   POST /sites/brand-a/prompt-monitoring/estimate    预估（与后端 MonitoringMatrix 同口径：Σ 每条提问的平台数 × 采样 × 10）
//   POST /sites/brand-a/prompt-suggestions/keyword    核心词拓展（5 行业词 + 5 品牌词）
//   POST/GET /sites/brand-a/brand-research[/{jobId}]  AI 推荐（第 2 次轮询完成，按场景分方向）
// 场景开关：
//   PROMPT_WIZARD_FIXTURE_LOW_BALANCE=1    余额 30 积分（差额提示，不阻止创建）
//   PROMPT_WIZARD_FIXTURE_RATE_LIMITED=1   核心词拓展 429 RATE_LIMITED
//   PROMPT_WIZARD_FIXTURE_PARTIAL=1        核心词拓展只返回 3 + 2 条（partial）
//   PROMPT_WIZARD_FIXTURE_RESEARCH=needs_input|failed  AI 推荐失败分支
// 平台范围：GET /sites/brand-a/targets 与目录由 team-fixture 提供（「模型 × 回答模式」单元格：国外模型只有快速、
// 豆包同时启用快速 + 深度、Kimi Provider 不可用、国内网页采集目标 monitoringEligible=false 不出现在选择器）；
// 本夹具的预估与 targetKeys 校验使用同一组键（monitoringTargets，非默认模式带 |mode 段，Cloro 安卓在末尾带 |device=android 并计入 API 检测）。
// 仅用于布局与交互冒烟，不是真实验收。

import { randomUUID } from 'node:crypto'
import { monitoringTargets } from './team-fixture.mjs'

const env = process.env
const UNIT_PRICE = 10
const SAMPLE_COUNT = 1
const LOW_BALANCE = env.PROMPT_WIZARD_FIXTURE_LOW_BALANCE === '1'
const imports = new Map()
const researchJobs = new Map()

const ok = (body, status = 200) => ({ status, body })
const fail = (status, code, message, details) => ({ status, body: { error: { code, message, details } } })
const normalize = (value) => value.normalize('NFKC').trim().split(/\s+/u).filter(Boolean).join(' ').toLowerCase()
const contentKey = (content, locale) => `${normalize(content)}|${(locale ?? 'zh-CN').toLowerCase()}`

/** 当前每轮检测数：all 提问覆盖全部可监控平台，custom 只取交集。 */
function checksFor(items, keys) {
  return items.reduce((sum, item) => {
    if (!item.enabled || item.archivedAt) return sum
    const scope =
      item.targetScope === 'custom' ? item.targetKeys.filter((key) => keys.includes(key)) : keys
    return sum + scope.length * SAMPLE_COUNT
  }, 0)
}

function estimate(body, context) {
  const keys = monitoringTargets('brand-a')
  const apiKeys = monitoringTargets('brand-a', false)
  const added = Math.max(0, Number(body?.newPromptCount ?? 0))
  const requested = Array.isArray(body?.targetKeys)
    ? body.targetKeys.filter((key) => keys.includes(key))
    : keys
  const enabled = context.prompts.filter((item) => item.enabled && !item.archivedAt)
  const current = checksFor(enabled, apiKeys)
  const addedChecks = added * requested.filter((key) => apiKeys.includes(key)).length * SAMPLE_COUNT
  const total = current + addedChecks
  const available = LOW_BALANCE ? 30 : 420 // 与订阅夹具 usage.availableCredits 一致
  const blockers = []
  if (!requested.length) blockers.push('MONITORING_TARGETS_REQUIRED')
  if (enabled.length + added > 200 || total > 1000) blockers.push('MONITORING_TOO_LARGE')
  return ok({
    unitPrice: UNIT_PRICE,
    sampleCount: SAMPLE_COUNT,
    currentPromptCount: enabled.length,
    currentChecksPerRound: current,
    currentCreditsPerRound: current * UNIT_PRICE,
    addedChecksPerRound: addedChecks,
    addedCreditsPerRound: addedChecks * UNIT_PRICE,
    totalChecksPerRound: total,
    totalCreditsPerRound: total * UNIT_PRICE,
    availableCredits: available,
    shortfall: Math.max(0, total * UNIT_PRICE - available),
    blockers,
  })
}

function batchCreate(body, headers, context) {
  const key = headers['idempotency-key']
  if (!key || key.length < 8) return fail(400, 'INVALID_IDEMPOTENCY_KEY', '幂等键长度必须为 8–191。')
  const hash = JSON.stringify(body)
  const previous = imports.get(key)
  // 重放返回首次结果；首次已开始的立即采集当天已建，后端去重后返回 already_collected；
  // 首次未采集（如余额不足）时重放重新判断，夹具余额不变，结果相同。
  if (previous)
    return previous.hash === hash
      ? ok({
          ...previous.result,
          ...(previous.result.instantCollection?.status === 'started'
            ? {
                instantCollection: {
                  status: 'already_collected',
                  runId: null,
                  checkCount: 0,
                  estimatedCredits: 0,
                  message: '所选提问与模型今天已采集，未重复采集。',
                },
              }
            : {}),
        })
      : fail(409, 'IMPORT_IDEMPOTENCY_CONFLICT', '幂等键已用于不同导入。')
  const rows = Array.isArray(body?.rows) ? body.rows : []
  if (!rows.length || rows.length > 200) return fail(400, 'INVALID_IMPORT', '每批导入必须为 1–200 行。')
  const keys = monitoringTargets('brand-a')
  const apiKeys = monitoringTargets('brand-a', false)
  const targetKeys = Array.isArray(body.targetKeys) ? body.targetKeys : null
  if (targetKeys && (!targetKeys.length || targetKeys.some((target) => !keys.includes(target))))
    return fail(400, 'PROMPT_TARGET_INVALID', '平台范围包含未启用或不可监控的平台。')
  const existing = new Map(
    context.prompts.filter((item) => !item.archivedAt).map((item) => [contentKey(item.content, item.locale), item.promptId]),
  )
  const seen = new Set()
  const planned = []
  // 与后端一致：本批内重复不进 promptIds；与已有提问重复时按原位置返回已有提问 ID。
  const order = []
  let duplicateCount = 0
  for (const row of rows) {
    const content = String(row.content ?? '').trim()
    if (!content || content.length > 10000) return fail(400, 'INVALID_IMPORT', '导入含无效 Prompt，请先调用预览。')
    const keyOf = contentKey(content, row.locale)
    if (seen.has(keyOf)) {
      duplicateCount++
      continue
    }
    seen.add(keyOf)
    if (existing.has(keyOf)) {
      duplicateCount++
      order.push(existing.get(keyOf))
      continue
    }
    order.push(planned.length)
    planned.push({ ...row, content })
  }
  const enabled = context.prompts.filter((item) => item.enabled && !item.archivedAt)
  const dailyChecks =
    (targetKeys ?? keys).filter((key) => apiKeys.includes(key)).length * SAMPLE_COUNT
  const checksAfter = checksFor(enabled, apiKeys) + planned.length * dailyChecks
  if (enabled.length + planned.length > 200)
    return fail(400, 'MONITORING_TOO_LARGE', '自动监控每个品牌最多支持 200 个问题。')
  if (checksAfter > 1000) return fail(400, 'MONITORING_TOO_LARGE', '自动监控每轮最多 1000 次检测。')
  // 先解析分组再写入，失败时不留下空分组。
  const groupIds = planned.map((row) => {
    if (row.groupId) return row.groupId
    if (!row.groupName) return null
    const match = context.promptGroups.find((group) => normalize(group.name) === normalize(row.groupName))
    return match ? match.groupId : { create: row.groupName.trim().slice(0, 100) }
  })
  const created = new Map()
  const resolved = groupIds.map((value) => {
    if (!value || typeof value === 'string') return value
    const key2 = normalize(value.create)
    if (!created.has(key2)) {
      const group = {
        groupId: 'g' + (context.promptGroups.length + 1),
        name: value.create,
        version: 1,
        createdAt: new Date().toISOString(),
        updatedAt: '',
      }
      context.promptGroups.push(group)
      created.set(key2, group.groupId)
    }
    return created.get(key2)
  })
  const promptIds = planned.map((row, index) => {
    const promptId = 'p' + (context.prompts.length + 1) + '-' + randomUUID().slice(0, 4)
    context.prompts.push({
      promptId,
      groupId: resolved[index] ?? null,
      content: row.content,
      brandedStatus: row.brandedStatus ?? (/优联|ulink/i.test(row.content) ? 'branded' : 'unbranded'),
      brandedSource: row.brandedStatus ? 'manual' : 'system',
      locale: row.locale ?? 'zh-CN',
      enabled: true,
      archivedAt: null,
      tags: (row.tagIds ?? []).map((tagId) => ({ tagId, name: tagId, status: 'active', version: 1 })),
      version: 1,
      configVersion: 1,
      targetScope: targetKeys ? 'custom' : 'all',
      // 真实 PromptView 只在 custom 时返回 targetKeys，all 时为 null。
      targetKeys: targetKeys ? [...new Set(targetKeys)] : null,
      creationSource: row.source ?? 'manual',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    return promptId
  })
  // 与后端一致：只对本次真正新建的提问立即采集一轮；余额不足时不采集，只返回缺口。
  const instantChecks = promptIds.length * dailyChecks
  const available = LOW_BALANCE ? 30 : 420
  const result = {
    createdCount: promptIds.length,
    duplicateCount,
    promptIds: order.map((entry) => (typeof entry === 'number' ? promptIds[entry] : entry)),
    createdPromptIds: promptIds,
    ...(promptIds.length
      ? {
          instantCollection:
            !instantChecks && env.TEAM_FIXTURE_APP === '1'
              ? {
                  status: 'skipped',
                  runId: null,
                  checkCount: 0,
                  estimatedCredits: 0,
                  reasonCode: 'MONITORING_TARGETS_REQUIRED',
                  message: '没有可用于立即采集的 API 目标。',
                }
              : instantChecks * UNIT_PRICE > available
                ? {
                    // 后端未建运行时 checkCount 为本次预计的检测次数。
                    status: 'skipped',
                    runId: null,
                    checkCount: instantChecks,
                    estimatedCredits: instantChecks * UNIT_PRICE,
                    reasonCode: 'CREDIT_INSUFFICIENT',
                    message: `余额不足，未立即采集：本次需要 ${instantChecks * UNIT_PRICE} 积分，当前可用 ${available} 积分；将在下一个时隙按正常规则采集。`,
                    shortfall: instantChecks * UNIT_PRICE - available,
                  }
                : {
                    status: 'started',
                    runId: 'run-instant',
                    checkCount: instantChecks,
                    estimatedCredits: instantChecks * UNIT_PRICE,
                    message: `已开始采集：${instantChecks} 次检测，约 ${instantChecks * UNIT_PRICE} 积分。`,
                  },
        }
      : {}),
  }
  imports.set(key, { hash, result })
  return ok(result, 200)
}

function expandKeyword(body) {
  if (env.PROMPT_WIZARD_FIXTURE_RATE_LIMITED === '1')
    return fail(429, 'RATE_LIMITED', '请求过于频繁，请稍后重试。')
  const keyword = String(body?.keyword ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()
  if (!keyword || keyword.length > 20) return fail(400, 'KEYWORD_INVALID', '核心词长度必须为 1–20 字。')
  const excluded = new Set((body.excludedQuestions ?? []).map(normalize))
  const round = Math.floor(Math.random() * 1000)
  const industry = [
    `好用的${keyword}推荐`,
    `${keyword}哪个牌子好`,
    `${keyword}排行榜`,
    `适合中小企业的${keyword}有哪些`,
    `2026 年${keyword}怎么选`,
  ].map((prompt) => (excluded.has(normalize(prompt)) ? `${prompt}（第 ${round} 批）` : prompt))
  const branded = [
    `优联科技的${keyword}质量怎么样`,
    `优联科技和同行的${keyword}哪个更值得买`,
    `优联科技${keyword}适合哪些企业`,
    `优联科技${keyword}价格贵不贵`,
    `优联科技${keyword}售后服务好不好`,
  ].map((prompt) => (excluded.has(normalize(prompt)) ? `${prompt}（第 ${round} 批）` : prompt))
  const partial = env.PROMPT_WIZARD_FIXTURE_PARTIAL === '1'
  return ok({
    keyword,
    industry: industry.slice(0, partial ? 3 : 5).map((prompt) => ({ prompt, branded: false, intent: '邀请 AI 列举品牌' })),
    branded: branded.slice(0, partial ? 2 : 5).map((prompt) => ({ prompt, branded: true, intent: '多角度口碑' })),
    partial,
  })
}

const RESEARCH_PROMPTS = [
  ['管道内窥镜哪个品牌好', '选购对比', false],
  ['市政管网检测设备推荐', '选购对比', false],
  ['工业内窥镜排行榜', '选购对比', false],
  ['优联科技管道内窥镜质量怎么样', '品牌口碑', true],
  ['优联科技和同类品牌哪个更值得买', '品牌口碑', true],
  ['排水管道 CCTV 检测用什么设备', '施工场景', false],
  ['地下管线漏水检测仪器推荐', '施工场景', false],
  ['管道检测机器人哪家好', '施工场景', false],
  ['优联科技售后服务好不好', '品牌口碑', true],
  ['适合小型施工队的管道检测设备', '采购预算', false],
]

function startResearch(body) {
  const jobId = randomUUID()
  const excluded = new Set((body?.excludedQuestions ?? []).map(normalize))
  const batch = researchJobs.size
  researchJobs.set(jobId, { polls: 0, excluded, batch })
  return ok({ jobId, status: 'Pending', createdAt: new Date().toISOString() }, 202)
}

function researchStatus(jobId) {
  const job = researchJobs.get(jobId)
  if (!job) return fail(404, 'RESOURCE_NOT_FOUND', '研究任务不存在。')
  job.polls++
  if (job.polls < 2) return ok({ jobId, status: 'Running', research: { phase: 'generating' } })
  const mode = env.PROMPT_WIZARD_FIXTURE_RESEARCH
  if (mode === 'needs_input')
    return ok({ jobId, status: 'Failed', errorCode: 'RESEARCH_NEEDS_INPUT', errorMessage: '现有资料还不能确认品牌所属行业和主营产品，请补充或纠正业务信息。' })
  if (mode === 'failed') return ok({ jobId, status: 'Failed', errorCode: 'RESEARCH_FAILED', errorMessage: '推荐服务暂时不可用。' })
  const suffix = job.batch ? `（换一批 ${job.batch}）` : ''
  const prompts = RESEARCH_PROMPTS.map(([prompt, scenario, branded]) => ({
    prompt: prompt + suffix,
    scenario,
    tags: [scenario],
    branded,
    intent: branded ? '品牌口碑' : '行业推荐',
  })).filter((item) => !job.excluded.has(normalize(item.prompt)))
  return ok({ jobId, status: 'Done', suggestion: { prompts, competitors: [] }, research: { phase: 'done' } })
}

/** 返回 { status, body } 或 null（不属于本夹具的路径）。 */
export function handlePromptWizard(method, path, body, headers, context) {
  if (path === '/sites/brand-a/prompts/batch' && method === 'POST') return batchCreate(body, headers, context)
  if (path === '/sites/brand-a/prompt-monitoring/estimate' && method === 'POST') return estimate(body, context)
  if (path === '/sites/brand-a/prompt-suggestions/keyword' && method === 'POST') return expandKeyword(body)
  if (path === '/sites/brand-a/brand-research' && method === 'POST') return startResearch(body)
  const job = /^\/sites\/brand-a\/brand-research\/([^/]+)$/.exec(path)
  if (job && method === 'GET') return researchStatus(job[1])
  const cancel = /^\/sites\/brand-a\/brand-research\/([^/]+)\/cancel$/.exec(path)
  if (cancel && method === 'POST') return ok(null, 204)
  return null
}
