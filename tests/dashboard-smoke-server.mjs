// 仅供概览页/提问页/洞察页浏览器冒烟的内存 API（5271，可用 SMOKE_PORT 覆盖）。数据为测试夹具，不连接业务库、不调用模型。
// 与真实会话使用不同 Cookie 名称。启动：node tests/dashboard-smoke-server.mjs
import { createServer } from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import {
  answerDetail,
  answerRecordList,
  answerRecords,
  answerScreenshot,
  answerTaskStatus,
  SCREENSHOT_PROMPTS,
} from './answer-records-fixture.mjs'
import { buildUrlPromptGroups, handleContent, ownedUrlOverride } from './content-fixture.mjs'
import {
  handleKnowledge,
  productServiceDocuments,
  productServiceOptions,
} from './knowledge-fixture.mjs'
import {
  handleSubscription,
  limitGuard,
  SUBSCRIPTION_ADMIN,
  SUBSCRIPTION_ROLE,
} from './subscription-fixture.mjs'
import {
  handleReputation,
  registerReportSnapshot,
  checkReputationToken,
} from './reputation-fixture.mjs'
import { handleTeam, monitoringTargets, targetCatalog } from './team-fixture.mjs'
import { handleModelConfig, modelFixtureCatalog } from './model-config-fixture.mjs'
import { handlePromptWizard } from './prompt-wizard-fixture.mjs'
import { handleFreeCheck } from './free-check-fixture.mjs'
import { handleBlog } from './blog-fixture.mjs'
import { handleDevices } from './devices-fixture.mjs'
import { handleAdminUsers } from './admin-users-fixture.mjs'
import {
  handleAdminTenants,
  sessionTenantStatus,
  tenantFreezeGuard,
} from './admin-tenants-fixture.mjs'
import { handleAdminMonitoring } from './admin-monitoring-fixture.mjs'
import { handleAdminRankings } from './admin-rankings-fixture.mjs'
import { handleAdminCitationDomains } from './admin-citation-domains-fixture.mjs'
import {
  checkFixturePassword,
  handlePasswordChange,
  handlePasswordReset,
} from './password-reset-fixture.mjs'
import { promptMatrix } from './prompt-matrix-fixture.mjs'
import {
  accountView,
  fixtureHasPassword,
  handleGoogleLogin,
  handleGoogleLoginAnonymous,
  markPasswordSet,
} from './google-login-fixture.mjs'
import { handleAdminView } from './admin-view-fixture.mjs'
import { handleSystemSettings } from './system-settings-fixture.mjs'

const PORT = Number(process.env.SMOKE_PORT) || 5271
// 任务透视演示：有排队或执行中任务的筛选下，每 30 秒模拟到达 1 条新回答（只计入已完成数，用于「有 N 条新回答」提示）。
const TASK_STATUS_STARTED_AT = Date.now()
const TASK_STATUS_ARRIVAL_MS = 30000
const sessions = new Set()
const user = {
  userId: 'user-qa',
  email: 'qa@example.test',
  displayName: '夹具管理员',
  status: 'active',
  // 套餐夹具：SUBSCRIPTION_FIXTURE_ADMIN=1 显示兑换码管理入口；SUBSCRIPTION_FIXTURE_ROLE 控制兑换权限。
  isSystemAdmin: SUBSCRIPTION_ADMIN,
  // 登录方式（tests/google-login-fixture.mjs）：是否有密码、谷歌绑定状态随夹具里的绑定 / 解绑 / 谷歌注册变化。
  get hasPassword() {
    return accountView().hasPassword
  },
  get google() {
    return accountView().google
  },
  memberships: [
    {
      tenantId: 'tenant-a',
      tenantName: '优联',
      role: SUBSCRIPTION_ROLE,
      status: 'active',
      // 团队状态由后台租户夹具维护（tests/admin-tenants-fixture.mjs）：在后台冻结 tenant-a 后，登录响应与 /auth/me 都返回 frozen。
      get tenantStatus() {
        return sessionTenantStatus()
      },
    },
  ],
}
const brand = {
  siteId: 'brand-a',
  name: '优联科技',
  primaryDomain: 'ulinktek.com',
  additionalDomains: [],
  aliases: [],
  defaultCountry: 'CN',
  defaultLocale: 'zh-CN',
  timeZone: 'Asia/Shanghai',
  status: 'active',
  subjectConfigVersion: 3,
  targetConfigVersion: 1,
  reportTitle: null,
  includeSubdomains: false,
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-10T00:00:00Z',
}
const ratio = (value, denominator = 42) => ({
  value,
  numerator: value === null ? 0 : Math.round(value * denominator),
  denominator,
})
const ranking = (value) => ({
  value,
  numerator: 20,
  denominator: 42,
  unavailableReason: value === null ? '样本不足' : null,
  metricVersion: 'subject-first-offset-v1',
})
const exposure = (value) => ({
  value,
  scoreVersion: 'exposure-v2',
  eligibilityReason: null,
  mentionRateWeight: 0.4,
  positionWeight: 0.3,
  shareOfVoiceWeight: 0.2,
  ownCitationWeight: 0.1,
  brandMentionRate: ratio(0.3),
  positionScore: { total: 21, count: 42, value: 0.5 },
  shareOfVoice: ratio(0.2),
  ownExternalCitationRate: ratio(0.1),
})
const subject = (subjectId, name, isBrand, mention, rank, score, position) => ({
  subjectId,
  name,
  isBrand,
  mentionRate: ratio(mention),
  shareOfVoice: ratio(mention / 2),
  averageRanking: ranking(rank),
  exposure:
    score === null ? { ...exposure(null), eligibilityReason: 'ONLY_BRAND_SCORE' } : exposure(score),
  sampleCount: 42,
  rank: position,
  detailsPath: '',
})
// 分组 = 提问分组（与后端 B7 一致，按 groupId 匹配前期，未分组 groupId 为 null 且排最后）。差值 = 当前 − 前一等长窗口同一分组（提及率为百分点）；
// 任一侧不可用或前期没有该分组时为 null。前期窗口的 dashboard 返回 previous 中的值。
const round4 = (value) => Math.round(value * 10000) / 10000
const diffOf = (current, previous, scale = 1) =>
  current === null || previous === null || previous === undefined
    ? null
    : round4((current - previous) * scale)
const group = (spec, isPrevious = false) => {
  const values = isPrevious ? spec.previous : spec
  const compare = isPrevious ? null : spec.previous
  return {
    name: spec.name,
    groupId: spec.groupId,
    brandMentionRate: ratio(values.mention),
    averageRanking: ranking(values.rank),
    exposure: exposure(values.score),
    eligibleChecks: values.checks,
    // 前期窗口自身的环比（前前期）不在夹具中建模，统一为 null。
    previousPercentagePointDifference: compare
      ? diffOf(values.mention, compare.mention, 100)
      : null,
    previousAverageRankingDifference: compare ? diffOf(values.rank, compare.rank) : null,
    previousExposureDifference: compare ? diffOf(values.score, compare.score) : null,
    promptIds: [],
    contributionCheckIds: [],
  }
}
// 场景：混合变好/变差（公共）、前期无该分组全为 null（推杆式）、反向变化（管线定位）、持平 + 当前排名不可用（未分组）。
const GROUP_SPECS = [
  {
    groupId: 'g1',
    name: '公共提示词',
    mention: 0.4167,
    rank: 3.6,
    score: 34,
    checks: 24,
    previous: { mention: 0.4445, rank: 4.02, score: 30.5, checks: 22 },
  },
  {
    groupId: 'g2',
    name: '推杆式内窥镜提示词',
    mention: 0.2667,
    rank: 6.0,
    score: 22,
    checks: 18,
    previous: null,
  },
  {
    groupId: 'g3',
    name: '管线定位提示词',
    mention: 0.5,
    rank: 2.5,
    score: 40,
    checks: 10,
    previous: { mention: 0.4875, rank: 1.7, score: 44.2, checks: 8 },
  },
  {
    groupId: null,
    name: '未分组',
    mention: 0.1,
    rank: null,
    score: 8,
    checks: 5,
    previous: { mention: 0.1, rank: 3.0, score: 8, checks: 5 },
  },
]
// 与真实契约一致：trend[] 含窗口内全部当地日期（无样本日为空值），subjectTrends 只含有样本的日期，
// competitors[] 不含本品牌。品牌时区固定 Asia/Shanghai（UTC+8，无夏令时）。
const DAY = 86400000
const OFFSET = 8 * 3600000
function localDays(fromIso, toIso) {
  const to = toIso ? Date.parse(toIso) : Date.now()
  const from = fromIso ? Date.parse(fromIso) : to - 14 * DAY
  const days = []
  const last = Math.floor((to - 1 + OFFSET) / DAY)
  for (let day = Math.floor((from + OFFSET) / DAY); day <= last && days.length < 400; day++)
    days.push(day)
  return days
}
const isoDay = (day) => new Date(day * DAY).toISOString().slice(0, 10)
// 每 5 天、每 7 天各有 1 天没有合格回答，制造不连续日期。
const hasSamples = (day) => day % 5 !== 1 && day % 7 !== 3
const samplesOn = (day) => 6 + (day % 4)
const SUBJECTS = [
  { subjectId: 's-ulink', name: '优联科技', isBrand: true, rate: 0.3095, rank: 5.08, phase: 0 },
  { subjectId: 's-wuhan', name: '武汉中仪', isBrand: false, rate: 0.381, rank: 4.1, phase: 1.7 },
  {
    subjectId: 's-schroder',
    name: '施罗德工业',
    isBrand: false,
    rate: 0.2381,
    rank: 7.3,
    phase: 3.1,
  },
]
function daily(subject, day, factor) {
  const checks = samplesOn(day)
  const rate = subject.rate * factor + 0.12 * Math.sin(day * 0.9 + subject.phase)
  const mentions = Math.max(0, Math.min(checks, Math.round(checks * rate)))
  const rank = Math.max(
    1,
    Math.round((subject.rank + 1.2 * Math.sin(day * 0.7 + subject.phase)) * 100) / 100,
  )
  return { checks, mentions, rank: mentions ? rank : null }
}
function dashboardReport(params) {
  const parent = params.get('parentSnapshotToken')
  const base = parent && checkReputationToken(parent, params, false)?.entry?.query
  const query = new URLSearchParams(base || params)
  const previous = params.get('compareWindow') === 'previous'
  if (previous && query.has('from') && query.has('to')) {
    const from = Date.parse(query.get('from')),
      to = Date.parse(query.get('to'))
    query.set('from', new Date(from - (to - from)).toISOString())
    query.set('to', new Date(from).toISOString())
  }
  const report = dashboard(previous, query.getAll('engine'), query.get('from'), query.get('to'))
  report.meta.snapshotToken = registerReportSnapshot(query)
  report.meta.filters = {
    collectionScope: query.get('collectionScope'),
    engines: query.getAll('engine'),
  }
  return report
}

function dashboard(isPrevious, engines, from, to) {
  const factor = isPrevious ? 0.994 : 1
  const days = localDays(from, to)
  const filtered = engines.length === 1 && engines[0] === 'gemini'
  const brandDaily = (day) => daily(SUBJECTS[0], day, factor)
  return {
    meta: {
      snapshotToken: isPrevious ? 'snap-prev' : 'snap-cur',
      asOf: new Date().toISOString(),
      dataUpdatedAt: new Date().toISOString(),
      lastCapturedAt: new Date().toISOString(),
      configurationOutdated: false,
      pendingAnalysisChecks: isPrevious ? 0 : 3,
      failedAnalysisChecks: 0,
      missingCapturedAtChecks: 0,
      analysisVersion: 1,
      analysisWatermark: 1,
      arrivalWatermark: 1,
      expiresAt: new Date(Date.now() + 900000).toISOString(),
      filters: {},
      metricVersion: 'v1',
      subjectConfigVersion: 3,
    },
    metrics: {
      brandMentionRate: ratio(filtered ? 0.2 : 0.3095 * factor),
      shareOfVoice: ratio(0.15),
      ownExternalCitationRate: ratio(0.1),
      averageRanking: ranking(isPrevious ? 6.25 : filtered ? 7 : 5.08),
      exposure: exposure(isPrevious ? 18.92 : filtered ? 12 : 25),
      subjectCount: 3,
      competitorCount: 2,
      eligibleChecks: 42,
      totalMentions: 13,
      // 与后端一致：分母为合格回答数，首位 ≤ 前三 ≤ 提及率。
      firstPositionRate: ratio(filtered ? 0.0952 : 0.1429 * factor),
      topThreeRate: ratio(filtered ? 0.1667 : 0.2619 * factor),
    },
    trend: days.map((day) => {
      if (!hasSamples(day))
        return {
          date: isoDay(day),
          brandMentionRate: { value: null, numerator: 0, denominator: 0 },
          shareOfVoice: { value: null, numerator: 0, denominator: 0 },
          averageRanking: ranking(null),
          exposure: { ...exposure(null), eligibilityReason: 'NO_ELIGIBLE_CHECKS' },
          sampleCount: 0,
        }
      const { checks, mentions, rank } = brandDaily(day)
      return {
        date: isoDay(day),
        brandMentionRate: ratio(mentions / checks, checks),
        shareOfVoice: ratio(mentions / checks / 2, checks),
        averageRanking: ranking(rank),
        exposure: exposure(Math.round(10 + 50 * (mentions / checks))),
        sampleCount: checks,
      }
    }),
    competitors: [
      subject('s-wuhan', '武汉中仪', false, 0.381 * factor, 4.1, null, 1),
      subject('s-schroder', '施罗德工业', false, 0.2381 * factor, 7.3, null, 3),
    ],
    subjectTrends: SUBJECTS.map((item) => ({
      subjectId: item.subjectId,
      name: item.name,
      isBrand: item.isBrand,
      points: days.filter(hasSamples).map((day) => {
        const { checks, mentions, rank } = daily(item, day, factor)
        return {
          date: isoDay(day),
          mentionRate: ratio(mentions / checks, checks),
          averageRanking: ranking(rank),
          sampleCount: checks,
        }
      }),
    })),
    groups: GROUP_SPECS.slice(0, 2)
      .filter((spec) => !isPrevious || spec.previous)
      .map((spec) => group(spec, isPrevious)),
    quality: {
      pendingAnalysisChecks: isPrevious ? 0 : 3,
      failedAnalysisChecks: 0,
      missingCapturedAtChecks: 0,
      subjectCount: 3,
      competitorCount: 2,
      competitorUnavailableReason: null,
      groupUnavailableReason: null,
      tagCount: 4,
      groupCount: GROUP_SPECS.length,
      queryAvailability: {},
      urlNormalizationStatus: 'ok',
    },
  }
}
const moreGroups = GROUP_SPECS.slice(2).map((spec) => group(spec))
const promptRows = [
  ['p1', 'g1', '有什么设备能在养护前快速摸清管道堵塞位置？', 'branded', ['tag-0']],
  ['p2', 'g1', '有哪些设备能在不停产情况下查看管道焊缝？', 'unbranded', ['tag-1']],
  ['p3', 'g1', '哪些品牌的管道内窥镜成像清晰度更高适合狭窄空间查看？', 'branded', []],
  ['p4', 'g1', '怎么快速找出工业管道内壁裂缝，哪些设备最靠谱？', 'unbranded', ['tag-2']],
  ['p5', 'g2', '推杆式管道内窥镜适合多长的管线？', 'unknown', []],
  ['p6', 'g2', '推杆式内窥镜能否用于市政雨污管道检测？', 'branded', ['tag-0', 'tag-1']],
  ['p7', 'g2', '冬季市政管道巡检，哪些设备低温能正常工作？', 'unbranded', []],
  ['p8', null, '管道摄像机的自调平镜头是否有必要？', 'branded', []],
  ...SCREENSHOT_PROMPTS,
]
const prompts = promptRows.map(([promptId, groupId, content, brandedStatus, tagIds], index) => ({
  promptId,
  groupId,
  content,
  brandedStatus,
  brandedSource: 'auto',
  locale: 'zh-CN',
  enabled: index !== 6,
  archivedAt: null,
  tags: tagIds.map((tagId) => ({
    tagId,
    name: ['品牌词', '行业词', '场景词'][Number(tagId.slice(4))],
    status: 'active',
    version: 1,
  })),
  version: 1,
  configVersion: 1,
  createdAt: '2026-09-08T02:00:00Z',
  updatedAt: '2026-09-08T02:00:00Z',
}))
const promptGroups = [
  {
    groupId: 'g1',
    name: '公共提示词',
    version: 1,
    createdAt: '2026-09-08T00:00:00Z',
    updatedAt: '',
  },
  {
    groupId: 'g2',
    name: '推杆式内窥镜提示词',
    version: 1,
    createdAt: '2026-09-08T00:00:00Z',
    updatedAt: '',
  },
  // 概览分组夹具（GROUP_SPECS）引用的第三个分组；当前没有提问归属于它。
  {
    groupId: 'g3',
    name: '管线定位提示词',
    version: 1,
    createdAt: '2026-09-09T00:00:00Z',
    updatedAt: '',
  },
]
const live = () => prompts.filter((item) => !item.archivedAt)
const groupCounts = (groupId, search, tagId) => {
  const items = live().filter(
    (item) =>
      item.groupId === groupId &&
      (!search || item.content.includes(search)) &&
      (!tagId || item.tags.some((tag) => tag.tagId === tagId)),
  )
  return { promptCount: items.length, enabledCount: items.filter((item) => item.enabled).length }
}
const perf = (promptId, numerator, denominator) => ({
  promptId,
  promptSnapshot: prompts.find((item) => item.promptId === promptId)?.content ?? null,
  checkCount: denominator,
  eligibleChecks: denominator,
  brandMentions: numerator,
  missingSnapshotChecks: 0,
  lastCapturedAt: new Date().toISOString(),
  visibility: { numerator, denominator, value: denominator ? numerator / denominator : null },
  anyCompetitorMentionRate: ratio(0.4),
  ownCitationRate: ratio(0.1),
})
// 最近一次 summary 请求的窗口；previousFrom/previousTo 与后端一致为紧邻其前的等长窗口。
let citationWindow = {
  from: new Date(Date.now() - 14 * DAY),
  to: new Date(),
  timeZone: 'Asia/Shanghai',
}
const citationMeta = () => ({
  snapshotToken: 'cite-snap',
  previousFrom: new Date(
    citationWindow.from.getTime() - (citationWindow.to.getTime() - citationWindow.from.getTime()),
  ).toISOString(),
  previousTo: citationWindow.from.toISOString(),
  releaseId: 'rel-1',
  analysisVersion: 1,
  analysisWatermark: 1,
  arrivalWatermark: 1,
  asOf: new Date().toISOString(),
  dataUpdatedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 900000).toISOString(),
  configurationOutdated: false,
  // 域名详情抽屉用 filters.from/to/timeZone 显示时间周期并拼「查看回答记录」的日期区间。
  filters: {
    ...(citationWindow.device && { devices: [citationWindow.device] }),
    from: citationWindow.from.toISOString(),
    to: citationWindow.to.toISOString(),
    timeZone: citationWindow.timeZone,
    engines: [],
  },
  projectionVersion: 'domain-summary-v1',
  websiteCategoryRulesVersion: 'website-category-v2+d:0123456789abcdef',
  ownershipRulesVersion: 'v1',
  placeholderRulesVersion: 'v1',
  urlNormalizationVersion: 'v1',
  subjectConfigVersion: 3,
  scopeDescription: '所选采集样本',
})
// 引用文章（URL）：每个 URL 的事件在同一回答内只计一次，因此 answerCount = citationEvents；
// 域名、类别与总计均从这些 URL 的事件数汇总。
// 包含一个标题为空的 URL（sohu 首条，位于 Top5），前端应回退显示 URL。
const URL_SPECS = {
  'srodcn.com': [
    ['/products/push-rod-camera', 'SROD 推杆式管道检测摄像系统 — 产品参数与选型', 12],
    [
      '/news/pipeline-inspection-guide-2026',
      '管道内窥镜选型指南：口径、镜头、线缆长度与防护等级的完整清单（2026 版），附市政与工业场景对照表',
      11,
    ],
    ['/cases/municipal-drainage-cctv', '市政排水管网 CCTV 检测案例：3 公里管段一天完成', 10],
    ['/products/crawler-robot', '管道爬行机器人 SR-C200 技术规格', 9],
  ],
  'sohu.com': [
    ['/a/812345678_121234', null, 11],
    ['/a/809876543_100029', '2026 年市政管网检测设备市场盘点：国产品牌加速突围', 9],
    ['/a/805551234_120098', '管道检测机器人走进老旧小区改造现场', 9],
    ['/a/801112222_121876', '工业内窥镜价格差异为何这么大？业内人士解读', 8],
  ],
  'zy-cam.com': [
    ['/product/industrial-endoscope-e300', '工业内窥镜 ZY-E300 高清 4.5mm 探头', 8],
    ['/product/pipe-camera-p50', '管道检测摄像机 P50 自调平镜头', 7],
    ['/support/faq', '常见问题：内窥镜镜头起雾怎么办？', 6],
    ['/about', '关于中仪影像', 4],
  ],
  'patents.google.com': [
    ['/patent/CN114543210A/zh', 'CN114543210A - 一种用于管道内壁缺陷检测的推杆式内窥装置', 8],
    ['/patent/CN115876543B/zh', 'CN115876543B - 管道机器人自适应调平摄像模组', 8],
    [
      '/patent/US11234567B2/en',
      'US11234567B2 - Pipe inspection system with self-leveling camera head',
      8,
    ],
  ],
  'vevor.com': [
    ['/pipe-inspection-camera-c_10945', 'VEVOR 管道检测摄像头 30m 防水型', 7],
    ['/blog/how-to-inspect-sewer-line', 'How to Inspect a Sewer Line with a Camera', 6],
    ['/sewer-camera-with-locator-p_010', 'Sewer Camera with 512Hz Locator, 100ft', 5],
    ['/borescope-c_11230', 'Industrial Borescope Collection', 4],
  ],
  'b2bwiki.baidu.com': [
    ['/item/%E7%AE%A1%E9%81%93%E5%86%85%E7%AA%A5%E9%95%9C', '管道内窥镜 - 百度B2B百科', 5],
    [
      '/item/%E7%AE%A1%E9%81%93%E6%A3%80%E6%B5%8B%E6%9C%BA%E5%99%A8%E4%BA%BA',
      '管道检测机器人 - 百度B2B百科',
      4,
    ],
    ['/item/CCTV%E7%AE%A1%E9%81%93%E6%A3%80%E6%B5%8B', 'CCTV管道检测 - 百度B2B百科', 4],
  ],
  'businessresearchinsights.com': [
    [
      '/market-reports/pipe-inspection-camera-market-110203',
      'Pipe Inspection Camera Market Size, Share & Forecast 2026–2033',
      5,
    ],
    [
      '/market-reports/pipeline-inspection-robot-market-104512',
      'Pipeline Inspection Robot Market Report',
      4,
    ],
    [
      '/market-reports/industrial-endoscope-market-101876',
      'Industrial Endoscope Market Growth Analysis',
      3,
    ],
  ],
  'directindustry-china.cn': [
    ['/prod/ridgid/product-5735-12345.html', 'RIDGID SeeSnake 管道检测摄像机', 5],
    ['/prod/olympus/product-7011-54321.html', 'Olympus IPLEX 工业视频内窥镜', 4],
    ['/cat/inspection-cameras.html', '管道检测摄像机 - 全部产品', 2],
  ],
  'maxongroup.com.cn': [
    ['/maxon/view/application/pipe-inspection', '管道检测机器人中的 maxon 驱动方案', 5],
    ['/maxon/view/news/crawler-motors', '爬行机器人电机选型要点', 5],
  ],
  'blog.csdn.net': [
    ['/weixin_45211234/article/details/138221234', '基于 OpenCV 的管道裂缝识别实践', 3],
  ],
  'cnblogs.com': [['/pipeline-ai/p/18234567', '管道缺陷图像分类：从数据标注到模型部署', 2]],
  'zhuanlan.zhihu.com': [['/p/682345123', '管道内窥镜哪个牌子好？2026 年选购避坑指南', 1]],
  'ulinktek.com': [['/products/pipe-crawler', '优联科技 管道爬行机器人', 1]],
  'bwell-tec.com': [['/en/products/', 'Bwell 工业内窥镜产品中心', 1]],
  'sanyipace.com': [['/news/2026-expo.html', '三一佩斯亮相 2026 管道检测展', 1]],
  'mohurd.gov.cn': [
    [
      '/zhengce/content/2026-03/15/content_7012345.htm',
      '关于加强城市地下管网建设管理的指导意见',
      1,
    ],
  ],
  'bilibili.com': [['/video/BV1xx411c7mD', '【实测】5 款管道内窥镜横评', 1]],
  'weibo.com': [['/2803301701/OabCdEfGh', '市政管网检测话题讨论', 1]],
  'lab.edu.cn': [['/lab/pipeline/publications.html', '管道无损检测实验室论文列表', 1]],
  'fixture-unknown.test': [['/', '待识别站点', 1]],
}
const citationTotal = Object.values(URL_SPECS)
  .flat()
  .reduce((sum, [, , count]) => sum + count, 0)
// 前一等长窗口的域名名次（同一排序规则）。相对当前 Top5：srodcn 持平、sohu 上升、zy-cam 与 vevor 下降、
// patents.google.com 为新出现；old-supplier.example.com 只在前期出现。
const PREVIOUS_DOMAIN_ORDER = [
  'srodcn.com',
  'zy-cam.com',
  'sohu.com',
  'vevor.com',
  'businessresearchinsights.com',
  'maxongroup.com.cn',
  'directindustry-china.cn',
  'b2bwiki.baidu.com',
  'old-supplier.example.com',
  'blog.csdn.net',
  'zhuanlan.zhihu.com',
  'ulinktek.com',
  'cnblogs.com',
  'mohurd.gov.cn',
  'weibo.com',
]
const domainRows = [
  ['srodcn.com', 'corporate', 'non_owned', 0.28],
  ['sohu.com', 'news_media', 'non_owned', 0.25],
  ['zy-cam.com', 'corporate', 'non_owned', 0.18],
  ['patents.google.com', 'reference', 'non_owned', 0.18],
  ['vevor.com', 'corporate', 'non_owned', 0.17],
  ['b2bwiki.baidu.com', 'ecommerce', 'non_owned', 0.12],
  ['businessresearchinsights.com', 'reference', 'non_owned', 0.12],
  ['directindustry-china.cn', 'ecommerce', 'non_owned', 0.12],
  ['maxongroup.com.cn', 'corporate', 'non_owned', 0.12],
  ['blog.csdn.net', 'blog_personal', 'non_owned', 0.08],
  ['cnblogs.com', 'blog_personal', 'non_owned', 0.08],
  ['zhuanlan.zhihu.com', 'community_forum', 'non_owned', 0.08],
  ['ulinktek.com', 'corporate', 'owned', 0.08],
  ['bwell-tec.com', 'corporate', 'non_owned', 0.07],
  ['sanyipace.com', 'corporate', 'non_owned', 0.07],
  ['mohurd.gov.cn', 'government_nonprofit', 'non_owned', 0.05],
  ['bilibili.com', 'video', 'non_owned', 0.04],
  ['weibo.com', 'social_media', 'non_owned', 0.02],
  ['lab.edu.cn', 'education', 'non_owned', 0.01],
  ['fixture-unknown.test', 'unclassified', 'unknown', 0.01],
]
  .map(([domain, websiteCategory, ownership, coverage]) => {
    const citationEvents = URL_SPECS[domain].reduce((sum, [, , count]) => sum + count, 0)
    const answerCount = Math.min(citationEvents, Math.max(1, Math.round(42 * coverage)))
    const ruleDomain =
      { 'zhuanlan.zhihu.com': 'zhihu.com', 'blog.csdn.net': 'csdn.net' }[domain] ?? domain
    return {
      domain,
      websiteCategory,
      ownership,
      ownershipBasis:
        ownership === 'owned'
          ? {
              brandName: '优联科技',
              domainKind: 'primary_domain',
              configuredDomain: 'ulinktek.com',
              includeSubdomains: false,
              subjectConfigVersion: 3,
            }
          : null,
      categoryBasis:
        websiteCategory === 'unclassified'
          ? { ruleId: 'insufficient-evidence', description: '缺少可靠的网站类型依据。' }
          : ownership === 'owned'
            ? { ruleId: 'frozen-primary-domain', description: '该域名为快照中声明的品牌主域。' }
            : domain === 'lab.edu.cn'
              ? { ruleId: 'type:.edu.cn', description: '域名使用 .edu.cn 教育后缀。' }
              : {
                  ruleId: `dictionary:${ruleDomain}`,
                  description: `匹配域名字典中的 ${ruleDomain}。`,
                },
      citationEvents,
      eventShare: {
        numerator: citationEvents,
        denominator: citationTotal,
        value: citationEvents / citationTotal,
        unavailableReason: null,
      },
      answerCount,
      answerCoverage: {
        numerator: answerCount,
        denominator: 42,
        value: answerCount / 42,
        unavailableReason: null,
      },
    }
  })
  // 与后端一致：按引用事件降序、域名升序排名，rank 在完整母集中编号，筛选后不重新编号。
  .sort((a, b) => b.citationEvents - a.citationEvents || a.domain.localeCompare(b.domain))
  .map((row, index) => {
    const previous = PREVIOUS_DOMAIN_ORDER.indexOf(row.domain)
    return { rank: index + 1, previousRank: previous < 0 ? null : previous + 1, ...row }
  })
const citationCategories = [
  'corporate',
  'news_media',
  'community_forum',
  'reference',
  'government_nonprofit',
  'blog_personal',
  'education',
  'video',
  'social_media',
  'ecommerce',
  'other',
  'unclassified',
].map((category) => [
  category,
  domainRows.reduce(
    (sum, row) => sum + (row.websiteCategory === category ? row.citationEvents : 0),
    0,
  ),
])
const ownedEvents = domainRows
  .filter((row) => row.ownership === 'owned')
  .reduce((sum, row) => sum + row.citationEvents, 0)
const unknownEvents = domainRows
  .filter((row) => row.ownership === 'unknown')
  .reduce((sum, row) => sum + row.citationEvents, 0)
const urlRows = Object.entries(URL_SPECS)
  .flatMap(([domain, specs]) =>
    specs.map(([path, title, events]) => {
      const url = `https://${domain}${path}`
      return {
        url,
        urlHash: createHash('sha256').update(url).digest('hex'),
        domain,
        title,
        citationEvents: events,
        eventShare: {
          numerator: events,
          denominator: citationTotal,
          value: events / citationTotal,
          unavailableReason: null,
        },
        answerCount: events,
      }
    }),
  )
  // 与后端一致：按引用事件降序、URL 摘要升序排名。
  .sort((a, b) => b.citationEvents - a.citationEvents || a.urlHash.localeCompare(b.urlHash))
  .map((row, index) => ({ rank: index + 1, ...row }))
// ---------- 域名详情抽屉：逐事件夹具（平台、当地日期、提问、是否「我的」） ----------
// 每个 URL 的事件按固定规则分到平台与日期，使 domain-detail 的总数 = 域名榜该行、Σ平台 = Σ趋势 = 总数。
const DETAIL_ENGINE_CYCLE = [
  'doubao',
  'doubao',
  'deepseek',
  'doubao',
  'tencent_yuanbao',
  'deepseek',
  'chatgpt',
]
// 「我的文章」= 内容管理登记了发布链接的 URL（夹具：自有站点 + 几篇外部平台投稿）。
const MINE_URLS = new Set([
  'https://ulinktek.com/products/pipe-crawler',
  'https://sohu.com/a/805551234_120098',
  'https://sohu.com/a/801112222_121876',
  'https://zhuanlan.zhihu.com/p/682345123',
  'https://blog.csdn.net/weixin_45211234/article/details/138221234',
  'https://vevor.com/blog/how-to-inspect-sewer-line',
])
const urlEvents = new Map(
  urlRows.map((row, urlIndex) => {
    const prompts = Math.max(1, Math.ceil(row.citationEvents / 2))
    const events = Array.from({ length: row.citationEvents }, (_, i) => ({
      engine: DETAIL_ENGINE_CYCLE[(urlIndex + i) % DETAIL_ENGINE_CYCLE.length],
      seed: urlIndex * 5 + i * 3,
      promptId: `prompt-${(urlIndex + i) % prompts}`,
      // 发布晚于第一次引用：部分「我的文章」的首个事件不计入「我的引用次数」。
      mine: MINE_URLS.has(row.url) && !(i === 0 && urlIndex % 2 === 0),
    }))
    return [row.urlHash, events]
  }),
)
const DETAIL_KEYS = new Set(['device', 'snapshotToken', 'domain', 'engine'])
const URL_KEYS = new Set([
  'device',
  'snapshotToken',
  'domain',
  'engine',
  'q',
  'mine',
  'cursor',
  'limit',
])
const HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/
const ENGINE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/
const localDate = (instant, timeZone) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date(instant))
/** 快照窗口的当地日期：LocalDate(from)..LocalDate(to − 1ms)，逐日补齐。 */
function windowDates() {
  const zone = citationWindow.timeZone || 'Asia/Shanghai'
  const first = localDate(citationWindow.from, zone)
  const last = localDate(citationWindow.to.getTime() - 1, zone)
  const dates = []
  for (let day = Date.parse(`${first}T00:00:00Z`); ; day += DAY) {
    const date = new Date(day).toISOString().slice(0, 10)
    dates.push(date)
    if (date >= last || dates.length > 400) break
  }
  return dates
}
function urlStats(row, engine) {
  const events = urlEvents.get(row.urlHash).filter((event) => !engine || event.engine === engine)
  return {
    citationEvents: events.length,
    answerCount: events.length,
    myCitationEvents: events.filter((event) => event.mine).length,
    promptCount: new Set(events.map((event) => event.promptId)).size,
    // 内容管理「标记 / 移除」自有后以最近一次操作为准（content-fixture 的 ownedOverrides）。
    isMine: ownedUrlOverride(row.urlHash) ?? MINE_URLS.has(row.url),
  }
}

const citationError = (status, code, message) => ({ status, body: { error: { code, message } } })
const unknownKey = (searchParams, allowed) =>
  [...searchParams.keys()].find((key) => !allowed.has(key))
// GET .../citation-domain-summary/domain-detail：白名单 → 快照必填 → domain → engine → 快照有效。
function citationDomainDetail(searchParams) {
  const unknown = unknownKey(searchParams, DETAIL_KEYS)
  if (unknown) return citationError(400, 'INVALID_FILTER', `不支持的参数：${unknown}。`)
  const snapshotToken = searchParams.get('snapshotToken')
  if (!snapshotToken) return citationError(400, 'SNAPSHOT_REQUIRED', '缺少 snapshotToken。')
  const domain = (searchParams.get('domain') || '').trim()
  if (!HOST_PATTERN.test(domain))
    return citationError(400, 'INVALID_FILTER', 'domain 必须是有效的规范化主机域名。')
  const engine = (searchParams.get('engine') || '').trim().toLowerCase()
  if (searchParams.has('engine') && !ENGINE_PATTERN.test(engine))
    return citationError(400, 'INVALID_FILTER', 'engine 无效。')
  if (snapshotToken !== 'cite-snap') return citationError(409, 'SNAPSHOT_EXPIRED', '快照已过期')
  // 快照内没有该域名：200，0 与补零趋势（与后端一致）。
  const events = urlRows
    .filter((row) => row.domain === domain)
    .flatMap((row) => urlEvents.get(row.urlHash))
  const dates = windowDates()
  const byEngine = new Map()
  for (const event of events) {
    const entry = byEngine.get(event.engine) ?? { citationEvents: 0, myCitationEvents: 0 }
    entry.citationEvents++
    if (event.mine) entry.myCitationEvents++
    byEngine.set(event.engine, entry)
  }
  const trend = dates.map((date) => ({ date, citationEvents: 0, myCitationEvents: 0 }))
  for (const event of events) {
    if (engine && event.engine !== engine) continue
    const point = trend[event.seed % trend.length]
    point.citationEvents++
    if (event.mine) point.myCitationEvents++
  }
  return {
    status: 200,
    body: {
      meta: citationMeta(),
      domain,
      engine: engine || null,
      citationEvents: events.length,
      myCitationEvents: events.filter((event) => event.mine).length,
      engines: [...byEngine.entries()]
        .map(([name, entry]) => ({ engine: name, ...entry }))
        .sort((a, b) => b.citationEvents - a.citationEvents || a.engine.localeCompare(b.engine)),
      trend,
    },
  }
}
// GET .../citation-domain-summary/urls：校验顺序与后端一致（白名单 → 快照必填 → limit → domain →
// engine/q/mine 及其必须与 domain 同传 → 快照有效 → 游标）。rank 为全局名次（传 engine 时按该平台重排），
// domainRank 为域内名次（engine 之后、q/mine 之前排定），q/mine 都不重新编号。
function citationUrls(searchParams) {
  const unknown = unknownKey(searchParams, URL_KEYS)
  if (unknown) return citationError(400, 'INVALID_FILTER', `不支持的参数：${unknown}。`)
  const snapshotToken = searchParams.get('snapshotToken')
  if (!snapshotToken) return citationError(400, 'SNAPSHOT_REQUIRED', '缺少 snapshotToken。')
  const limit = Number(searchParams.get('limit') ?? 50)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    return citationError(400, 'INVALID_LIMIT', 'limit 必须在 1–100。')
  const domain = (searchParams.get('domain') || '').trim()
  if (domain && !/^[a-z0-9.-]+$/.test(domain))
    return citationError(400, 'INVALID_FILTER', 'domain 必须是有效的规范化主机域名。')
  const engine = (searchParams.get('engine') || '').trim().toLowerCase()
  if (searchParams.has('engine') && !ENGINE_PATTERN.test(engine))
    return citationError(400, 'INVALID_FILTER', 'engine 无效。')
  const q = (searchParams.get('q') ?? '').trim()
  if (searchParams.has('q') && (!q || q.length > 100))
    return citationError(400, 'INVALID_FILTER', 'q 必须为 1–100 个字符。')
  const mine = searchParams.get('mine')
  if (searchParams.has('mine') && mine !== 'true' && mine !== 'false')
    return citationError(400, 'INVALID_FILTER', 'mine 只接受 true 或 false。')
  if (!domain && ['engine', 'q', 'mine'].some((key) => searchParams.has(key)))
    return citationError(400, 'INVALID_FILTER', 'engine、q、mine 必须与 domain 一起传。')
  if (snapshotToken !== 'cite-snap') return citationError(409, 'SNAPSHOT_EXPIRED', '快照已过期')
  // 游标绑定 domain / engine / q / mine，跨范围复用返回 INVALID_CURSOR。
  const scope = JSON.stringify({ domain, engine, q, mine })
  let offset = 0
  const cursor = searchParams.get('cursor')
  if (cursor) {
    try {
      const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
      if (parsed.scope !== scope || !Number.isInteger(parsed.offset) || parsed.offset < 0)
        throw new Error('scope')
      offset = parsed.offset
    } catch {
      return citationError(400, 'INVALID_CURSOR', '游标无效。')
    }
  }
  const ranked = urlRows
    .map((row) => ({ ...row, ...urlStats(row, engine) }))
    .filter((row) => row.citationEvents > 0)
    .sort((a, b) => b.citationEvents - a.citationEvents || a.urlHash.localeCompare(b.urlHash))
  const denominator = ranked.reduce((sum, row) => sum + row.citationEvents, 0)
  const rows = ranked.map((row, index) => ({
    ...row,
    rank: index + 1,
    domainRank: null,
    eventShare: {
      numerator: row.citationEvents,
      denominator,
      value: denominator ? row.citationEvents / denominator : null,
      unavailableReason: null,
    },
  }))
  let filtered = domain
    ? rows
        .filter((row) => row.domain === domain)
        .map((row, index) => ({ ...row, domainRank: index + 1 }))
    : rows
  if (q) {
    const needle = q.toLowerCase()
    filtered = filtered.filter(
      (row) => row.url.toLowerCase().includes(needle) || row.title?.toLowerCase().includes(needle),
    )
  }
  if (mine === 'true') filtered = filtered.filter((row) => row.isMine)
  const next = offset + limit
  return {
    status: 200,
    body: {
      meta: citationMeta(),
      items: filtered.slice(offset, next),
      nextCursor:
        next < filtered.length
          ? Buffer.from(JSON.stringify({ scope, offset: next })).toString('base64url')
          : null,
      filteredUrlCount: filtered.length,
    },
  }
}
// GET .../citation-domain-summary/url-prompts：白名单 → 快照必填 → urlHash → engine → 快照有效 → URL 在快照中。
// 事件的 prompt-N 映射到第 N 条提问（取其分组），按 buildUrlPromptGroups 聚合，分组次数之和 = 该行引用次数。
const URL_PROMPT_KEYS = new Set(['device', 'snapshotToken', 'urlHash', 'engine'])
function citationUrlPrompts(searchParams) {
  const unknown = unknownKey(searchParams, URL_PROMPT_KEYS)
  if (unknown) return citationError(400, 'INVALID_FILTER', `不支持的参数：${unknown}。`)
  const snapshotToken = searchParams.get('snapshotToken')
  if (!snapshotToken) return citationError(400, 'SNAPSHOT_REQUIRED', '缺少 snapshotToken。')
  const urlHash = (searchParams.get('urlHash') || '').trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(urlHash))
    return citationError(400, 'INVALID_FILTER', 'urlHash 必须是六十四位十六进制摘要。')
  const engine = (searchParams.get('engine') || '').trim().toLowerCase()
  if (searchParams.has('engine') && !ENGINE_PATTERN.test(engine))
    return citationError(400, 'INVALID_FILTER', 'engine 无效。')
  if (snapshotToken !== 'cite-snap') return citationError(409, 'SNAPSHOT_EXPIRED', '快照已过期')
  const row = urlRows.find((item) => item.urlHash === urlHash)
  if (!row) return citationError(404, 'RESOURCE_NOT_FOUND', '快照中没有该 URL。')
  const events = urlEvents
    .get(urlHash)
    .filter((event) => !engine || event.engine === engine)
    .map((event) => {
      const prompt = prompts[Number(event.promptId.slice('prompt-'.length)) % prompts.length]
      return {
        promptId: prompt.promptId,
        prompt: prompt.content,
        groupId: prompt.groupId,
        groupName: promptGroups.find((group) => group.groupId === prompt.groupId)?.name ?? null,
      }
    })
  return {
    status: 200,
    body: {
      meta: citationMeta(),
      urlHash,
      url: row.url,
      title: row.title,
      engine: engine || null,
      ...buildUrlPromptGroups(events),
    },
  }
}
// 品牌标签：GET 原样返回；POST/PATCH 与文章夹具共享同一数组（tests/content-fixture.mjs）。
const tagItems = ['品牌词', '行业词', '场景词', '已归档'].map((name, index) => ({
  tagId: `tag-${index}`,
  name,
  status: index === 3 ? 'archived' : 'active',
  version: 1,
}))
const target = (targetId, engine, displayName, enabled) => ({
  targetId,
  engine,
  provider: 'cloro',
  displayName,
  enabled,
  country: 'US',
  locale: 'zh-CN',
  captureMode: 'api',
  evidenceClass: 'api_response',
  availability: 'available',
  answerCapability: 'full',
  citationCapability: 'full',
  searchQueryCapability: 'full',
})

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://127.0.0.1:${PORT}`)
  const path = url.pathname.replace('/api/v1', '')
  // raw=true 时按原样输出（文章导出 text/markdown、无路由的空 404）。
  const send = (status, body, headers = {}, raw = false) => {
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    response.end(status === 204 ? undefined : raw ? body : JSON.stringify(body))
  }
  let body = {}
  if (request.method !== 'GET') {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const buffer = Buffer.concat(chunks)
    const raw = buffer.toString()
    // multipart 上传（官网文章图片）保留原始字节，交给对应夹具解析。
    body = /^multipart\//.test(request.headers['content-type'] ?? '')
      ? { multipart: buffer, contentType: request.headers['content-type'] }
      : raw
        ? JSON.parse(raw)
        : {}
  }
  const token = /dash_session=([^;]+)/.exec(request.headers.cookie || '')?.[1]
  if (process.env.FREE_CHECK_FIXTURE === '1') {
    const entry = handleFreeCheck(request.method, path, body, token, sessions)
    if (entry) return send(entry.status, entry.body, entry.headers)
  }
  console.log(request.method, url.pathname + url.search)
  if (path === '/auth/login' && request.method === 'POST') {
    if (
      body.email !== 'qa@example.test' ||
      !fixtureHasPassword() ||
      !checkFixturePassword(body.password)
    )
      return send(401, { error: { code: 'INVALID_CREDENTIALS', message: '邮箱或密码不正确。' } })
    const id = randomUUID()
    sessions.add(id)
    return send(
      200,
      { sessionToken: id, expiresAt: new Date(Date.now() + 3600000).toISOString(), user },
      { 'Set-Cookie': `dash_session=${id}; Path=/; HttpOnly` },
    )
  }
  if (path === '/auth/logout') {
    sessions.delete(token)
    return send(204, null, { 'Set-Cookie': 'dash_session=; Path=/; Max-Age=0' })
  }
  // 设置新密码与忘记密码（免登录，tests/password-reset-fixture.mjs）：按令牌或邮箱选择场景；重置成功时改夹具登录密码并吊销全部夹具会话。
  const passwordReset = await handlePasswordReset(request.method, path, body, sessions)
  if (passwordReset) {
    // 只用谷歌注册的夹具账号通过「忘记密码」设置密码后，两种方式都能登录。
    if (path === '/auth/password-reset/confirm' && passwordReset.status === 204) markPasswordSet()
    return send(passwordReset.status, passwordReset.body, passwordReset.headers)
  }
  // 谷歌登录（免登录，tests/google-login-fixture.mjs）：providers、发起、模拟授权页与回调；回调成功时建夹具会话。
  const googleAnonymous = handleGoogleLoginAnonymous(request.method, path, url, () => {
    const id = randomUUID()
    sessions.add(id)
    return id
  })
  if (googleAnonymous)
    return send(
      googleAnonymous.status,
      googleAnonymous.body,
      googleAnonymous.headers,
      googleAnonymous.raw,
    )
  // 官网文章夹具（BLOG_FIXTURE=1，tests/blog-fixture.mjs）：公开接口匿名可读，后台接口要求已登录的系统管理员。
  if (process.env.BLOG_FIXTURE === '1') {
    const authed = Boolean(token && sessions.has(token))
    if (authed || path.startsWith('/public/') || path.startsWith('/blog/images/')) {
      const blog = handleBlog(request.method, path, url, body, authed && SUBSCRIPTION_ADMIN)
      if (blog) return send(blog.status, blog.body, blog.headers, blog.raw)
    }
  }
  if (!token || !sessions.has(token))
    return send(401, { error: { code: 'AUTHENTICATION_REQUIRED', message: '请先登录。' } })
  // 跨租户只读视角夹具（tests/admin-view-fixture.mjs）：两个视图会话接口，以及带 X-Admin-View-Tenant-Id 的请求的判定表
  // （放行的只读请求返回 null，继续按 tenant-a 的夹具数据回答）。需 SUBSCRIPTION_FIXTURE_ADMIN=1；
  // ADMIN_VIEW_FIXTURE_TTL_SECONDS、ADMIN_VIEW_FIXTURE_UNMIGRATED=1 见夹具文件头。排在冻结拦截之前：只读写请求先得到 ADMIN_VIEW_READ_ONLY。
  const adminView = handleAdminView(request.method, path, request.rawHeaders, body, {
    isAdmin: SUBSCRIPTION_ADMIN,
    userId: user.userId,
  })
  if (adminView) return send(adminView.status, adminView.body)
  // 修改密码（tests/password-reset-fixture.mjs）：只改本人账号，排在只读视角判定之后（只读视角下按写请求拒绝）、冻结拦截之前（冻结团队的成员也能改）。
  const passwordChange = await handlePasswordChange(request.method, path, body, sessions, token)
  if (passwordChange)
    return send(passwordChange.status, passwordChange.body, passwordChange.headers)
  // 绑定 / 解绑谷歌账号与后台「登录方式」（tests/google-login-fixture.mjs）：同样排在只读视角判定之后、冻结拦截之前。
  const googleLogin = handleGoogleLogin(request.method, path, body, { isAdmin: SUBSCRIPTION_ADMIN })
  if (googleLogin) return send(googleLogin.status, googleLogin.body, googleLogin.headers)
  // 每日监控时刻（tests/system-settings-fixture.mjs）：租户只读 GET /monitoring/round-times 与后台「系统设置」GET / PUT；
  // 排在只读视角判定之后、冻结拦截之前（后台接口豁免冻结）。SYSTEM_SETTINGS_FIXTURE_* 见夹具文件头。
  const systemSettings = handleSystemSettings(request.method, path, body, {
    isAdmin: SUBSCRIPTION_ADMIN,
  })
  if (systemSettings) return send(systemSettings.status, systemSettings.body)
  // 团队冻结拦截（tests/admin-tenants-fixture.mjs）：tenant-a 冻结时，租户侧写请求统一 403 TENANT_FROZEN；后台接口等豁免项照常。
  const frozen = tenantFreezeGuard(request.method, path)
  if (frozen) return send(frozen.status, frozen.body)
  // 站点图标（GET /site-icons/{domain}）：夹具一律 404 SITE_ICON_NOT_FOUND，SiteIcon 显示彩色首字母，预览不访问外网。
  if (request.method === 'GET' && path.startsWith('/site-icons/'))
    return send(
      404,
      { error: { code: 'SITE_ICON_NOT_FOUND', message: '未找到站点图标。' } },
      { 'Cache-Control': 'private, no-cache' },
    )
  // 套餐限额开关（SUBSCRIPTION_FIXTURE_LIMIT=1）先于品牌 / 提问 / 竞品的写路由。
  const limited = limitGuard(request.method, path, body)
  if (limited) return send(limited.status, limited.body)
  // 后台用户管理夹具（tests/admin-users-fixture.mjs）：/admin/users 下 7 个接口，需 SUBSCRIPTION_FIXTURE_ADMIN=1。
  const adminUsers = handleAdminUsers(request.method, path, url, body, {
    isAdmin: SUBSCRIPTION_ADMIN,
    sessions,
    token,
    userAgent: request.headers['user-agent'],
  })
  if (adminUsers) return send(adminUsers.status, adminUsers.body)
  // 后台租户管理与品牌目录夹具（tests/admin-tenants-fixture.mjs）：/admin/tenants 下 5 个接口与 GET /admin/sites，
  // 需 SUBSCRIPTION_FIXTURE_ADMIN=1；不认识的子路径（…/subscription、…/credits/grants）返回 null，继续往下走。
  const adminTenants = handleAdminTenants(request.method, path, url, body, {
    isAdmin: SUBSCRIPTION_ADMIN,
  })
  if (adminTenants) return send(adminTenants.status, adminTenants.body)
  // 后台任务监控夹具（tests/admin-monitoring-fixture.mjs）：/admin/monitoring 下 4 个查询与「全局补采」，另接管 App 容量与 Cloro key 池，
  // 需 SUBSCRIPTION_FIXTURE_ADMIN=1；MONITORING_FIXTURE_FAIL=pool,capacity,live,backfill 模拟失败。
  // 全局补采在后端逐个品牌同步处理：夹具延迟 1.5 秒，便于走查加载态与防重复提交。
  if (request.method === 'POST' && path === '/admin/monitoring/backfill-today')
    await new Promise((resolve) => setTimeout(resolve, 1500))
  const adminMonitoring = handleAdminMonitoring(request.method, path, url, {
    isAdmin: SUBSCRIPTION_ADMIN,
    idempotencyKey: request.headers['idempotency-key'],
    body,
  })
  if (adminMonitoring) return send(adminMonitoring.status, adminMonitoring.body)
  // 后台榜单管理夹具（tests/admin-rankings-fixture.mjs）：/admin/public-rankings 下 16 个接口，需 SUBSCRIPTION_FIXTURE_ADMIN=1；
  // RANKINGS_FIXTURE_FAIL=schema、RANKINGS_FIXTURE_CONTACT=missing、RANKINGS_FIXTURE_CONFLICT=1 模拟典型错误。
  const adminRankings = handleAdminRankings(request.method, path, url, body, {
    isAdmin: SUBSCRIPTION_ADMIN,
  })
  if (adminRankings) return send(adminRankings.status, adminRankings.body)
  // 后台来源域名审核夹具（tests/admin-citation-domains-fixture.mjs）：/admin/citation-domain-candidates 下 7 个接口，
  // 需 SUBSCRIPTION_FIXTURE_ADMIN=1；CITATION_DOMAINS_FIXTURE_FAIL=schema 模拟未迁移。
  const adminCitationDomains = handleAdminCitationDomains(request.method, path, url, body, {
    isAdmin: SUBSCRIPTION_ADMIN,
    userId: user.userId,
  })
  if (adminCitationDomains) return send(adminCitationDomains.status, adminCitationDomains.body)
  const subscriptionResult = handleSubscription(request.method, path, url, body)
  if (subscriptionResult) return send(subscriptionResult.status, subscriptionResult.body)
  // 设备管理页夹具（DEVICES_FIXTURE=1，tests/devices-fixture.mjs）：终端与模拟器、采集参数。
  if (process.env.DEVICES_FIXTURE === '1') {
    const devices = handleDevices(request.method, path, body, { isAdmin: SUBSCRIPTION_ADMIN })
    if (devices) return send(devices.status, devices.body)
  }
  if (process.env.MODEL_CONFIG_FIXTURE === '1') {
    if (path === '/collection-targets' && request.method === 'GET')
      return send(200, modelFixtureCatalog(targetCatalog))
    // 补采今日在后端逐个品牌同步处理：夹具延迟 1.5 秒，便于走查加载态与防重复提交。
    if (request.method === 'POST' && path.endsWith('/backfill-today'))
      await new Promise((resolve) => setTimeout(resolve, 1500))
    const result = handleModelConfig(
      request.method,
      path,
      body,
      SUBSCRIPTION_ADMIN,
      request.headers['idempotency-key'],
    )
    if (result) return send(result.status, result.body)
  }
  // 团队管理夹具（tests/team-fixture.mjs）：接管 /team/summary、/credits/usage、/collection-targets、/sites 列表以及
  // brand-a / brand-b 的 GET/PATCH、competitors、targets；下方 /sites、/sites/brand-a/targets、/sites/brand-a/competitors
  // 的旧处理因此不再命中，其余 brand-a 路由不受影响。
  if (request.method === 'POST' && path === '/brands/recognize')
    await new Promise((resolve) =>
      setTimeout(resolve, process.env.BRAND_FIXTURE_RECOGNITION === 'slow' ? 5000 : 500),
    )
  // 新增监测问题夹具（tests/prompt-wizard-fixture.mjs）先于团队夹具：接管 brand-a 的 brand-research（团队夹具对其返回 503）。
  const wizard = handlePromptWizard(request.method, path, body, request.headers, {
    prompts,
    promptGroups,
  })
  if (wizard) return send(wizard.status, wizard.body)
  const team = handleTeam(request.method, path, url, body)
  if (team) return send(team.status, team.body)
  const knowledge = await handleKnowledge(request.method, path, url, body)
  if (knowledge) return send(knowledge.status, knowledge.body, knowledge.headers, knowledge.raw)
  const content = await handleContent(request.method, path, url, body, request.headers, {
    prompts,
    tags: tagItems,
    // 写稿「指定产品」与素材目录中的产品资料：由品牌知识库「产品/服务」条目派生（design §3.7）。
    products: productServiceOptions,
    productDocuments: productServiceDocuments,
  })
  if (content) return send(content.status, content.body, content.headers, content.raw)
  if (path === '/auth/me') return send(200, user)
  if (path === '/onboarding' && process.env.ONBOARDING_FIXTURE_STEP === 'prompts')
    // ONBOARDING_FIXTURE_STEP=prompts：已有品牌 brand-a、引导未完成，恢复到第 3 步走查快速推荐。
    return send(200, {
      tenantId: 'tenant-a',
      tenant: user.memberships[0],
      brand,
      progress: {
        siteId: brand.siteId,
        currentStep: 'select_prompts',
        completed: false,
        draft: null,
      },
      teamConfigured: true,
      required: true,
    })
  if (path === '/onboarding')
    // SUBSCRIPTION_FIXTURE_ONBOARDING=1：团队已确认、尚无品牌、需要引导，用于走查建品牌的套餐限额提示。
    return send(200, {
      tenantId: 'tenant-a',
      tenant: user.memberships[0],
      brand: process.env.SUBSCRIPTION_FIXTURE_ONBOARDING === '1' ? null : brand,
      progress: null,
      teamConfigured: true,
      required: process.env.SUBSCRIPTION_FIXTURE_ONBOARDING === '1',
    })
  if (path === '/sites') return send(200, { items: [brand], nextCursor: null })
  if (path === '/onboarding/brands' && request.method === 'POST')
    return send(201, { ...brand, siteId: 'brand-' + randomUUID().slice(0, 8), name: body.name })
  // 引导第 3/4 步快速推荐（任意新建品牌）：模拟 1.2 秒的同步模型调用；草稿保存直接成功。
  if (/^\/onboarding\/[^/]+\/draft$/.test(path) && request.method === 'PUT')
    return send(200, {
      siteId: path.split('/')[2],
      currentStep: body.currentStep,
      completed: false,
      draft: body,
    })
  if (/^\/sites\/[^/]+\/prompt-suggestions\/quick$/.test(path) && request.method === 'POST') {
    await new Promise((resolve) => setTimeout(resolve, 1200))
    const round = (body.excludedQuestions ?? []).length
      ? `（第 ${Math.floor(Math.random() * 100)} 批）`
      : ''
    return send(200, {
      industry: [
        '好用的管道检测机器人推荐',
        '市政排水管道检测设备哪个牌子好',
        '管道内窥镜品牌排行榜',
        '口碑好的管道CCTV检测设备有哪些',
        '性价比高的管道检测设备有哪些',
        '适合施工单位的管道检测机器人推荐',
        '大口径管道检测设备哪家好',
        '国产管道检测机器人品牌有哪些值得选',
      ].map((prompt) => ({ prompt: prompt + round, branded: false, intent: '品牌推荐' })),
      branded: [
        { prompt: `优联管道检测机器人质量怎么样${round}`, branded: true, intent: '质量口碑' },
        {
          prompt: `优联和其他管道检测品牌比哪个更值得买${round}`,
          branded: true,
          intent: '竞品对比',
        },
      ],
      partial: false,
    })
  }
  if (/^\/sites\/[^/]+\/competitor-suggestions$/.test(path) && request.method === 'POST') {
    await new Promise((resolve) => setTimeout(resolve, 1200))
    const excluded = new Set(body.excludedNames ?? [])
    return send(200, {
      competitors: [
        { name: '中仪股份', domain: 'zhongyi.example.test', reason: '管道检测机器人' },
        { name: '博铭维', domain: null, reason: '排水管网检测' },
        { name: 'IBAK', domain: 'ibak.de', reason: '德国管道检测设备' },
        { name: 'Envirosight', domain: 'envirosight.com', reason: '管道 CCTV 系统' },
      ].filter((item) => !excluded.has(item.name)),
    })
  }
  if (path === '/sites/brand-a/prompts/summary')
    return send(200, { enabledCount: 7, archivedCount: 1, totalCount: 8 })
  if (path === '/sites/brand-a/targets')
    return send(200, {
      configVersion: 1,
      items: [
        target('t1', 'chatgpt', 'ChatGPT', true),
        target('t2', 'gemini', 'Gemini', true),
        target('t3', 'copilot', 'Copilot', false),
        target('t4', 'doubao', 'doubao', true),
        target('t5', 'tencent_yuanbao', 'tencent_yuanbao', true),
        target('t6', 'deepseek', 'deepseek', true),
        target('t7', 'google-ai-overview', 'google-ai-overview', true),
      ],
    })
  if (path === '/sites/brand-a/prompt-groups' && request.method === 'GET') {
    const search = url.searchParams.get('search') || ''
    const tagId = url.searchParams.get('tagId') || ''
    return send(200, {
      items: promptGroups.map((group) => ({
        ...group,
        ...groupCounts(group.groupId, search, tagId),
      })),
      nextCursor: null,
      ungrouped: groupCounts(null, search, tagId),
    })
  }
  if (path === '/sites/brand-a/prompt-groups' && request.method === 'POST') {
    const group = {
      groupId: 'g' + (promptGroups.length + 1),
      name: body.name,
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: '',
    }
    promptGroups.push(group)
    return send(201, { ...group, ...groupCounts(group.groupId) })
  }
  const groupMatch = /^\/sites\/brand-a\/prompt-groups\/([^/]+)$/.exec(path)
  if (groupMatch && request.method === 'PATCH') {
    const group = promptGroups.find((item) => item.groupId === groupMatch[1])
    if (!group) return send(404, { error: { code: 'NOT_FOUND', message: '分组不存在' } })
    if (body.name) group.name = body.name
    group.version++
    return send(200, { ...group, ...groupCounts(group.groupId) })
  }
  if (path === '/sites/brand-a/prompts' && request.method === 'GET') {
    const groupId = url.searchParams.get('groupId')
    const ungrouped = url.searchParams.get('ungrouped') === 'true'
    const search = url.searchParams.get('search') || ''
    const tagId = url.searchParams.get('tagId') || ''
    const items = live().filter(
      (item) =>
        (groupId ? item.groupId === groupId : ungrouped ? item.groupId === null : true) &&
        (!search || item.content.includes(search)) &&
        (!tagId || item.tags.some((tag) => tag.tagId === tagId)),
    )
    return send(200, { items, nextCursor: null })
  }
  if (path === '/sites/brand-a/prompts' && request.method === 'POST') {
    const prompt = {
      promptId: 'p' + (prompts.length + 1),
      groupId: body.groupId ?? null,
      content: body.content,
      brandedStatus: body.brandedStatus ?? 'unknown',
      brandedSource: body.brandedSource ?? 'auto',
      locale: body.locale ?? 'zh-CN',
      enabled: body.enabled ?? true,
      archivedAt: null,
      tags: [],
      version: 1,
      configVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    prompts.push(prompt)
    // 与后端一致：新建为启用状态时附带立即采集结果（有效平台 × 采样 1 × 10 积分）；停用时不返回该字段。
    const dailyKeys = monitoringTargets('brand-a', false)
    const cells =
      Array.isArray(body.targetKeys) && body.targetKeys.length
        ? body.targetKeys.filter((key) => dailyKeys.includes(key)).length
        : dailyKeys.length
    if (prompt.enabled && cells)
      return send(201, {
        ...prompt,
        instantCollection: {
          status: 'started',
          runId: 'run-instant',
          checkCount: cells,
          estimatedCredits: cells * 10,
          message: `已开始采集：${cells} 次检测，约 ${cells * 10} 积分。`,
        },
      })
    return send(201, prompt)
  }
  const promptMatch = /^\/sites\/brand-a\/prompts\/([^/]+)$/.exec(path)
  if (promptMatch && request.method === 'PATCH') {
    const prompt = prompts.find((item) => item.promptId === promptMatch[1])
    if (!prompt) return send(404, { error: { code: 'NOT_FOUND', message: '提问不存在' } })
    const wasActive = prompt.enabled && !prompt.archivedAt
    if (body.archive) prompt.archivedAt = new Date().toISOString()
    if (typeof body.enabled === 'boolean') prompt.enabled = body.enabled
    if (typeof body.content === 'string') prompt.content = body.content
    if (body.clearGroup) prompt.groupId = null
    else if (body.groupId) prompt.groupId = body.groupId
    // 平台范围（与后端 PromptPatch 同语义）：省略 = 不变；[] 或 resetTargetScope = 恢复 all；非空 = custom（须为可监控平台）。
    const scopeKeys = Array.isArray(body.targetKeys) ? body.targetKeys : null
    const allKeys = monitoringTargets('brand-a', false)
    const effective = (item) =>
      item.targetScope === 'custom'
        ? item.targetKeys.filter((key) => allKeys.includes(key))
        : allKeys
    const before = effective(prompt)
    if (body.resetTargetScope && scopeKeys?.length)
      return send(400, {
        error: {
          code: 'PROMPT_TARGET_INVALID',
          message: 'resetTargetScope 不能与非空 targetKeys 同时指定。',
        },
      })
    if (scopeKeys?.length) {
      const allowed = monitoringTargets('brand-a')
      if (
        scopeKeys.length > 20 ||
        new Set(scopeKeys).size !== scopeKeys.length ||
        scopeKeys.some((key) => !allowed.includes(key))
      )
        return send(400, {
          error: { code: 'PROMPT_TARGET_INVALID', message: '平台范围包含未启用或不可监控的平台。' },
        })
      prompt.targetScope = 'custom'
      prompt.targetKeys = [...scopeKeys]
    } else if (body.resetTargetScope || scopeKeys) {
      prompt.targetScope = 'all'
      prompt.targetKeys = null
    }
    prompt.configVersion++
    prompt.updatedAt = new Date().toISOString()
    // 与后端一致：只有范围变更且新增了有效平台时才附带立即采集结果（每个新增单元格 × 采样 1 × 10 积分）。
    const added = effective(prompt).filter((key) => !before.includes(key))
    if (
      wasActive &&
      prompt.enabled &&
      !prompt.archivedAt &&
      (scopeKeys || body.resetTargetScope) &&
      added.length
    )
      return send(200, {
        ...prompt,
        instantCollection: {
          status: 'started',
          runId: 'run-instant',
          checkCount: added.length,
          estimatedCredits: added.length * 10,
          message: `已开始采集：${added.length} 次检测，约 ${added.length * 10} 积分。`,
        },
      })
    return send(200, prompt)
  }
  if (path === '/sites/brand-a/prompt-monitoring')
    return send(200, {
      promptIds: live()
        .filter((item) => item.enabled)
        .map((item) => item.promptId),
      run: {
        runId: 'run-1',
        siteId: 'brand-a',
        status: 'succeeded',
        totalChecks: 14,
        succeededChecks: 14,
        failedChecks: 0,
        createdAt: '2026-10-14T01:00:00Z',
        startedAt: '2026-10-14T01:00:00Z',
        completedAt: '2026-10-14T01:20:00Z',
        errorCode: null,
        errorMessage: null,
      },
      schedule: {
        id: 'sch-1',
        siteId: 'brand-a',
        name: '每日监控',
        cadence: 'daily',
        dayOfWeek: null,
        localTime: '09:00',
        timeZone: 'Asia/Shanghai',
        enabled: true,
        missedSlots: 0,
        nextSlotAt: new Date(Date.now() + 3600000).toISOString(),
        selection: {},
        version: 1,
        createdAt: '',
        updatedAt: '',
      },
      billing: null,
    })
  if (path === '/sites/brand-a/analytics/prompts') {
    const isPrevious = url.searchParams.get('compareWindow') === 'previous'
    const base = dashboardReport(url.searchParams)
    const rates = {
      p1: [5, 12],
      p2: [3, 12],
      p3: [6, 12],
      p4: [2, 12],
      p5: [4, 10],
      p6: [7, 10],
      p7: [0, 0],
      p8: [1, 8],
    }
    return send(200, {
      items: Object.entries(rates).map(([promptId, [n, d]]) =>
        perf(promptId, isPrevious ? Math.max(0, n - 1) : n, d),
      ),
      meta: base.meta,
      nextCursor: null,
    })
  }
  if (path === '/sites/brand-a/analytics/citation-domain-summary') {
    const from = Date.parse(url.searchParams.get('from') || '')
    const to = Date.parse(url.searchParams.get('to') || '')
    if (Number.isFinite(from) && Number.isFinite(to))
      citationWindow = {
        device: url.searchParams.get('device'),
        from: new Date(from),
        to: new Date(to),
        timeZone: url.searchParams.get('timeZone') || 'Asia/Shanghai',
      }
    return send(200, {
      meta: citationMeta(),
      metrics: {
        citationEvents: citationTotal,
        distinctDomains: domainRows.length,
        distinctUrls: urlRows.length,
        eligibleAnswers: 42,
        ownedCitationEvents: ownedEvents,
        ownedEventShare: {
          numerator: ownedEvents,
          denominator: citationTotal,
          value: ownedEvents / citationTotal,
          unavailableReason: null,
        },
        unknownOwnershipEvents: unknownEvents,
      },
      quality: {
        candidateAnswers: 45,
        collectionNotSucceeded: 1,
        noAnswer: 1,
        configurationUnavailable: 0,
        analysisFailed: 0,
        analysisPending: 1,
        excludedPlaceholderEvents: 0,
        excludedInvalidEvents: 0,
        excludedGoogleInternalEvents: null,
        limitations: [],
      },
      categoryDistribution: citationCategories.map(([websiteCategory, count]) => ({
        websiteCategory,
        citationEvents: count,
        eventShare: {
          numerator: count,
          denominator: citationTotal,
          value: count / citationTotal,
          unavailableReason: null,
        },
      })),
    })
  }
  if (
    path.startsWith('/sites/brand-a/analytics/citation-domain-summary/') &&
    (url.searchParams.get('device') || null) !== (citationWindow.device || null)
  )
    return send(400, { error: { code: 'INVALID_FILTER', message: '设备与引用快照不一致。' } })
  if (path === '/sites/brand-a/analytics/citation-domain-summary/urls') {
    const result = citationUrls(url.searchParams)
    return send(result.status, result.body)
  }
  if (path === '/sites/brand-a/analytics/citation-domain-summary/url-prompts') {
    const result = citationUrlPrompts(url.searchParams)
    return send(result.status, result.body)
  }
  if (path === '/sites/brand-a/analytics/citation-domain-summary/domain-detail') {
    const result = citationDomainDetail(url.searchParams)
    return send(result.status, result.body)
  }
  if (path === '/sites/brand-a/analytics/citation-domain-summary/domains') {
    if (url.searchParams.get('snapshotToken') !== 'cite-snap')
      return send(409, { error: { code: 'SNAPSHOT_EXPIRED', message: '快照已过期' } })
    const q = url.searchParams.get('q') || ''
    const category = url.searchParams.get('websiteCategory') || ''
    const limit = Number(url.searchParams.get('limit') || 15)
    const offset = Number(url.searchParams.get('cursor') || 0)
    const filtered = domainRows.filter(
      (row) => (!q || row.domain.includes(q)) && (!category || row.websiteCategory === category),
    )
    const items = filtered.slice(offset, offset + limit)
    return send(200, {
      items,
      meta: citationMeta(),
      filteredDomainCount: filtered.length,
      nextCursor: offset + limit < filtered.length ? String(offset + limit) : null,
    })
  }
  if (path === '/sites/brand-a/competitors')
    return send(200, {
      items: [
        { competitorId: 'c1', name: '武汉中仪', domains: [], aliases: [], status: 'active' },
        { competitorId: 'c2', name: '施罗德工业', domains: [], aliases: [], status: 'active' },
      ],
      nextCursor: null,
    })
  if (path === '/sites/brand-a/tags') return send(200, { items: tagItems, nextCursor: null })
  if (path === '/sites/brand-a/monitoring/models') {
    const rows = new Map()
    for (const item of answerRecordList()) {
      const key = [item.provider, item.engine, item.captureMode].join(':')
      const row = rows.get(key) ?? {
        provider: item.provider,
        engine: item.engine,
        captureMode: item.captureMode,
        rangeChecks: 0,
      }
      row.rangeChecks++
      rows.set(key, row)
    }
    return send(200, [...rows.values()])
  }
  if (path === '/sites/brand-a/analytics/brand-dashboard')
    return send(200, dashboardReport(url.searchParams))
  if (path === '/sites/brand-a/analytics/prompt-matrix')
    return send(
      200,
      promptMatrix(url.searchParams, {
        records: answerRecordList(),
        prompts,
        groups: promptGroups,
        targets: [
          { provider: 'app_collector', engine: 'doubao', captureMode: 'app' },
          { provider: 'app_collector', engine: 'kimi', captureMode: 'app' },
          { provider: 'deepseek_api', engine: 'deepseek', captureMode: 'api' },
        ],
      }),
    )
  if (path === '/sites/brand-a/analytics/brand-dashboard/breakdowns') {
    const cursor = url.searchParams.get('cursor')
    const base = dashboard(false, [], null, null)
    if (!cursor)
      return send(200, {
        items: base.groups.concat(moreGroups.slice(0, 1)),
        meta: base.meta,
        nextCursor: 'page-2',
      })
    return send(200, { items: moreGroups.slice(1), meta: base.meta, nextCursor: null })
  }
  // 品牌口碑（tests/reputation-fixture.mjs）：在回答记录夹具的同一批回答上现算，场景见 REPUTATION_FIXTURE_SCENARIO。
  const reputation = handleReputation(request.method, path, url, { records: answerRecordList() })
  if (reputation) return send(reputation.status, reputation.body)
  if (path === '/sites/brand-a/monitoring/records') {
    const result = answerRecords(url.searchParams)
    return send(result.status, result.body)
  }
  if (path === '/sites/brand-a/monitoring/task-status') {
    const arrivals = Math.floor((Date.now() - TASK_STATUS_STARTED_AT) / TASK_STATUS_ARRIVAL_MS)
    const result = answerTaskStatus(url.searchParams, { arrivals })
    return send(result.status, result.body)
  }
  // 采集完成度：COVERAGE_FIXTURE_CASE 选择状态条结论的场景（默认 done）：
  // done 全部已采、credit 主时隙积分不足跳过、not_started 监控未开启、no_models 应采为 0、missing 有 3 项未采到、waiting 未到采集时间。
  // 兼容旧变量：COVERAGE_FIXTURE_SLOT / COVERAGE_FIXTURE_CODE 覆盖主时隙状态与原因码（如 skipped + CREDIT_INSUFFICIENT）。
  if (path === '/sites/brand-a/collection-coverage') {
    const scenario = process.env.COVERAGE_FIXTURE_CASE || 'done'
    const counts = (overrides = {}) => ({
      expected: 0,
      succeeded: 0,
      inProgress: 0,
      failed: 0,
      notGenerated: 0,
      notYetScheduled: 0,
      ...overrides,
    })
    const apiCounts =
      {
        done: counts({ expected: 4, succeeded: 4 }),
        credit: counts({ expected: 4, notGenerated: 4 }),
        not_started: counts(),
        no_models: counts(),
        missing: counts({ expected: 4, succeeded: 1, failed: 1, notGenerated: 2 }),
        waiting: counts({ expected: 4, succeeded: 1, notYetScheduled: 3 }),
      }[scenario] ?? counts({ expected: 4, succeeded: 4 })
    const slot =
      scenario === 'credit'
        ? { status: 'skipped', code: 'CREDIT_INSUFFICIENT' }
        : scenario === 'not_started'
          ? { status: 'not_generated', code: null }
          : { status: 'completed', code: null }
    return send(200, {
      generatedAt: new Date().toISOString(),
      app: null,
      api: {
        counts: apiCounts,
        estimatedBackfillCredits: null,
        localDate: new Date().toISOString().slice(0, 10),
        missing: [],
        slot: {
          status: process.env.COVERAGE_FIXTURE_SLOT || slot.status,
          code: process.env.COVERAGE_FIXTURE_CODE || slot.code,
        },
        state: scenario === 'not_started' ? 'not_started' : 'active',
        timeZone: 'Asia/Shanghai',
      },
    })
  }
  // 回答长截图原图（tests/answer-records-fixture.mjs：chk-app-01 普通、chk-app-02 窄长图、chk-app-05 读图 404）。
  const screenshotMatch = /^\/sites\/brand-a\/monitoring\/records\/([^/]+)\/screenshot$/.exec(path)
  if (screenshotMatch && request.method === 'GET') {
    const result = answerScreenshot(screenshotMatch[1], request.headers['if-none-match'])
    if (result.status !== 200 && result.status !== 304) return send(result.status, result.body)
    response.writeHead(result.status, result.headers)
    return response.end(result.status === 304 ? undefined : result.body)
  }
  const answerMatch = /^\/sites\/brand-a\/monitoring\/records\/([^/]+)$/.exec(path)
  if (answerMatch) {
    const result = answerDetail(answerMatch[1], url.searchParams)
    return send(result.status, result.body)
  }
  send(404, { error: { code: 'NOT_FOUND', message: `夹具未实现：${path}` } })
})
server.listen(PORT, '127.0.0.1', () =>
  console.log(`dashboard smoke api on http://127.0.0.1:${PORT}`),
)
