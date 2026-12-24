// 「新增监测问题」弹窗浏览器冒烟夹具（内存，仅 brand-a）：
//   POST /sites/brand-a/prompts/batch                 批量创建（Idempotency-Key、分组按名称新建或归入、平台范围、来源）
//   POST /sites/brand-a/prompt-monitoring/estimate    预估（Σ 每条提问在可用平台上的检测数 × 10；国内平台按扣除 domesticIneligibleCount 后的条数计）
//   POST /sites/brand-a/prompt-suggestions/keyword    核心词拓展（5 行业词 + 5 品牌词）
//   POST/GET /sites/brand-a/brand-research[/{jobId}]  AI 推荐（第 2 次轮询完成，按场景分方向）
// 场景开关：
//   PROMPT_WIZARD_FIXTURE_LOW_BALANCE=1    余额 30 积分（差额提示，不阻止创建）
//   PROMPT_WIZARD_FIXTURE_BALANCE=500      指定余额（如余额 500、需要 700：只采 50 条，另有 20 条积分不足）
//   PROMPT_WIZARD_FIXTURE_INELIGIBLE=1     提问列表加入六种「国内平台不采集」原因各一条
//   PROMPT_WIZARD_FIXTURE_MONITORING_UNAVAILABLE=1  首次开启监控返回 503 MONITORING_PROVIDER_UNAVAILABLE
//   PROMPT_WIZARD_FIXTURE_RATE_LIMITED=1   核心词拓展 429 RATE_LIMITED
//   PROMPT_WIZARD_FIXTURE_PARTIAL=1        核心词拓展只返回 3 + 2 条（partial）
//   PROMPT_WIZARD_FIXTURE_RESEARCH=needs_input|failed  AI 推荐失败分支
// 平台范围：GET /sites/brand-a/targets 由 team-fixture 提供（每个平台一项；文心一言已启用但暂不可用、Google AI Overview 每轮 2 次）；
// 本夹具的预估、立即采集与 platformKeys 校验使用同一份配置。立即采集按剩余积分逐条截取，不区分国外平台整批不采。
// 仅用于布局与交互冒烟，不是真实验收。

import { randomUUID } from 'node:crypto'
import {
  instantView,
  isDomestic,
  legacyWrite,
  listedPlatforms,
  monitoringTargets,
  platformChecks,
} from './team-fixture.mjs'

const env = process.env
const UNIT_PRICE = 10
const SAMPLE_COUNT = 1
// 默认与订阅夹具 usage.availableCredits 一致。
const BALANCE =
  env.PROMPT_WIZARD_FIXTURE_LOW_BALANCE === '1'
    ? 30
    : Number(env.PROMPT_WIZARD_FIXTURE_BALANCE ?? 420)
const imports = new Map()
const researchJobs = new Map()

const ok = (body, status = 200) => ({ status, body })
const fail = (status, code, message, details) => ({
  status,
  body: { error: { code, message, details } },
})
const normalize = (value) =>
  value.normalize('NFKC').trim().split(/\s+/u).filter(Boolean).join(' ').toLowerCase()
const contentKey = (content, locale) => `${normalize(content)}|${(locale ?? 'zh-CN').toLowerCase()}`

/** 本地规则（与后端 AppPromptRules 同序）；夹具里的 domesticReason 用来固定人工排除与历史空内容两种原因。 */
function domesticReason({ content, domesticReason: fixed }) {
  if (fixed) return fixed
  const text = content.trim()
  if (!text) return 'EMPTY'
  if (text.length > 200) return 'TOO_LONG'
  if (/[\r\n]/.test(text)) return 'MULTILINE'
  if (/\p{Cc}/u.test(text)) return 'CONTROL_CHARACTER'
  return /https?:\/\/|\bwww\./i.test(text) ? 'CONTAINS_URL' : null
}
/** 对外的提问视图：附带能否采集国内平台。 */
export function promptView(prompt) {
  const { domesticReason: _fixed, ...view } = prompt
  // 全系统停用的平台不在范围里返回（仍然保存）；全部停用时为空数组。
  if (view.targetScope === 'custom')
    view.platformKeys = view.platformKeys.filter((key) =>
      listedPlatforms.some((row) => row.platformKey === key),
    )
  const reasonCode = domesticReason(prompt)
  return { ...view, domesticEligibility: { eligible: !reasonCode, reasonCode } }
}
/** 提问每轮的检测数：范围内、可用的平台；不采国内的提问只计国外平台。 */
export function promptChecks(prompt, keys = scopeOf(prompt)) {
  const skipDomestic = domesticReason(prompt) !== null
  return keys.reduce(
    (sum, key) => sum + (skipDomestic && isDomestic(key) ? 0 : platformChecks('brand-a', key)),
    0,
  )
}
export const scopeOf = (prompt) => {
  const keys = monitoringTargets('brand-a')
  return prompt.targetScope === 'custom'
    ? keys.filter((key) => prompt.platformKeys.includes(key))
    : keys
}
/** 立即采集结果；没有可采集的检测时为空。 */
export const instantCollection = (checks) => (checks ? instantView(checks, BALANCE) : null)

/** PROMPT_WIZARD_FIXTURE_INELIGIBLE=1：六种「国内平台不采集」原因各一条。 */
export const INELIGIBLE_PROMPTS =
  env.PROMPT_WIZARD_FIXTURE_INELIGIBLE === '1'
    ? [
        ['p-empty', null, '（历史空内容提问）', 'unbranded', [], 'EMPTY'],
        ['p-long', null, '管道检测设备怎么选？'.repeat(21), 'unbranded', []],
        ['p-multiline', null, '管道检测设备怎么选？\n预算三万以内', 'unbranded', []],
        ['p-control', null, '管道检测设备\t怎么选？', 'unbranded', []],
        ['p-url', null, 'https://ulinktek.com 的设备怎么样？', 'unbranded', []],
        ['p-operator', null, '管道内窥镜哪家售后好？', 'unbranded', [], 'EXCLUDED_BY_OPERATOR'],
      ]
    : []

function estimate(body, context) {
  const legacy = legacyWrite(body)
  if (legacy) return legacy
  const added = Number(body?.newPromptCount ?? 0)
  const ineligible = Number(body?.domesticIneligibleCount ?? 0)
  if (!(added >= 0 && added <= 200) || !(ineligible >= 0 && ineligible <= added))
    return fail(400, 'INVALID_ESTIMATE', '新增问题数须为 0–200，不采集国内平台的条数不能超过它。')
  const keys = monitoringTargets('brand-a')
  const requested = Array.isArray(body?.platformKeys)
    ? keys.filter((key) => body.platformKeys.includes(key))
    : keys
  const enabled = context.prompts.filter((item) => item.enabled && !item.archivedAt)
  const current = enabled.reduce((sum, item) => sum + promptChecks(item), 0)
  const addedChecks = requested.reduce(
    (sum, key) =>
      sum + (added - (isDomestic(key) ? ineligible : 0)) * platformChecks('brand-a', key),
    0,
  )
  const total = current + addedChecks
  const blockers = []
  if (!requested.length) blockers.push('MONITORING_TARGETS_REQUIRED')
  if (tooLarge(enabled, requested, added)) blockers.push('MONITORING_TOO_LARGE')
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
    availableCredits: BALANCE,
    shortfall: Math.max(0, total * UNIT_PRICE - BALANCE),
    blockers,
    domesticIneligibleCount: ineligible,
  })
}
/** 规模上限：提问 200 条；每轮 1000 次检测只计国外平台。 */
function tooLarge(enabled, requested, added) {
  const globalChecks = (keys) =>
    keys
      .filter((key) => !isDomestic(key))
      .reduce((sum, key) => sum + platformChecks('brand-a', key), 0)
  const checks =
    enabled.reduce((sum, item) => sum + globalChecks(scopeOf(item)), 0) +
    added * globalChecks(requested)
  return enabled.length + added > 200 || checks > 1000
}

function batchCreate(body, headers, context) {
  const legacy = legacyWrite(body)
  if (legacy) return legacy
  const key = headers['idempotency-key']
  if (!key || key.length < 8)
    return fail(400, 'INVALID_IDEMPOTENCY_KEY', '幂等键长度必须为 8–191。')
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
                  ...instantView(0, 0),
                  status: 'already_collected',
                  reasonCode: null,
                  message: '所选提问与模型今天已采集，未重复采集。',
                },
              }
            : {}),
        })
      : fail(409, 'IMPORT_IDEMPOTENCY_CONFLICT', '幂等键已用于不同导入。')
  const rows = Array.isArray(body?.rows) ? body.rows : []
  if (!rows.length || rows.length > 200)
    return fail(400, 'INVALID_IMPORT', '每批导入必须为 1–200 行。')
  const keys = monitoringTargets('brand-a')
  const platformKeys = Array.isArray(body.platformKeys) ? body.platformKeys : null
  if (platformKeys && (!platformKeys.length || platformKeys.some((key) => !keys.includes(key))))
    return fail(400, 'PROMPT_TARGET_INVALID', '平台范围包含未启用的平台。')
  // 与后端一致：省略，或包含全部已启用平台（含暂不可用与全系统停用的）即保存为「全部平台」。
  const custom = platformKeys && !keys.every((key) => platformKeys.includes(key))
  const existing = new Map(
    context.prompts
      .filter((item) => !item.archivedAt)
      .map((item) => [contentKey(item.content, item.locale), item.promptId]),
  )
  const seen = new Set()
  const planned = []
  // 与后端一致：本批内重复不进 promptIds；与已有提问重复时按原位置返回已有提问 ID。
  const order = []
  let duplicateCount = 0
  for (const row of rows) {
    const content = String(row.content ?? '').trim()
    if (!content || content.length > 10000)
      return fail(400, 'INVALID_IMPORT', '导入含无效 Prompt，请先调用预览。')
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
  if (enabled.length + planned.length > 200)
    return fail(400, 'MONITORING_TOO_LARGE', '自动监控每个品牌最多支持 200 个问题。')
  if (tooLarge(enabled, platformKeys ?? keys, planned.length))
    return fail(400, 'MONITORING_TOO_LARGE', '国外平台每轮最多 1000 次检测。')
  // 先解析分组再写入，失败时不留下空分组。
  const groupIds = planned.map((row) => {
    if (row.groupId) return row.groupId
    if (!row.groupName) return null
    const match = context.promptGroups.find(
      (group) => normalize(group.name) === normalize(row.groupName),
    )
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
      brandedStatus:
        row.brandedStatus ?? (/优联|ulink/i.test(row.content) ? 'branded' : 'unbranded'),
      brandedSource: row.brandedStatus ? 'manual' : 'system',
      locale: row.locale ?? 'zh-CN',
      enabled: true,
      archivedAt: null,
      tags: (row.tagIds ?? []).map((tagId) => ({
        tagId,
        name: tagId,
        status: 'active',
        version: 1,
      })),
      version: 1,
      configVersion: 1,
      targetScope: custom ? 'custom' : 'all',
      // 真实 PromptView 只在 custom 时返回 platformKeys，all 时为 null。
      platformKeys: custom ? [...new Set(platformKeys)] : null,
      creationSource: row.source ?? 'manual',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    return promptId
  })
  // 与后端一致：只对本次真正新建的提问立即采集一轮，积分不够时采一部分。
  const instant = instantCollection(
    context.prompts
      .filter((item) => promptIds.includes(item.promptId))
      .reduce((sum, item) => sum + promptChecks(item), 0),
  )
  const result = {
    createdCount: promptIds.length,
    duplicateCount,
    promptIds: order.map((entry) => (typeof entry === 'number' ? promptIds[entry] : entry)),
    createdPromptIds: promptIds,
    ...(instant && { instantCollection: instant }),
  }
  imports.set(key, { hash, result })
  return ok(result, 200)
}

function expandKeyword(body) {
  if (env.PROMPT_WIZARD_FIXTURE_RATE_LIMITED === '1')
    return fail(429, 'RATE_LIMITED', '请求过于频繁，请稍后重试。')
  const keyword = String(body?.keyword ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
  if (!keyword || keyword.length > 20)
    return fail(400, 'KEYWORD_INVALID', '核心词长度必须为 1–20 字。')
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
    industry: industry
      .slice(0, partial ? 3 : 5)
      .map((prompt) => ({ prompt, branded: false, intent: '邀请 AI 列举品牌' })),
    branded: branded
      .slice(0, partial ? 2 : 5)
      .map((prompt) => ({ prompt, branded: true, intent: '多角度口碑' })),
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
    return ok({
      jobId,
      status: 'Failed',
      errorCode: 'RESEARCH_NEEDS_INPUT',
      errorMessage: '现有资料还不能确认品牌所属行业和主营产品，请补充或纠正业务信息。',
    })
  if (mode === 'failed')
    return ok({
      jobId,
      status: 'Failed',
      errorCode: 'RESEARCH_FAILED',
      errorMessage: '推荐服务暂时不可用。',
    })
  const suffix = job.batch ? `（换一批 ${job.batch}）` : ''
  const prompts = RESEARCH_PROMPTS.map(([prompt, scenario, branded]) => ({
    prompt: prompt + suffix,
    scenario,
    tags: [scenario],
    branded,
    intent: branded ? '品牌口碑' : '行业推荐',
  })).filter((item) => !job.excluded.has(normalize(item.prompt)))
  return ok({
    jobId,
    status: 'Done',
    suggestion: { prompts, competitors: [] },
    research: { phase: 'done' },
  })
}

/** 返回 { status, body } 或 null（不属于本夹具的路径）。 */
export function handlePromptWizard(method, path, body, headers, context) {
  if (path === '/sites/brand-a/prompts/batch' && method === 'POST')
    return batchCreate(body, headers, context)
  if (path === '/sites/brand-a/prompt-monitoring/estimate' && method === 'POST')
    return estimate(body, context)
  if (path === '/sites/brand-a/prompt-suggestions/keyword' && method === 'POST')
    return expandKeyword(body)
  if (path === '/sites/brand-a/brand-research' && method === 'POST') return startResearch(body)
  const job = /^\/sites\/brand-a\/brand-research\/([^/]+)$/.exec(path)
  if (job && method === 'GET') return researchStatus(job[1])
  const cancel = /^\/sites\/brand-a\/brand-research\/([^/]+)\/cancel$/.exec(path)
  if (cancel && method === 'POST') return ok(null, 204)
  return null
}
