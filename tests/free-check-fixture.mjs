// Public visibility checks and registration/onboarding for the local smoke server. All state is process-local.
import { createHash, randomBytes, randomUUID } from 'node:crypto'

const base = '/public/visibility-checks'
const platforms = [
  ['doubao', '豆包'],
  ['deepseek', 'DeepSeek'],
  ['tencent_yuanbao', '腾讯元宝'],
  ['qwen', '千问'],
  ['kimi', 'Kimi'],
  ['zhipu_qingyan', '智谱清言'],
].map(([engine, displayName]) => ({ engine, displayName }))
const checks = new Map()
const accounts = new Map()
const profiles = new Map()
const codes = new Map()
const sample = { brandName: '青山', category: '户外装备', competitorName: '白鹭' }
const result = (status, body, headers = {}) => ({
  status,
  body,
  headers: { 'Cache-Control': 'no-store', ...headers },
})
const error = (status, code, message, details, headers) =>
  result(status, { error: { code, message, ...(details && { details }) } }, headers)
const isoAfter = (milliseconds) => new Date(Date.now() + milliseconds).toISOString()
const digest = (value) => createHash('sha256').update(value).digest('hex')
const dayInShanghai = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(Date.now())
const signupCode = '123456'

function availability() {
  const count = [...checks.values()].filter((item) => item.day === dayInShanghai()).length
  const state = process.env.FREE_CHECK_FIXTURE_STATE
  const reasons = {
    disabled: 'FREE_CHECK_DISABLED',
    schema: 'FREE_CHECK_SCHEMA_NOT_MIGRATED',
    unavailable: 'FREE_CHECK_UNAVAILABLE',
    'ip-limit': 'FREE_CHECK_IP_LIMIT',
    'daily-limit': 'FREE_CHECK_DAILY_LIMIT',
  }
  const reasonCode = reasons[state] ?? (count >= 20 ? 'FREE_CHECK_DAILY_LIMIT' : null)
  return {
    available: !reasonCode,
    reasonCode,
    platforms: ['disabled', 'schema', 'unavailable'].includes(state) ? [] : platforms,
    questionCount: 3,
    dailyRemaining: [
      'FREE_CHECK_DISABLED',
      'FREE_CHECK_SCHEMA_NOT_MIGRATED',
      'FREE_CHECK_DAILY_LIMIT',
    ].includes(reasonCode)
      ? 0
      : Math.max(0, 20 - count),
  }
}

function createOrder(body) {
  const input = {}
  const invalid = (field, message) => error(400, 'INVALID_FREE_CHECK_REQUEST', message, { field })
  for (const field of ['brandName', 'category', 'competitorName']) {
    const raw = typeof body[field] === 'string' ? body[field].normalize('NFKC') : ''
    const name = raw.trim().replace(/\p{Zs}+/gu, ' ')
    if (
      /[\p{Cc}\p{Zl}\p{Zp}]/u.test(raw) ||
      /:\/\/|www\./i.test(raw) ||
      !/^[\p{L}\p{N} ·&+.'-]{1,30}$/u.test(name)
    )
      return invalid(field, '请输入 1 至 30 个字符，只能使用文字、数字、空格和连接符号。')
    input[field] = name
  }
  if (input.brandName.toUpperCase() === input.competitorName.toUpperCase())
    return invalid('competitorName', '竞品名称须与品牌名称不同。')
  const { reasonCode } = availability()
  if (reasonCode) {
    const limited = reasonCode.endsWith('_LIMIT')
    return error(
      limited ? 429 : 503,
      reasonCode,
      limited ? '今天的免费体检名额已用完。' : '免费体检暂不可用。',
      undefined,
      limited
        ? {
            'Retry-After': String(
              Math.ceil((86400000 - ((Date.now() + 8 * 3600000) % 86400000)) / 1000),
            ),
          }
        : {},
    )
  }
  const token = randomBytes(32).toString('hex')
  checks.set(token, { input, reads: 0, day: dayInShanghai(), claimedBy: null })
  return result(
    201,
    {
      token,
      totalChecks: platforms.length * 3,
      platforms,
      collectDeadlineAt: isoAfter(90 * 60000),
      expiresAt: isoAfter(30 * 86400000),
    },
    { Location: `/api/v1${base}/${token}` },
  )
}

function report(input, unlocked, mode) {
  const matrix = []
  const domains = new Map()
  let citationTotal = 0
  for (let promptIndex = 0; promptIndex < 3; promptIndex++) {
    for (const [index, platform] of platforms.entries()) {
      const status =
        mode !== 'complete' && promptIndex === 2 && index === 5
          ? 'not_collected'
          : mode !== 'complete' && promptIndex === 1 && index === 4
            ? 'no_answer'
            : 'done'
      const cell = {
        promptIndex,
        ...platform,
        status,
        brandMentioned: null,
        competitorMentioned: null,
        brandRank: null,
        citationCount: null,
        summary: null,
        answer: null,
        citations: null,
        sourcesWithoutUrl: null,
      }
      if (status === 'done') {
        cell.brandMentioned = (promptIndex + index) % 3 === 0
        cell.competitorMentioned = index % 3 !== 0
        // 与后端一致：只在品牌与竞品都被提及时给出两者的先后（1 或 2）。
        cell.brandRank = cell.brandMentioned && cell.competitorMentioned ? 1 + (index % 2) : null
        const subjects = [
          cell.brandMentioned && input.brandName,
          cell.competitorMentioned && input.competitorName,
        ].filter(Boolean)
        cell.summary = `${subjects.join('与') || '回答中的其他品牌'}的选择要结合具体使用环境…`
        const domain = `${platform.engine.replaceAll('_', '-')}.example.test`
        const cites =
          index === 1 && promptIndex === 0
            ? []
            : [
                {
                  domain,
                  title: `${input.category}选购资料`,
                  url: `https://${domain}/guide/${promptIndex + 1}`,
                  position: 1,
                },
              ]
        cell.citationCount = cites.length
        citationTotal += cites.length
        for (const source of cites)
          domains.set(source.domain, (domains.get(source.domain) ?? 0) + 1)
        if (unlocked) {
          cell.answer = `${subjects.join('与') || '回答中的其他品牌'}的选择要结合具体使用环境。可对照${input.category}的产品规格、维修政策和长期使用评价，再确定适合的型号。`
          cell.citations = cites
          cell.sourcesWithoutUrl = []
        }
      }
      matrix.push(cell)
    }
  }
  const eligible = matrix.filter((c) => c.promptIndex < 2 && c.status === 'done')
  const ranked = [...domains]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
  return {
    matrix,
    partial: matrix.some((cell) => cell.status === 'not_collected'),
    comparison: {
      brandMentions: eligible.filter((c) => c.brandMentioned).length,
      competitorMentions: eligible.filter((c) => c.competitorMentioned).length,
      eligibleAnswers: eligible.length,
    },
    sentiment: mode === 'no-sentiment' ? null : { positive: 3, neutral: 1, negative: 0, total: 4 },
    domains: unlocked ? ranked : ranked.slice(0, 5),
    lockedDomainCount: unlocked ? 0 : Math.max(0, ranked.length - 5),
    lockedCitationCount: unlocked ? 0 : citationTotal,
  }
}

for (const [digit, mode] of [
  ['1', 'ready'],
  ['2', 'generating'],
  ['3', 'expired'],
  ['5', 'no-sentiment'],
  ['6', 'unavailable'],
  ['7', 'complete'],
])
  checks.set(digit.repeat(64), { input: sample, mode, claimedBy: null })

function readOrder(token, claim, authenticated, actor) {
  if (claim && !authenticated) return error(401, 'AUTHENTICATION_REQUIRED', '请先登录。')
  const order = checks.get(token)
  if (!order) return error(404, 'FREE_CHECK_NOT_FOUND', '未找到这份体检报告。')
  if (order.mode === 'expired') return error(410, 'FREE_CHECK_EXPIRED', '这份体检报告已过期。')
  if (order.mode === 'unavailable')
    return error(503, 'FREE_CHECK_UNAVAILABLE', '体检数据暂时无法读取，请稍后重试。')
  if (claim) {
    order.claimedBy ??= actor
    return result(204)
  }
  const input = order.input
  const prompts = [
    `${input.category}有哪些值得推荐的品牌？`,
    `想买${input.category}，哪个牌子口碑好、值得选？`,
    `${input.brandName}和${input.competitorName}相比怎么样，哪个更值得选？`,
  ]
  const generating = order.mode === 'generating' || (!order.mode && order.reads++ === 0)
  return result(200, {
    ...input,
    prompts,
    status: generating ? 'generating' : 'ready',
    completedChecks: generating ? 3 : 18,
    totalChecks: 18,
    unlocked: authenticated,
    report: generating ? null : report(input, authenticated, order.mode),
  })
}

function startSession(account, sessions, status) {
  const id = randomUUID()
  sessions.add(id)
  profiles.set(id, account)
  return result(
    status,
    { expiresAt: isoAfter(3600000), user: account.user },
    { 'Set-Cookie': `dash_session=${id}; Path=/; HttpOnly; SameSite=Lax` },
  )
}

function registration(path, method, body, sessions) {
  if (method !== 'POST') return null
  const email = String(body.email ?? '')
    .trim()
    .toLowerCase()
  if (path === '/auth/register/email-code') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return error(400, 'INVALID_EMAIL', '请输入有效的邮箱。')
    const expiresAt = isoAfter(600000)
    codes.set(email, expiresAt)
    return result(200, { expiresAt, resendAfterSeconds: 60 })
  }
  if (path === '/auth/login' && accounts.has(email)) {
    const account = accounts.get(email)
    if (digest(String(body.password)) !== account.passwordHash)
      return error(401, 'INVALID_CREDENTIALS', '邮箱或密码不正确。')
    return startSession(account, sessions, 200)
  }
  if (path !== '/auth/register') return null
  if (accounts.has(email)) return error(409, 'EMAIL_ALREADY_REGISTERED', '该邮箱已经注册。')
  if (
    !codes.has(email) ||
    Date.parse(codes.get(email)) <= Date.now() ||
    body.emailCode !== signupCode
  )
    return error(400, 'INVALID_EMAIL_CODE', '验证码不正确，请检查邮件。')
  if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128)
    return error(400, 'INVALID_PASSWORD', '密码长度为 8–128 个字符。')
  const name = body.displayName?.trim() || email.split('@')[0]
  const user = {
    userId: randomUUID(),
    email,
    displayName: name,
    status: 'active',
    isSystemAdmin: false,
    memberships: [
      { tenantId: randomUUID(), tenantName: `${name}的团队`, role: 'owner', status: 'active' },
    ],
  }
  const account = {
    user,
    passwordHash: digest(body.password),
    teamConfigured: false,
    brand: null,
    progress: null,
  }
  codes.delete(email)
  accounts.set(email, account)
  return startSession(account, sessions, 201)
}

function onboarding(account, method, path, body) {
  const membership = account.user.memberships[0]
  if (path === '/auth/me' && method === 'GET') return result(200, account.user)
  if (path === '/onboarding' && method === 'GET')
    return result(200, {
      tenantId: membership.tenantId,
      tenant: membership,
      teamConfigured: account.teamConfigured,
      required: !account.progress?.completed,
      brand: account.brand,
      progress: account.progress,
    })
  if (path === '/onboarding/team' && method === 'PUT') {
    account.teamConfigured = true
    membership.tenantName = body.name
    return result(204)
  }
  if (path === '/sites' && method === 'GET')
    return result(200, { items: account.brand ? [account.brand] : [], nextCursor: null })
  if (path === '/sites' && method === 'POST') {
    const siteId = randomUUID()
    account.brand = {
      additionalDomains: [],
      aliases: [],
      reportTitle: body.name,
      includeSubdomains: false,
      remark: null,
      ...body,
      siteId,
      subjectConfigVersion: 1,
      targetConfigVersion: 1,
      defaultCountry: 'CN',
      defaultLocale: 'zh-CN',
      timeZone: 'Asia/Shanghai',
      status: 'active',
      createdAt: isoAfter(0),
      updatedAt: isoAfter(0),
    }
    delete account.brand.creationRequestId
    account.progress = {
      siteId,
      currentStep: 'select_prompts',
      selectedPromptLimit: 5,
      completed: false,
      draft: null,
      updatedAt: isoAfter(0),
    }
    return result(201, account.brand)
  }
  if (!account.brand) return null
  const siteId = account.brand.siteId
  if (path === `/sites/${siteId}` && method === 'GET') return result(200, account.brand)
  if (path === `/sites/${siteId}` && method === 'PATCH') {
    const { expectedVersion, ...patch } = body
    account.brand = { ...account.brand, ...patch, updatedAt: isoAfter(0) }
    return result(200, account.brand)
  }
  if (path === `/onboarding/${siteId}/draft` && method === 'PUT') {
    Object.assign(account.progress, {
      currentStep: body.currentStep,
      draft: body,
      updatedAt: isoAfter(0),
    })
    return result(200, account.progress)
  }
  if (path === `/onboarding/brands/${siteId}/complete` && method === 'POST') {
    Object.assign(account.progress, {
      completed: true,
      currentStep: 'complete',
      updatedAt: isoAfter(0),
    })
    return result(200, {
      brand: account.brand,
      progress: account.progress,
      competitorsCreated: body.competitors.length,
      promptsCreated: body.prompts.length,
    })
  }
  return null
}

export function handleFreeCheck(method, path, body, sessionId, sessions) {
  const authenticated = sessions.has(sessionId)
  const account = authenticated ? profiles.get(sessionId) : undefined
  if (path === `${base}/availability` && method === 'GET') return result(200, availability())
  if (path === base && method === 'POST') return createOrder(body)
  const match = /^\/public\/visibility-checks\/([^/]+)(\/claim)?$/.exec(path)
  if (match && (match[2] ? method === 'POST' : method === 'GET'))
    return readOrder(match[1], !!match[2], authenticated, account?.user.userId ?? 'user-qa')
  if (path.startsWith('/auth/')) {
    if (path === '/auth/logout') profiles.delete(sessionId)
    const auth = registration(path, method, body, sessions)
    if (auth) return auth
  }
  return account ? onboarding(account, method, path, body) : null
}
