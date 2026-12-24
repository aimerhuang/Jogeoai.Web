import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parse } from 'vue/compiler-sfc'

// 防漏改：客户页面与客户接口不出现采集渠道（12-23-domestic-channel-unify PRD 第 3 节、AC1）。
// 内容管理里的「渠道」指文章发布的媒体平台，只按下面的精确白名单放行；新增「渠道」字样时先确认属于哪一种。

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const unique = (values: Iterable<string>) => [...new Set(values)]
const matches = (text: string, pattern: RegExp) => unique(text.match(pattern) ?? [])

/** 采集含义的字样。「渠道」另行判断；独立成词的 App 一律算（旧徽标就只写「App」），根组件按白名单放行。 */
const WORDING =
  /手机\s*App|AI App|\bApp\b|(?:国内|官方)\s*API|网页端|网页节点|网页采集|桌面网页|安卓网页|移动网页|官方接口|标准采集|采集方式|备用补采/g
/** 接入方与原因码里的渠道代码。 */
const CODES =
  /\b(?:app_collector|web_collector|domestic_collector|domestic_platform|cloro(?:_android)?|web_node|consumer_web|observed_surface|api_response|CHANNEL_DISABLED|(?:APP|WEB)_[A-Z_]+)\b/g

/** 一段文字里的渠道字样与代码；allowed 是可以出现的完整片段，片段之外的「渠道」都算。 */
function channelText(text: string, allowed: readonly string[] = []): string[] {
  const rest = allowed.reduce((value, phrase) => value.replaceAll(phrase, ''), text)
  return unique([...matches(rest, WORDING), ...matches(rest, CODES), ...matches(rest, /渠道/g)])
}

// ---------- 客户页面源码 ----------

/** 后台页面与生成类型不在检查范围；其余目录（组件、组合式函数、接口层、路由）都算客户页面。 */
const isCustomerSource = (file: string) =>
  /\.(?:ts|vue)$/.test(file) &&
  !file.startsWith('src/views/Admin/') &&
  !file.startsWith('src/types/generated/')

function customerFiles(): string[] {
  const src = join(ROOT, 'src')
  return readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((name) => relative(ROOT, join(src, name)).split(sep).join('/'))
    .filter(isCustomerSource)
    .sort()
}

/** 去掉注释与类型声明，只留会运行的脚本和模板。 */
function runningCode(file: string, source: string): string {
  const script = (code = '') =>
    ts.transpileModule(code, {
      compilerOptions: {
        removeComments: true,
        verbatimModuleSyntax: true,
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
      },
    }).outputText
  if (!file.endsWith('.vue')) return script(source)
  const { descriptor } = parse(source, { filename: file, sourceMap: false })
  return [
    script(descriptor.script?.content),
    script(descriptor.scriptSetup?.content),
    (descriptor.template?.content ?? '').replace(/<!--[\s\S]*?-->/g, ''),
  ].join('\n')
}

/** 源码白名单：文件 → 允许的完整片段。内容详情的四个是文章发布渠道，其余是根组件、后台入口或分组回落。 */
const SOURCE_ALLOWED: Readonly<Record<string, readonly string[]>> = {
  // 根组件，不是文案。
  'src/main.ts': ["import App from './App.vue'", 'createApp(App)'],
  'src/views/Content/detail/components/PublicationLinkForm.vue': ['>渠道（可选）</Label>'],
  'src/views/Content/detail/components/PublicationLinkList.vue': [
    "<span>渠道 {{ link.channel || '—' }}</span>",
  ],
  'src/views/Content/detail/components/RecommendedChannels.vue': [
    '推荐发布渠道',
    '>暂无可推荐的渠道</p>',
    'aria-label="推荐渠道列表"',
  ],
  'src/views/Content/detail/logic.ts': ['`渠道名称不能超过 ${CHANNEL_MAX} 个字符`'],
  // 后台「国外大模型」页签的地址与接口，客户页面不引用。
  'src/router/routes.ts': ["path: 'cloro',"],
  'src/api/modelConfig.ts': ["'/providers/cloro'", "id === 'cloro'"],
  // 名单外模型按接入方回落分组（只有后台传入接入方）。
  'src/utils/modelGroup.ts': ["const INTERNATIONAL_PROVIDER = 'cloro'"],
}

/** 客户代码不再读写的渠道字段；点取的 `.channel` 与对象键 `channel` 只属于发布渠道。 */
const FIELDS =
  /\b(?:captureModes?|evidenceClass(?:es)?|collectionScope|targetKeys?|answerCountsByChannel|sourceGroups|sourceTrends|appSchedule|webSchedule|appEligibility|webSourceStatus|requiredWebExecutor|webCitationsTotal)\b|\.(?:provider|channels?)\b|\b(?:provider|channels?)(?=\s*:)/g
const FIELDS_ALLOWED: Readonly<Record<string, readonly string[]>> = {
  // 丢弃旧链接参数的唯一一处。
  'src/utils/legacyQuery.ts': ['captureMode', 'collectionScope', 'evidenceClass'],
  'src/views/Content/detail/logic.ts': ['.channel', 'channel'],
  'src/views/Content/detail/components/PublicationLinkForm.vue': ['.channel', 'channel'],
  'src/views/Content/detail/components/PublicationLinkList.vue': ['.channel'],
}

describe('客户页面源码不出现采集渠道', () => {
  const code = new Map(
    customerFiles().map((file) => [
      file,
      runningCode(file, readFileSync(join(ROOT, file), 'utf8')),
    ]),
  )

  it('检查范围包含客户页面、公共组件与接口层，不含后台页面和生成类型', () => {
    expect([...code.keys()]).toEqual(
      expect.arrayContaining([
        'src/views/Team/Monitoring/index.vue',
        'src/views/Prompts/index.vue',
        'src/views/ModelAnswer/index.vue',
        'src/views/FreeCheck/Report.vue',
        'src/components/common/ModelFilter.vue',
        'src/api/collection.ts',
      ]),
    )
    expect([...code.keys()].some((file) => file.startsWith('src/views/Admin/'))).toBe(false)
  })

  it('检查本身有效：能认出脚本与模板里的字样，忽略注释和类型', () => {
    const sfc = (template: string, script = '') =>
      `<script setup lang="ts">\n${script}\n</script>\n<template>${template}</template>`
    const scan = (source: string) => channelText(runningCode('sample.vue', source))
    expect(scan(sfc('<p title="手机 App">豆包</p>'))).toEqual(['手机 App'])
    expect(scan(sfc('<p>{{ text }}</p>', 'const text = `${name} · 网页端`'))).toEqual(['网页端'])
    expect(scan(sfc('<p>按采集渠道筛选</p>'))).toEqual(['渠道'])
    expect(scan(sfc('<p>App 采集</p>', "const code = 'web_collector'"))).toEqual([
      'App',
      'web_collector',
    ])
    expect(scan(sfc('<span :class="tag">App</span>'))).toEqual(['App'])
    expect(scan(sfc('<p>{{ label }}</p>', "const label = api ? '国内 API' : 'App'"))).toEqual([
      '国内 API',
      'App',
    ])
    expect(matches("const query = { provider: 'x', channel: 'app' }", FIELDS)).toEqual([
      'provider',
      'channel',
    ])
    expect(
      scan(
        sfc(
          '<!-- 官方接口 --><p>https://example.test</p>',
          "// 手机 App\n/* 渠道 */\ntype Old = 'app_collector'\nimport AppHeader from './AppHeader.vue'",
        ),
      ),
    ).toEqual([])
  })

  it('没有采集渠道的字样与代码，发布渠道只在白名单的位置出现', () => {
    const hits = [...code].flatMap(([file, text]) =>
      channelText(text, SOURCE_ALLOWED[file]).map((hit) => `${file}: ${hit}`),
    )
    expect(hits).toEqual([])
  })

  it('没有读写已去掉的渠道字段', () => {
    const hits = [...code].flatMap(([file, text]) =>
      matches(text, FIELDS)
        .filter((field) => !FIELDS_ALLOWED[file]?.includes(field))
        .map((field) => `${file}: ${field}`),
    )
    expect(hits).toEqual([])
  })

  it('白名单没有失效的条目', () => {
    const stale = [SOURCE_ALLOWED, FIELDS_ALLOWED].flatMap((list) =>
      Object.entries(list).flatMap(([file, phrases]) =>
        phrases
          .filter((phrase) => !code.get(file)?.includes(phrase))
          .map((phrase) => `${file}: ${phrase}`),
      ),
    )
    expect(stale).toEqual([])
  })

  it('旧的渠道徽标组件已删除', () => {
    for (const name of ['AppChannelBadge', 'WebChannelBadge'])
      expect(existsSync(join(ROOT, `src/components/common/${name}.vue`))).toBe(false)
  })
})

// ---------- 客户接口的夹具响应 ----------

/** 后端契约 §9.3 从客户响应里去掉的字段。 */
const REMOVED_KEYS = new Set(
  `provider providers captureMode captureModes evidenceClass evidenceClasses channel channels collectionScope
  collectionScopeVersion excludedChannels device devices deviceId app api web targetKey targetKeys
  supportedAnswerModes answerCountsByChannel sourceGroups sourceTrends evidenceBySource
  competitorGapsBySource appSchedule webSchedule appEligibility webSourceStatus requiredWebExecutor
  webCitationsTotal webProgress collectorNodeId collectorRegion rawResponseRef`.split(/\s+/),
)
/** 文章详情里允许的同名字段：发布链接的发布渠道、正文版本的写作模型服务。 */
const ARTICLE_KEYS = [
  /^\$\.publicationLinks\[\d+\]\.channel$/,
  /^\$\.(?:currentVersion|versions\[\d+\])\.provider$/,
]

function channelInBody(value: unknown, allowedKeys: readonly RegExp[] = [], at = '$'): string[] {
  if (typeof value === 'string') return channelText(value).map((hit) => `${at}: ${hit}`)
  if (Array.isArray(value))
    return value.flatMap((item, index) => channelInBody(item, allowedKeys, `${at}[${index}]`))
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, item]) => {
    const path = `${at}.${key}`
    const removed = REMOVED_KEYS.has(key) && !allowedKeys.some((pattern) => pattern.test(path))
    return [
      ...(removed ? [`${path}（已去掉的字段）`] : []),
      ...channelInBody(item, allowedKeys, path),
    ]
  })
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })

describe('客户接口的夹具响应不带采集渠道', () => {
  const SITE = '/sites/brand-a'
  let server: ChildProcess | undefined
  let base = ''
  let cookie = ''

  async function call(method: string, path: string, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    return { response, status: response.status, body: text ? JSON.parse(text) : null }
  }
  /** 请求并检查响应；状态码不符（如夹具没有实现该路径）同样算失败，避免空跑。 */
  async function check(
    method: string,
    path: string,
    { body, status = 200, allowed }: { body?: unknown; status?: number; allowed?: RegExp[] } = {},
  ) {
    const result = await call(method, path, body)
    expect({ path, status: result.status, hits: channelInBody(result.body, allowed) }).toEqual({
      path,
      status,
      hits: [],
    })
    return result.body
  }

  // 独立进程、随机端口、只用内存数据；测试结束即停止。清掉外部的夹具开关，保证默认场景。
  beforeAll(async () => {
    const port = await freePort()
    base = `http://127.0.0.1:${port}/api/v1`
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/FIXTURE/.test(key)),
    )
    server = spawn(process.execPath, ['tests/dashboard-smoke-server.mjs'], {
      cwd: ROOT,
      env: { ...env, SMOKE_PORT: String(port), FREE_CHECK_FIXTURE: '1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    await new Promise<void>((resolve, reject) => {
      server!.once('error', reject)
      server!.once('exit', (code) => reject(new Error(`夹具服务提前退出：${code}`)))
      server!.stdout!.on('data', (chunk) => {
        if (String(chunk).includes('dashboard smoke api on')) resolve()
      })
    })
    const { INITIAL_FIXTURE_PASSWORD } = await import('./password-reset-fixture.mjs')
    const login = await call('POST', '/auth/login', {
      email: 'qa@example.test',
      password: INITIAL_FIXTURE_PASSWORD,
    })
    expect(login.status).toBe(200)
    cookie = login.response.headers.get('set-cookie')!.split(';')[0]!
  }, 20000)
  afterAll(() => {
    server?.kill()
  })

  it('检查本身有效：能认出字段、代码与文案', () => {
    expect(
      channelInBody({
        platformKey: 'doubao',
        items: [{ provider: 'app_collector', message: '网页端暂不可用' }],
        reasonCode: 'APP_NOT_COLLECTED_CAPACITY',
      }),
    ).toEqual([
      '$.items[0].provider（已去掉的字段）',
      '$.items[0].provider: app_collector',
      '$.items[0].message: 网页端',
      '$.reasonCode: APP_NOT_COLLECTED_CAPACITY',
    ])
    const link = { publicationLinks: [{ channel: '搜狐号' }] }
    expect(channelInBody(link, ARTICLE_KEYS)).toEqual([])
    expect(channelInBody({ items: [link] }, ARTICLE_KEYS)).toHaveLength(1)
  })

  it.each([
    '/auth/me',
    '/sites',
    SITE,
    '/collection-targets',
    `${SITE}/targets`,
    '/team/summary',
    '/team/monitoring-config',
    '/monitoring/round-times',
    '/credits',
    '/credits/usage',
    '/plans',
    '/subscription',
    `${SITE}/competitors`,
    `${SITE}/prompts`,
    `${SITE}/prompt-groups`,
    `${SITE}/prompt-monitoring`,
    `${SITE}/collection-coverage`,
    `${SITE}/monitoring/models`,
    `${SITE}/monitoring/task-status`,
    `${SITE}/analytics/brand-dashboard`,
    `${SITE}/analytics/brand-dashboard/breakdowns`,
    `${SITE}/analytics/prompts`,
    `${SITE}/analytics/prompt-matrix`,
    `${SITE}/analytics/reputation`,
    `${SITE}/analytics/citation-domain-summary`,
    `${SITE}/article-generation/options`,
    `${SITE}/article-monitoring/summary`,
    `${SITE}/article-monitoring/evidence`,
    `${SITE}/article-monitoring/domain-rankings`,
    `${SITE}/article-monitoring/recommended-channels`,
    `${SITE}/article-monitoring/billing`,
    `${SITE}/sources`,
    `${SITE}/owned-domains`,
    `${SITE}/knowledge/items`,
    '/public/visibility-checks/availability',
    `/public/visibility-checks/${'7'.repeat(64)}`,
  ])('GET %s', async (path) => {
    await check('GET', path)
  })

  it('文章生成选项的目标平台：不透明标识加平台，每个平台一项，只列已启用的', async () => {
    const { targets } = await check('GET', `${SITE}/article-generation/options`)
    expect(targets.length).toBeGreaterThan(1)
    for (const target of targets) {
      expect(Object.keys(target).sort()).toEqual([
        'displayName',
        'engine',
        'platformKey',
        'targetId',
      ])
      expect(target.engine).toBe(target.platformKey)
    }
    const keys = targets.map((target: { platformKey: string }) => target.platformKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).not.toContain('copilot')
  })

  it('回答记录列表与每一条详情', async () => {
    const page = await check('GET', `${SITE}/monitoring/records?limit=100`)
    expect(page.items.length).toBeGreaterThan(20)
    for (const { checkId } of page.items)
      await check(
        'GET',
        `${SITE}/monitoring/records/${checkId}?snapshotToken=${encodeURIComponent(page.meta.snapshotToken)}`,
      )
  })

  it('文章列表、详情与文章创作：只保留发布渠道与写作模型服务两类同名字段', async () => {
    const { items } = await check('GET', `${SITE}/articles?limit=100`)
    expect(items.length).toBeGreaterThan(5)
    const channels: string[] = []
    for (const { articleId } of items) {
      const detail = await check('GET', `${SITE}/articles/${articleId}`, { allowed: ARTICLE_KEYS })
      for (const link of detail.publicationLinks) if (link.channel) channels.push(link.channel)
    }
    expect(channels).toEqual(expect.arrayContaining(['搜狐号', '微信公众号']))
    await check('GET', `${SITE}/article-studio/prepare?promptId=p1`)
    await check('GET', `${SITE}/article-studio/generations/d7000000-0000-4000-8000-000000000001`)
  })

  it('旧的采集渠道参数被忽略，不报错也不改变结果', async () => {
    const plain = await check('GET', `${SITE}/sources`)
    for (const scope of ['app', 'web', 'unknown'])
      expect(await check('GET', `${SITE}/sources?collectionScope=${scope}`)).toEqual(plain)
    await check('GET', `${SITE}/owned-domains?collectionScope=unknown`)
  })

  it('预估、保存与错误提示', async () => {
    const targets = await check('GET', `${SITE}/targets`)
    const platforms = targets.platforms.map(
      (row: { platformKey: string; enabled: boolean; frequency: string | null }) => ({
        platformKey: row.platformKey,
        enabled: row.enabled,
        frequency: row.frequency ?? 'daily',
      }),
    )
    await check('POST', `${SITE}/targets/estimate`, { body: { platforms } })
    await check('POST', '/team/monitoring-config/estimate', { body: { platforms } })
    await check('POST', `${SITE}/prompt-monitoring/estimate`, {
      body: { newPromptCount: 5, domesticIneligibleCount: 2 },
    })
    const expectedVersion = targets.configVersion
    await check('PUT', `${SITE}/targets`, { body: { expectedVersion, targets: [] }, status: 409 })
    await check('PUT', `${SITE}/targets`, {
      body: { expectedVersion: 999, platforms },
      status: 409,
    })
    const all = platforms.map((row: object) => ({ ...row, enabled: true }))
    await check('PUT', `${SITE}/targets`, {
      body: { expectedVersion, platforms: all },
      status: 400,
    })
    await check('PUT', `${SITE}/targets`, { body: { expectedVersion, platforms } })
    await check('POST', `${SITE}/prompts`, { body: { content: '哪个牌子好' }, status: 201 })
    await check('PATCH', `${SITE}/prompts/p1`, { body: { platformKeys: ['none'] }, status: 400 })
  })

  it('采集完成度各场景只返回对外原因码', async () => {
    const { answerCoverage } = await import('./answer-records-fixture.mjs')
    const scenarios = 'done credit not_started paused no_platforms missing waiting running'.split(
      ' ',
    )
    for (const scenario of scenarios) {
      const coverage = answerCoverage(scenario)
      expect(channelInBody(coverage)).toEqual([])
      for (const { reasonCode } of coverage.platforms.flatMap((platform) => platform.missing))
        expect(reasonCode ?? 'PLATFORM_UNAVAILABLE').toMatch(
          /^(?:NOT_COLLECTED_[A-Z]+|PLATFORM_UNAVAILABLE)$/,
        )
    }
  })
})
