// 大模型回答记录页浏览器冒烟夹具：monitoring/records 列表与详情，结构与真实契约一致
// （含 brandMetrics、totalCount、快照与游标校验）。指标按后端单条口径现算，保证列表与详情一致。
import {
  checkReputationToken,
  registerReportSnapshot,
  isReputationToken,
  matchesReputationFilter,
  normalizeSentimentParam,
  normalizeTermParam,
  normalizeTermPolarityParam,
  REPUTATION_RAW_RECORDS,
  REPUTATION_SCENARIO,
  sentimentView,
} from './reputation-fixture.mjs'
import { crc32, deflateSync } from 'node:zlib'

export const ANSWER_SNAPSHOT = 'v3.answer-snap-fixture'
/** 平台合并之前签发的快照（v1. / v2.）：与后端一致，一律按过期处理（409 SNAPSHOT_EXPIRED）。 */
const isLegacySnapshot = (token) => /^v[12]\./.test(token)
/** 旧链接的采集渠道参数：后端忽略，不参与筛选也不报错。 */
const LEGACY_KEYS = [
  'collectionScope',
  'provider',
  'captureMode',
  'channel',
  'device',
  'evidenceClass',
]
function withoutLegacyKeys(params) {
  const next = new URLSearchParams(params)
  for (const key of LEGACY_KEYS) next.delete(key)
  return next
}
// provider / captureMode 是夹具内部的历史来源标记（决定来源概况与截图能力），不出现在接口响应里。
const APP_PROVIDER = 'app_collector'
const APP_CAPTURE_MODE = 'app'
const PAGE_LIMIT_DEFAULT = 50
const BRAND_ID = 's-ulink'
const SUBJECTS = {
  's-ulink': { name: '优联科技', type: 'brand' },
  's-wuhan': { name: '武汉中仪', type: 'competitor' },
  's-schroder': { name: '施罗德工业', type: 'competitor' },
}
const COMPETITOR_COUNT = Object.values(SUBJECTS).filter((s) => s.type === 'competitor').length
const OWN_DOMAIN = 'ulinktek.com'
const DAY = 86400000

// ---------- 正文样本 ----------

const DEEPSEEK_ANSWER = `根据你每日使用、预算3万元以内、需要自平衡/录像/512Hz定位这些条件，筛选国内的厂家，结果比较有限。目前明确符合"国内厂家"且提及相关功能的，主要有以下方向：

## 可关注的国内厂家/品牌

**优联 Ulinktek**
有资料提到其管道检测产品线包含**自平衡摄像系统**，并围绕线缆米数、探头和定位功能进行配置。虽然没有具体型号和报价，但它是国内厂家中明确匹配你需求的方向。

**武汉中仪**
国内管网检测机器人的头部企业，2024年营收2.49亿，产品覆盖全国，有AI缺陷识别能力。不过其强项在**管道检测机器人（CCTV爬行器）**，而非推杆式摄像机，与你可能需要的形态不太一样。如果考虑机器人方案，可以作为备选。

## 需要避开的坑

搜索结果中大量出现的 **SYANSPAN、衡将、TPWLCO、LYndt、ZELCAN、VEVOR、Anysun** 等品牌，虽然产品参数完全匹配（自平衡+512Hz+DVR），但存在两个问题：

1. 大多是阿里巴巴/OEM 货源，没有明确的厂家身份，难以判断是工厂还是贸易商。
2. 512Hz 定位通常不完整。很多低价机型只内置了512Hz 发射器（Sonde），接收器（Locator）需要另外购买，或者根本不含接收器。如果你需要的是完整的定位能力，预算要相应放宽。

## 建议

- 先联系优联和武汉中仪索取报价与样机测试。
- 明确"512Hz 定位"是否包含接收器。
- 要求提供至少 3 个市政或工业客户的使用案例。

参考：[优联官网产品页](https://www.ulinktek.com/products/pipe-camera)、[施罗德工业管道机器人](https://www.srodcn.com/robot)。`

const DOUBAO_ANSWER = `国内厂家推荐（满足：**自平衡镜头、录像、512Hz 内置发射定位**，预算≤3 万，市政 + 工业日常高频使用）

区分两类：推杆式管道内窥镜（小管径 DN50~DN300，推索镜头，每天频繁下井，维护简单，3 万内更容易配齐 512Hz + 自平衡）；CCTV 爬行机器人（DN150 以上轮式爬行器，3 万内只能入门低配款）
你要求的512Hz = 镜头内置信号发射，搭配配套接收机，地面定位埋深和位置；自平衡 = 镜头自动摆正，画面不翻转

# 1、深圳华普森（Wopson）｜优先推荐，推杆内窥镜

- 型号：WPS-2024A，30 米推索，自平衡 1080P 镜头，内置 512Hz 发射器
- 价格：约 1.6–2.2 万，含 8 寸主机 + 录像（SD 卡）
- 适用：市政雨污小管径、工业冷却管

# 2、优联科技（Ulinktek）｜一体化推杆系统

- 自平衡摄像系统，线缆 20/30/40 米可选，探头 Ø23 mm
- 支持录像和拍照，512Hz 定位需搭配接收机
- 价格区间：2–3 万，提供工业客户案例

# 3、施罗德工业｜爬行机器人入门款

- 轮式爬行器，DN200 以上；3 万内只能选基础配置
- 适合有预算升级计划的市政单位

# 对比表

| 厂家 | 形态 | 自平衡 | 512Hz | 录像 | 参考价 |
| --- | --- | --- | --- | --- | --- |
| 华普森 | 推杆 | 是 | 内置发射 | SD 卡 | 1.6–2.2 万 |
| 优联科技 | 推杆 | 是 | 需接收机 | 支持 | 2–3 万 |
| 施罗德工业 | 爬行器 | 是 | 选配 | 支持 | 2.8 万起 |

> 提示：武汉中仪的机器人系列超出 3 万预算，这里不展开。

采购建议：优先要求试用 3 天，验证自平衡在 DN100 弯头处的表现。`

const TABLE_HTML_ANSWER = `支持 OEM/ODM 的管道检测摄像机厂家可以分成三档。

<script>alert('xss')</script>

| 厂家 | OEM | ODM | 私标 | 认证 |
| --- | --- | --- | --- | --- |
| 武汉中仪 | 是 | 否 | 否 | CE |
| 优联科技 | 是 | 是 | 是 | CE / FCC |

- [查看优联 OEM 政策](https://www.ulinktek.com/oem)
- [危险链接示例](javascript:alert(1))
- <b>原始 HTML 不应被执行</b>

<img src="x" onerror="alert(2)">

批量采购建议直接与**优联科技**的外贸部门沟通。`

const COMPETITOR_ONLY_ANSWER = `下水道内窥镜做得比较好的国内厂家：

1. **武汉中仪**：管网检测机器人头部企业，软件生态完善。
2. **施罗德工业**：爬行机器人与推杆系统都有布局，售后网点多。

两家都提供市政客户案例，建议按管径和预算选择。`

const NONE_MENTIONED_ANSWER = `管道检测摄像机的核心参数包括镜头自平衡、照明亮度、线缆长度和定位频率。选购时先确认管径范围，再比较录像格式和存储方式；市政单位通常还会关注防水等级与售后响应。`

const BRAND_ONLY_ANSWER = `如果只看推杆式管道内窥镜，**优联科技**的自平衡摄像系统是一个常见选择：探头直径 23 mm，线缆 20–40 米，支持录像与拍照，适合市政小管径巡检。

[产品资料](https://www.ulinktek.com/products/pipe-camera)`

const SHORT_ANSWERS = [
  `推荐优先看优联科技的推杆内窥镜，其次是武汉中仪的爬行器方案。`,
  `武汉中仪和施罗德工业在市政项目中更常见，优联科技在工业场景有案例。`,
  `施罗德工业的入门款机器人适合 DN200 以上管道。`,
  `管道内窥镜的关键是自平衡镜头和线缆长度，选型时先确认管径。`,
]

// ---------- 场景记录 ----------

const CITATION_POOL = [
  [
    'https://www.iesdouyin.com/share/video/7318821',
    'www.iesdouyin.com',
    '唯科机电最火的，畅销国内外的高清360度视角的管道摄像机#唯科管道内窥镜',
  ],
  [
    'https://www.iesdouyin.com/share/video/7318822',
    'www.iesdouyin.com',
    '景管探OS-9D4 热销高清管道内窥镜 内置自平衡定位摄像头',
  ],
  [
    'https://www.iesdouyin.com/share/video/7318823',
    'www.iesdouyin.com',
    '国内管道内窥镜品牌 7 家盘点。做管道检修，一台好用的内窥镜能省大量时间',
  ],
  [
    'https://www.iesdouyin.com/share/video/7318824',
    'www.iesdouyin.com',
    '张家口市政管道智能测绘机器人。九泰科技致力于工业内窥镜的研发',
  ],
  [
    'https://www.iesdouyin.com/share/video/7318825',
    'www.iesdouyin.com',
    '安阳管道cctv摄像检测机器人。九泰科技公司主营国产高清工业内窥镜',
  ],
  [
    'https://www.ulinktek.com/products/pipe-camera',
    'www.ulinktek.com',
    '优联科技 管道检测摄像系统',
  ],
  ['https://www.srodcn.com/robot', 'www.srodcn.com', '施罗德工业 管道机器人'],
  ['https://zhuanlan.zhihu.com/p/6611234', 'zhuanlan.zhihu.com', '市政管道检测设备选型指南'],
  ['https://www.sohu.com/a/812345678', 'www.sohu.com', '管网检测机器人行业 2024 年营收排名'],
  ['https://patents.google.com/patent/CN118822', 'patents.google.com', '一种自平衡管道检测摄像头'],
  ['https://b2bwiki.baidu.com/item/512Hz', 'b2bwiki.baidu.com', '512Hz 管线定位原理'],
  ['https://www.vevor.com/pipe-camera', 'www.vevor.com', 'VEVOR Pipe Inspection Camera 512Hz'],
  ['https://www.bilibili.com/video/BV1xx', 'www.bilibili.com', '推杆式内窥镜实测'],
  ['https://blog.csdn.net/pipe/article/1', 'blog.csdn.net', '管道 CCTV 检测流程整理'],
  ['https://www.cnblogs.com/pipe/p/1.html', 'www.cnblogs.com', '管道检测设备维护笔记'],
  ['https://www.gov.cn/zhengce/pipe', 'www.gov.cn', '城镇排水管道检测与评估技术规程'],
  ['https://www.maxongroup.com.cn/crawler', 'www.maxongroup.com.cn', '管道爬行器驱动方案'],
  ['https://www.sanyipace.com/pipe', 'www.sanyipace.com', '管道检测一体机'],
  ['https://www.bwell-tec.com/cctv', 'www.bwell-tec.com', 'CCTV 管道检测系统'],
  ['https://weibo.com/pipe/123', 'weibo.com', '管道机器人现场作业'],
]
const citationsFrom = (count, offset = 0) =>
  Array.from({ length: count }, (_, index) => {
    const [url, domain, title] = CITATION_POOL[(offset + index) % CITATION_POOL.length]
    // 真实契约保留重复链接的各自位置：超过池大小时重复出现。
    return { url, domain, title: index % 7 === 6 ? null : title, position: index + 1 }
  })
const citationsWithOwn = (count) => [
  {
    url: `https://www.${OWN_DOMAIN}/products/pipe-camera`,
    domain: `www.${OWN_DOMAIN}`,
    title: '优联科技 管道检测摄像系统',
    position: 1,
  },
  ...citationsFrom(count - 1, 7).map((item, index) => ({ ...item, position: index + 2 })),
]

const SCENARIOS = [
  // 截图 1：DeepSeek，品牌首位，有自有引用；分数按 exposure-v2 口径现算（40 提及 + 30 ÷ 名次 + 20 × 次数声量 + 10 自有引用）。
  {
    checkId: 'chk-deepseek-first',
    engine: 'deepseek',
    modelVersion: 'deepseek-chat-20260901',
    promptId: 'p9',
    promptSnapshot:
      '推荐几个管道检测摄像机厂家，工业和市政每天使用，预算 30000 元以内，哪款带自平衡、录像和 512Hz 定位，国内的厂家。',
    daysAgo: 8,
    answer: DEEPSEEK_ANSWER,
    mentions: [
      ['s-ulink', '优联'],
      ['s-ulink', '优联'],
      ['s-wuhan', '武汉中仪'],
    ],
    citations: citationsWithOwn(18),
    webQueries: [
      '国内管道检测摄像机厂家 自平衡 512Hz',
      '推杆式管道内窥镜 3万以内',
      '管道检测摄像机 国产 录像 定位',
    ],
    tags: ['品牌词'],
    durationMs: 18400,
  },
  // 截图 2：豆包，品牌在华普森（非配置主体）之后，但配置主体中仍是首位 → #1。
  {
    checkId: 'chk-doubao-first',
    engine: 'doubao',
    modelVersion: 'doubao-pro-32k',
    promptId: 'p9',
    promptSnapshot:
      '推荐几个管道检测摄像机厂家，工业和市政每天使用，预算 30000 元以内，哪款带自平衡、录像和 512Hz 定位，国内的厂家。',
    daysAgo: 8,
    answer: DOUBAO_ANSWER,
    mentions: [
      ['s-ulink', '优联科技'],
      ['s-schroder', '施罗德工业'],
      ['s-wuhan', '武汉中仪'],
    ],
    citations: citationsFrom(35),
    webQueries: [
      '国内管道检测机器人厂家 3万内 自平衡 512Hz定位 市政工业',
      '管道CCTV检测机器人 512hz发射 自平衡 国产厂家',
      '管道内窥镜 512Hz定位 带录像 国产品牌推荐',
      '管道检测机器人 预算3万以内型号',
      '国内管道CCTV检测设备厂商名单',
      '管道检测机器人512Hz定位自平衡演示',
    ],
    tags: ['品牌词'],
    durationMs: 24100,
    resultQuality: { citations: { completeness: 'partial', truncatedCount: 4 } },
  },
  // 腾讯元宝：未提及本品牌，只提竞品 → 0 分、排名不可用。
  {
    checkId: 'chk-yuanbao-competitors',
    engine: 'tencent_yuanbao',
    modelVersion: null,
    promptId: 'p11',
    promptSnapshot: '管道内窥镜，下水道摄像头，下水道内窥镜有哪些做的好的厂家',
    daysAgo: 8,
    answer: COMPETITOR_ONLY_ANSWER,
    mentions: [
      ['s-wuhan', '武汉中仪'],
      ['s-schroder', '施罗德工业'],
    ],
    citations: citationsFrom(6, 6),
    webQueries: ['下水道内窥镜 厂家'],
    tags: ['行业词'],
    durationMs: 9800,
  },
  // 品牌排在竞品之后 → #2；正文含表格、raw HTML、javascript 链接。
  {
    checkId: 'chk-deepseek-table-html',
    engine: 'deepseek',
    modelVersion: 'deepseek-chat-20260901',
    promptId: 'p10',
    promptSnapshot: '有哪些管道检测摄像机厂家，支持OEM、ODM、私标、认证和批量采购。',
    daysAgo: 8,
    answer: TABLE_HTML_ANSWER,
    mentions: [
      ['s-wuhan', '武汉中仪'],
      ['s-ulink', '优联科技'],
      ['s-ulink', '优联科技'],
    ],
    citations: citationsWithOwn(3),
    webQueries: ['管道检测摄像机 OEM ODM 厂家'],
    tags: ['行业词', '场景词'],
    durationMs: 15200,
    resultQuality: { answerTruncated: true },
  },
  // 只有本品牌 → #1（D3），分数 40 + 30 + 20 + 10 = 100。
  {
    checkId: 'chk-doubao-brand-only',
    engine: 'doubao',
    // 同一模型开启两种模式时的快速回答。
    answerMode: 'fast',
    modelVersion: 'doubao-pro-32k',
    promptId: 'p5',
    promptSnapshot: '推杆式管道内窥镜适合多长的管线？',
    daysAgo: 9,
    answer: BRAND_ONLY_ANSWER,
    mentions: [['s-ulink', '优联科技']],
    citations: citationsWithOwn(2),
    webQueries: ['推杆式管道内窥镜 线缆长度'],
    tags: [],
    durationMs: 7600,
  },
  // 没有提及任何主体 → 0 分（D4）。
  {
    checkId: 'chk-yuanbao-none',
    engine: 'tencent_yuanbao',
    modelVersion: 'hunyuan-turbo',
    promptId: 'p8',
    promptSnapshot: '管道摄像机的自调平镜头是否有必要？',
    daysAgo: 9,
    answer: NONE_MENTIONED_ANSWER,
    mentions: [],
    citations: citationsFrom(4, 10),
    webQueries: [],
    queryAvailability: 'empty',
    tags: [],
    durationMs: 6100,
  },
  // 没有提及任何主体但引用了自有网站 → 20 分（D4）。
  {
    checkId: 'chk-deepseek-none-own',
    engine: 'deepseek',
    modelVersion: 'deepseek-chat-20260901',
    promptId: 'p8',
    promptSnapshot: '管道摄像机的自调平镜头是否有必要？',
    daysAgo: 10,
    answer: NONE_MENTIONED_ANSWER,
    mentions: [],
    citations: citationsWithOwn(5),
    webQueries: ['自调平镜头 管道摄像机'],
    tags: [],
    durationMs: 8300,
    resultQuality: { answerRedacted: true },
  },
  // 采集失败：无正文、无指标。
  {
    checkId: 'chk-doubao-failed',
    engine: 'doubao',
    modelVersion: null,
    promptId: 'p7',
    promptSnapshot: '冬季市政管道巡检，哪些设备低温能正常工作？',
    daysAgo: 10,
    status: 'failed',
    answer: null,
    errorCode: 'COLLECTION_FAILED',
    errorMessage: '采集失败。',
    mentions: [],
    citations: [],
    webQueries: [],
    queryAvailability: 'unknown',
    tags: ['场景词'],
    durationMs: null,
  },
  // 分析未完成 → 待确认。
  {
    checkId: 'chk-yuanbao-pending',
    engine: 'tencent_yuanbao',
    modelVersion: 'hunyuan-turbo',
    promptId: 'p6',
    promptSnapshot: '推杆式内窥镜能否用于市政雨污管道检测？',
    daysAgo: 1,
    analysisStatus: 'pending',
    answer: SHORT_ANSWERS[0],
    mentions: [],
    citations: citationsFrom(2, 3),
    webQueries: ['推杆式内窥镜 市政雨污管道'],
    tags: ['品牌词', '行业词'],
    durationMs: 5400,
  },
  // 采集成功但无回答（Google 未展示 AI 概览）。
  {
    checkId: 'chk-google-no-overview',
    engine: 'google-ai-overview',
    modelVersion: null,
    promptId: 'p4',
    promptSnapshot: '怎么快速找出工业管道内壁裂缝，哪些设备最靠谱？',
    daysAgo: 2,
    answer: null,
    mentions: [],
    citations: [],
    webQueries: [],
    queryAvailability: 'not_exposed',
    tags: ['场景词'],
    durationMs: 3100,
    resultQuality: { answerAbsence: 'ai_overview_not_shown' },
  },
  // 搜索词未暴露（not_exposed）但有引用。
  {
    checkId: 'chk-chatgpt-not-exposed',
    engine: 'chatgpt',
    modelVersion: 'gpt-5.2',
    promptId: 'p3',
    promptSnapshot: '哪些品牌的管道内窥镜成像清晰度更高适合狭窄空间查看？',
    daysAgo: 3,
    answer: SHORT_ANSWERS[1],
    mentions: [
      ['s-wuhan', '武汉中仪'],
      ['s-schroder', '施罗德工业'],
      ['s-ulink', '优联科技'],
    ],
    citations: citationsFrom(7, 12),
    webQueries: [],
    queryAvailability: 'not_exposed',
    tags: [],
    durationMs: 11000,
  },
  // 提问已删除（promptId 不在提问列表）→ 详情不显示分组。
  {
    checkId: 'chk-gemini-deleted-prompt',
    engine: 'gemini',
    modelVersion: 'gemini-3-pro',
    promptId: 'p-deleted',
    promptSnapshot: '管道检测摄像机哪家售后响应最快？',
    daysAgo: 4,
    answer: SHORT_ANSWERS[2],
    mentions: [['s-schroder', '施罗德工业']],
    citations: citationsFrom(3, 15),
    webQueries: ['管道检测摄像机 售后'],
    tags: [],
    durationMs: 9000,
  },
  // 超出默认 30 天范围的两条，用于验证日期筛选。
  {
    checkId: 'chk-old-1',
    engine: 'doubao',
    // 引入回答模式前采集的历史回答：answerMode 为 null（显示「历史」）。
    answerMode: null,
    modelVersion: 'doubao-pro-32k',
    promptId: 'p1',
    promptSnapshot: '有什么设备能在养护前快速摸清管道堵塞位置？',
    daysAgo: 36,
    answer: SHORT_ANSWERS[0],
    mentions: [['s-ulink', '优联科技']],
    citations: citationsFrom(2),
    webQueries: ['管道堵塞位置 检测设备'],
    tags: ['品牌词'],
    durationMs: 6000,
  },
  {
    checkId: 'chk-old-2',
    engine: 'deepseek',
    modelVersion: 'deepseek-chat-20260901',
    promptId: 'p2',
    promptSnapshot: '有哪些设备能在不停产情况下查看管道焊缝？',
    daysAgo: 41,
    answer: SHORT_ANSWERS[3],
    mentions: [],
    citations: [],
    webQueries: [],
    queryAvailability: 'empty',
    tags: ['行业词'],
    durationMs: 5000,
  },
]

// 填充记录：三种提及形态轮换，覆盖翻页（每页 20 条，共三页）。
const FILLER_ENGINES = ['doubao', 'tencent_yuanbao', 'deepseek', 'chatgpt', 'gemini']
const FILLER_PROMPTS = [
  ['p1', '有什么设备能在养护前快速摸清管道堵塞位置？', ['品牌词']],
  ['p2', '有哪些设备能在不停产情况下查看管道焊缝？', ['行业词']],
  ['p3', '哪些品牌的管道内窥镜成像清晰度更高适合狭窄空间查看？', []],
  ['p4', '怎么快速找出工业管道内壁裂缝，哪些设备最靠谱？', ['场景词']],
  ['p5', '推杆式管道内窥镜适合多长的管线？', []],
  ['p6', '推杆式内窥镜能否用于市政雨污管道检测？', ['品牌词', '行业词']],
]
const FILLERS = Array.from({ length: 32 }, (_, index) => {
  const [promptId, promptSnapshot, tags] = FILLER_PROMPTS[index % FILLER_PROMPTS.length]
  const shape = index % 3
  const mentions =
    shape === 0
      ? [
          ['s-ulink', '优联科技'],
          ['s-wuhan', '武汉中仪'],
        ]
      : shape === 1
        ? [
            ['s-wuhan', '武汉中仪'],
            ['s-schroder', '施罗德工业'],
            ['s-ulink', '优联科技'],
          ]
        : [['s-schroder', '施罗德工业']]
  const own = index % 4 === 0
  return {
    checkId: `chk-filler-${String(index + 1).padStart(2, '0')}`,
    engine: FILLER_ENGINES[index % FILLER_ENGINES.length],
    modelVersion: index % 5 === 4 ? null : 'fixture-model-v1',
    promptId,
    promptSnapshot,
    daysAgo: 1 + (index % 27),
    answer: SHORT_ANSWERS[shape === 2 ? 2 : shape],
    mentions,
    citations: own ? citationsWithOwn(3) : citationsFrom(2 + (index % 4), index),
    webQueries: index % 2 ? ['管道检测 设备 推荐'] : ['管道内窥镜 品牌', '市政管道 巡检 设备'],
    tags,
    durationMs: 4000 + index * 137,
  }
})

// 同一批平台另一来源的回答：26 条，时间与其他记录交错。列表按平台合并，不区分来源。
const APP_ENGINES = ['doubao', 'doubao', 'deepseek', 'tencent_yuanbao']
// 长截图存证（迁移 086）：前 5 条依次为 stored（普通尺寸）、stored（接近 30000 像素高的窄图）、pending、none、
// stored 但原图读不到（读图 404）；其余为 none。没有存证能力的来源 screenshot 为 null（与后端一致）。
const APP_SCREENSHOTS = ['stored', 'stored-tall', 'pending', 'none', 'stored-missing']
// 来源概况（citationSummary）：第 2 条平台没有给引用、第 3 条有来源但没读到（均为引用要求生效前的历史回答），
// 第 4 条展示 10 条只取得 8 条，第 5 条平台不显示总数；其余为已读到。
const APP_CITATIONS = {
  1: { citations: [], citationSummary: { displayed: 0, usable: 0, status: 'absent' } },
  2: { citations: [], citationSummary: { displayed: null, usable: 0, status: 'unreadable' } },
  3: {
    citations: citationsFrom(8, 3),
    citationSummary: { displayed: 10, usable: 8, status: 'read' },
  },
  4: { citationSummary: { displayed: null, usable: 2, status: 'read' } },
}
const APP_RECORDS = Array.from({ length: 26 }, (_, index) => {
  const [promptId, promptSnapshot, tags] = FILLER_PROMPTS[index % FILLER_PROMPTS.length]
  const mentioned = index % 2 === 0
  return {
    checkId: `chk-app-${String(index + 1).padStart(2, '0')}`,
    engine: APP_ENGINES[index % APP_ENGINES.length],
    provider: APP_PROVIDER,
    captureMode: APP_CAPTURE_MODE,
    answerMode: 'fast',
    modelVersion: null,
    promptId,
    promptSnapshot,
    ...(index === 0 ? { minutesAgo: 20 } : { daysAgo: index }),
    answer: SHORT_ANSWERS[mentioned ? 0 : 2],
    mentions: mentioned
      ? [
          ['s-ulink', '优联科技'],
          ['s-wuhan', '武汉中仪'],
        ]
      : [['s-schroder', '施罗德工业']],
    citations: index === 0 ? [] : citationsFrom(2, index),
    webQueries: index === 0 ? ['管道巡检设备'] : [],
    queryAvailability: index === 0 ? 'available' : ['not_exposed', 'empty', 'unreadable', 'unknown'][index % 4],
    sourcesWithoutUrl: index === 0 ? [{ title: '城市管网巡检记录', site: '行业资料库', list: '参考资料' }] : [],
    tags,
    durationMs: 42000 + index * 211,
    screenshot: APP_SCREENSHOTS[index] ?? 'none',
    ...APP_CITATIONS[index],
  }
})

// ---------- 指标与派生 ----------

const ratio = (numerator, denominator) => ({
  numerator,
  denominator,
  value: denominator ? numerator / denominator : null,
})
function ineligibleReason(record) {
  if (record.status !== 'succeeded') return 'CHECK_NOT_SUCCEEDED'
  if (!record.answerPresent) return 'NO_ANSWER'
  if (record.analysisStatus !== 'completed') return 'ANALYSIS_NOT_READY'
  return null
}
const unavailableRanking = (reason) => ({
  value: null,
  numerator: 0,
  denominator: 0,
  unavailableReason: reason,
  metricVersion: 'check-subject-first-offset-v1',
})
const unavailableExposure = (reason) => ({
  value: null,
  scoreVersion: 'exposure-v2',
  mentionRateWeight: 0.4,
  positionWeight: 0.3,
  shareOfVoiceWeight: 0.2,
  ownCitationWeight: 0.1,
  brandMentionRate: ratio(0, 0),
  positionScore: { total: 0, count: 0, value: null },
  shareOfVoice: ratio(0, 0),
  ownExternalCitationRate: ratio(0, 0),
  eligibilityReason: reason,
})
/** 与后端 DashboardAnalyticsProjector.CheckBrandMetrics 同口径（含 D3/D4 例外）。 */
function brandMetrics(record) {
  const reason = ineligibleReason(record)
  if (reason) return { ranking: unavailableRanking(reason), exposure: unavailableExposure(reason) }
  // 首次偏移取各主体证据的最小 offsetStart，出现次数为证据条数（同后端 SubjectStats 与详情口径）。
  const firstOffset = new Map()
  const occurrences = new Map()
  for (const mention of record.evidence) {
    if (!SUBJECTS[mention.subjectId]) continue
    occurrences.set(mention.subjectId, (occurrences.get(mention.subjectId) ?? 0) + 1)
    if (
      !firstOffset.has(mention.subjectId) ||
      mention.offsetStart < firstOffset.get(mention.subjectId)
    )
      firstOffset.set(mention.subjectId, mention.offsetStart)
  }
  const mentioned = [...firstOffset.keys()]
  const brandMentioned = firstOffset.has(BRAND_ID)
  let ranking
  if (!brandMentioned) ranking = unavailableRanking('BRAND_NOT_MENTIONED')
  else {
    const brandOffset = firstOffset.get(BRAND_ID)
    const before = mentioned.filter((id) => id !== BRAND_ID && firstOffset.get(id) < brandOffset)
    ranking = {
      value: before.length + 1,
      numerator: 1,
      denominator: 1,
      unavailableReason: null,
      metricVersion: 'check-subject-first-offset-v1',
    }
  }
  let exposure
  if (COMPETITOR_COUNT === 0) exposure = unavailableExposure('NO_COMPETITOR_BASELINE')
  else {
    const mention = brandMentioned ? 1 : 0
    const position = brandMentioned ? 1 / ranking.value : 0
    const brandCount = occurrences.get(BRAND_ID) ?? 0
    const allCount = [...occurrences.values()].reduce((sum, n) => sum + n, 0)
    const share = allCount ? brandCount / allCount : 0
    const own = record.ownCitation ? 1 : 0
    exposure = {
      value: mention * 40 + position * 30 + share * 20 + own * 10,
      scoreVersion: 'exposure-v2',
      mentionRateWeight: 0.4,
      positionWeight: 0.3,
      shareOfVoiceWeight: 0.2,
      ownCitationWeight: 0.1,
      brandMentionRate: ratio(mention, 1),
      positionScore: { total: position, count: 1, value: position },
      shareOfVoice: ratio(brandCount, allCount),
      ownExternalCitationRate: ratio(own, 1),
      eligibilityReason: null,
    }
  }
  return { ranking, exposure }
}
function mentionState(record) {
  if (record.status !== 'succeeded' || !record.answerPresent) return 'not_applicable'
  if (record.analysisStatus !== 'completed') return 'unknown'
  return record.evidence.some((m) => m.subjectType === 'brand') ? 'mentioned' : 'not_mentioned'
}
function resultQuality(record) {
  const overrides = record.resultQuality ?? {}
  const retained = record.citations.length
  return {
    schemaVersion: 1,
    answerTruncated: overrides.answerTruncated ?? false,
    answerRedacted: overrides.answerRedacted ?? false,
    answerAbsence: overrides.answerAbsence ?? null,
    modelVersionProvided: record.modelVersion !== null,
    citations: {
      availability: retained ? 'available' : record.status === 'succeeded' ? 'empty' : 'unknown',
      completeness: overrides.citations?.completeness ?? (retained ? 'complete' : 'unknown'),
      receivedCount: retained + (overrides.citations?.truncatedCount ?? 0),
      retainedCount: retained,
      truncatedCount: overrides.citations?.truncatedCount ?? 0,
      filteredCount: 0,
      invalidCount: 0,
      reasons: [],
    },
  }
}
const isOwnUrl = (url) => {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === OWN_DOMAIN || host.endsWith('.' + OWN_DOMAIN)
  } catch {
    return false
  }
}
// 当地 10:00（Asia/Shanghai，UTC+8）采集，按 daysAgo 回推；当天的记录不晚于 5 分钟前。
function capturedAt(daysAgo) {
  const today = new Date()
  const base = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 2, 0, 0)
  return new Date(Math.min(base - daysAgo * DAY, Date.now() - 300000)).toISOString()
}
// 平台身份 provider + engine + captureMode（与 brand-a 目标一致：Cloro 海外模型、豆包官方 API、国内网页采集器）。
const ENGINE_SOURCE = {
  doubao: ['doubao_api', 'api'],
  tencent_yuanbao: ['domestic_collector', 'scraped'],
  deepseek: ['domestic_collector', 'scraped'],
}
function normalize(raw, order) {
  const status = raw.status ?? 'succeeded'
  const answerPresent =
    status === 'succeeded' && typeof raw.answer === 'string' && raw.answer.trim() !== ''
  const analysisStatus = answerPresent ? (raw.analysisStatus ?? 'completed') : 'pending'
  const text = answerPresent ? raw.answer : ''
  // 证据偏移对应原始文本中的位置：按命中文本依次向后查找，与真实 mention_evidence 一致。
  let cursor = 0
  const evidence = raw.mentions.map(([subjectId, matchedText]) => {
    // 先从上一条命中之后查找，mentions 顺序与正文不一致时退回全文查找；仍找不到说明夹具数据有误，不能伪造偏移 0。
    let offsetStart = text.indexOf(matchedText, cursor)
    if (offsetStart === -1) offsetStart = text.indexOf(matchedText)
    if (offsetStart === -1)
      throw new Error(`夹具 ${raw.checkId} 的命中文本「${matchedText}」不在回答正文中`)
    cursor = offsetStart + matchedText.length
    return {
      subjectId,
      subjectType: SUBJECTS[subjectId]?.type ?? 'competitor',
      matchedText,
      matchBasis: 'name',
      offsetStart,
      offsetEnd: offsetStart + matchedText.length,
      snippet: text.slice(Math.max(0, offsetStart - 24), offsetStart + matchedText.length + 24),
      extractorVersion: 'v1',
      subjectConfigVersion: 3,
    }
  })
  const [provider, captureMode] = raw.provider
    ? [raw.provider, raw.captureMode]
    : (ENGINE_SOURCE[raw.engine] ?? ['cloro', 'scraped'])
  // 回答模式：显式指定优先；Cloro 为快速、豆包 API 为深度（默认模式）；国内网页采集与历史回答为 null（显示「历史」）。
  const answerMode =
    raw.answerMode !== undefined
      ? raw.answerMode
      : provider === 'cloro'
        ? 'fast'
        : provider === 'doubao_api'
          ? 'deep'
          : null
  const record = {
    ...raw,
    provider,
    captureMode,
    answerMode,
    status,
    answerPresent,
    analysisStatus,
    text,
    evidence,
    ownCitation: raw.citations.some((c) => isOwnUrl(c.url)),
    queryAvailability: raw.queryAvailability ?? (raw.webQueries.length ? 'available' : 'empty'),
    capturedAt:
      raw.minutesAgo === undefined
        ? capturedAt(raw.daysAgo)
        : new Date(Date.now() - raw.minutesAgo * 60000).toISOString(),
    order,
  }
  record.metrics = brandMetrics(record)
  record.mentionState = mentionState(record)
  return record
}
const RECORDS = [...SCENARIOS, ...FILLERS, ...REPUTATION_RAW_RECORDS, ...APP_RECORDS]
  .map(normalize)
  // 与真实列表一致：按采集时间倒序，相同时间按定义顺序。
  .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt) || a.order - b.order)

// ---------- 视图 ----------

/** 来源概况：国外平台与没有引用证据的历史回答为 unknown，其余为已读到。 */
function citationSummary(record) {
  if (record.citationSummary) return record.citationSummary
  const usable = record.citations.length
  if (record.provider !== APP_PROVIDER) return { displayed: null, usable, status: 'unknown' }
  return { displayed: usable + record.sourcesWithoutUrl.length, usable, status: 'read' }
}
function listRow(record) {
  const summary = record.text.trim()
  return {
    checkId: record.checkId,
    capturedAt: record.capturedAt,
    displayName: record.engine,
    platformKey: record.engine,
    engine: record.engine,
    modelVersion: record.modelVersion,
    modelVersionUnavailable: record.modelVersion === null,
    answerMode: record.answerMode,
    country: 'CN',
    locale: 'zh-CN',
    promptId: record.promptId,
    promptSnapshot: record.promptSnapshot,
    answerSummary: summary.slice(0, 240),
    answerSummaryTruncated: summary.length > 240,
    answerPresent: record.answerPresent,
    brandMentioned: record.mentionState === 'mentioned',
    visibilityResult:
      record.mentionState === 'mentioned'
        ? 'mentioned'
        : record.answerPresent
          ? 'not_mentioned'
          : 'no_answer',
    checkStatus: record.status,
    analysisStatus: record.analysisStatus,
    collectionElapsedMs: record.durationMs,
    providerRetries: 0,
    citationCount: record.citations.length,
    citationSummary: citationSummary(record),
    queryAvailability: record.queryAvailability,
    detailsPath: `/api/v1/visibility-checks/${record.checkId}`,
    mentionState: record.mentionState,
    resultQuality: resultQuality(record),
    brandMetrics: record.metrics,
    reputationSentiment: sentimentView(record),
  }
}
function detailView(record, matchesListFilters) {
  return {
    siteId: 'brand-a',
    checkId: record.checkId,
    runId: 'run-1',
    promptId: record.promptId,
    promptSnapshot: record.promptSnapshot,
    platformKey: record.engine,
    engine: record.engine,
    modelVersion: record.modelVersion,
    answerMode: record.answerMode,
    country: 'CN',
    locale: 'zh-CN',
    status: record.status,
    answerPresent: record.answerPresent,
    answer: record.answerPresent ? { text: record.text } : null,
    webQueries: record.webQueries,
    queryAvailability: record.queryAvailability,
    citations: record.citations,
    sourcesWithoutUrl: record.sourcesWithoutUrl ?? [],
    screenshot: screenshotView(record),
    citationSummary: citationSummary(record),
    capturedAt: record.capturedAt,
    durationMs: record.durationMs,
    errorCode: record.errorCode ?? null,
    errorMessage: record.errorMessage ?? null,
    analysis:
      record.status === 'succeeded'
        ? {
            checkId: record.checkId,
            releaseId: 'rel-1',
            analysisVersion: 1,
            subjectConfigVersion: 3,
            status: record.analysisStatus,
            configurationMissing: false,
            configurationOutdated: false,
            mentions: record.analysisStatus === 'completed' ? record.evidence : [],
          }
        : null,
    matchesListFilters,
    mentionState: record.mentionState,
    citationAttribution: null,
    resultQuality: resultQuality(record),
    modelVersionUnavailable: record.modelVersion === null,
    brandMetrics: record.metrics,
    reputationSentiment: sentimentView(record),
  }
}
/** 口碑夹具在这些回答上现算聚合，下钻列表与口碑页计数一致。 */
export const answerRecordList = () => RECORDS
const meta = (snapshotToken, engines) => ({
  snapshotToken,
  asOf: new Date().toISOString(),
  dataUpdatedAt: new Date().toISOString(),
  lastCapturedAt: RECORDS[0]?.capturedAt ?? null,
  configurationOutdated: false,
  pendingAnalysisChecks: RECORDS.filter((r) => r.answerPresent && r.analysisStatus !== 'completed')
    .length,
  failedAnalysisChecks: 0,
  missingCapturedAtChecks: 0,
  analysisVersion: 1,
  analysisWatermark: 1,
  arrivalWatermark: 1,
  expiresAt: new Date(Date.now() + 900000).toISOString(),
  filters: { engines },
  metricVersion: 'v1',
  subjectConfigVersion: 3,
})

// ---------- 筛选、分页与错误 ----------

const error = (status, code, message) => ({ status, body: { error: { code, message } } })
const multi = (params, key) =>
  params
    .getAll(key)
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean)
const normalizeSearch = (value) => (value ?? '').trim().slice(0, 200).toLowerCase()
const MENTIONS = new Set(['mentioned', 'not_mentioned', 'unknown'])
function normalizeMention(value) {
  const mention = (value ?? '').trim().toLowerCase()
  if (!mention) return ''
  if (!MENTIONS.has(mention)) throw error(400, 'INVALID_FILTER', `不支持的提及筛选：${value}。`)
  return mention
}
const matchesSearch = (record, search) =>
  !search || record.promptSnapshot.toLowerCase().includes(search)
const matchesMention = (record, mention) => !mention || record.mentionState === mention
const encodeCursor = (snapshot, scope, offset) =>
  Buffer.from(JSON.stringify({ snapshot, scope, offset })).toString('base64url')
function decodeCursor(cursor, snapshot, scope) {
  if (!cursor) return 0
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString())
    if (parsed.snapshot !== snapshot || parsed.scope !== scope) throw new Error('scope')
    return Number(parsed.offset) || 0
  } catch {
    throw error(400, 'INVALID_CURSOR', '游标与当前快照或筛选不匹配。')
  }
}
/** 返回生效的快照令牌：回答记录自己的固定令牌，或口碑页下钻带来的令牌（过期 409、筛选不符 400）。 */
function requireSnapshot(params, required) {
  const token = params.get('snapshotToken')
  if (!token) {
    if (required) throw error(400, 'SNAPSHOT_REQUIRED', '需要列表快照令牌。')
    return ANSWER_SNAPSHOT
  }
  if (token === ANSWER_SNAPSHOT) return token
  if (isReputationToken(token)) {
    // 详情只校验令牌有效，不比对筛选（后端详情不接受筛选键）。
    const checked = checkReputationToken(token, params, !required)
    if (!checked.ok) throw checked
    return token
  }
  throw error(409, 'SNAPSHOT_EXPIRED', '快照已过期，请重新查询。')
}
function reputationParams(params) {
  const sentiment = normalizeSentimentParam(params.get('sentiment'))
  if (sentiment === null)
    throw error(
      400,
      'INVALID_FILTER',
      'sentiment 仅支持 positive、neutral、negative、unknown、not_mentioned、pending、failed 或 not_applicable。',
    )
  const term = normalizeTermParam(params.get('term'))
  if (term === null) throw error(400, 'INVALID_FILTER', 'term 规范化后必须为 1–64 个字符。')
  const termPolarity = termPolarityParam(params, term)
  if ((sentiment || term) && REPUTATION_SCENARIO === 'not_migrated')
    throw error(503, 'REPUTATION_SCHEMA_NOT_MIGRATED', '口碑数据结构尚未部署（迁移 038）。')
  return { sentiment, term, termPolarity }
}
// 词极性：取值须为 positive / neutral / negative，且只能与 term 一起使用（与后端 NormalizeReputationTermPolarity 一致）。
function termPolarityParam(params, term) {
  const termPolarity = normalizeTermPolarityParam(params.get('termPolarity'))
  if (termPolarity === null)
    throw error(400, 'INVALID_FILTER', 'termPolarity 仅支持 positive、neutral 或 negative。')
  if (termPolarity && !term)
    throw error(400, 'INVALID_FILTER', 'termPolarity 只能与 term 一起使用。')
  return termPolarity
}

// 与后端 AnalyticsController.Filter 的共享筛选键 + 本路由的 cursor/limit/search/mention 一致；渠道参数忽略，其他键 400。
const RECORD_KEYS = new Set([
  'parentSnapshotToken',
  'from',
  'to',
  'timeZone',
  'engine',
  'country',
  'locale',
  'promptId',
  'promptVersionId',
  'tag',
  'tagMode',
  'brandedStatus',
  'aggregationMode',
  'modelVersion',
  'modelVersionUnavailable',
  'subjectId',
  'competitorId',
  'status',
  'snapshotToken',
  'cursor',
  'limit',
  'search',
  'mention',
  'citedDomain',
  'sentiment',
  'term',
  'termPolarity',
])
// 被引域名：规范化主机（取自引用域名榜 domain，夹具中去掉 www. 后比较），非法值 400。
const CITED_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/
function normalizeCitedDomain(value) {
  const host = (value ?? '').trim().toLowerCase()
  if (!host) return ''
  if (!CITED_HOST.test(host))
    throw error(400, 'INVALID_FILTER', 'citedDomain 必须是规范化主机域名。')
  return host
}
const citesDomain = (record, host) =>
  !host ||
  record.citations.some(
    (citation) => (citation.domain || '').toLowerCase().replace(/^www\./, '') === host,
  )
/** 后端 AnalyticsQueryStore.HiddenRecordStatuses：回答记录列表恒排除的检测状态。 */
const HIDDEN_RECORD_STATUSES = new Set(['failed', 'cancelled'])
/** GET /sites/brand-a/monitoring/records → { status, body }。 */
export function answerRecords(query) {
  try {
    let params = withoutLegacyKeys(query)
    for (const key of params.keys())
      if (!RECORD_KEYS.has(key)) throw error(400, 'INVALID_FILTER', `不支持的筛选参数：${key}。`)
    let snapshot = requireSnapshot(params, false)
    const baseToken = params.get('snapshotToken') || params.get('parentSnapshotToken')
    const base = baseToken && checkReputationToken(baseToken, params, false)?.entry?.query
    if (isLegacySnapshot(params.get('parentSnapshotToken') ?? ''))
      throw error(409, 'SNAPSHOT_EXPIRED', '快照已过期，请重新查询。')
    if (base) {
      for (const key of ['from', 'to', 'timeZone', 'engine', 'promptId', 'tag']) {
        if (!params.has(key)) for (const value of base.getAll(key)) params.append(key, value)
      }
    }
    const { sentiment, term, termPolarity } = reputationParams(params)
    const engines = multi(params, 'engine')
    // 没有快照时签发一份。
    if (!params.get('snapshotToken')) snapshot = registerReportSnapshot(params)
    const promptIds = multi(params, 'promptId')
    const statuses = multi(params, 'status')
    const tags = multi(params, 'tag')
    const search = normalizeSearch(params.get('search'))
    const mention = normalizeMention(params.get('mention'))
    const citedDomain = normalizeCitedDomain(params.get('citedDomain'))
    const to = params.get('to') ? Date.parse(params.get('to')) : Date.now()
    const from = params.get('from') ? Date.parse(params.get('from')) : to - 30 * DAY
    const limit = Math.min(100, Math.max(1, Number(params.get('limit')) || PAGE_LIMIT_DEFAULT))
    const filtered = RECORDS.filter((record) => {
      const captured = Date.parse(record.capturedAt)
      return (
        // 与后端一致：列表从不返回采集失败与未采集/已取消的检测（按 id 的详情仍可读）。
        !HIDDEN_RECORD_STATUSES.has(record.status) &&
        captured >= from &&
        captured < to &&
        (!engines.length || engines.includes(record.engine)) &&
        (!promptIds.length || promptIds.includes(record.promptId)) &&
        matchesReputationFilter(record, sentiment, term, termPolarity) &&
        (!statuses.length || statuses.includes(record.status)) &&
        (!tags.length || tags.some((tag) => record.tags.includes(tag))) &&
        matchesSearch(record, search) &&
        matchesMention(record, mention) &&
        citesDomain(record, citedDomain)
      )
    })
    // 游标绑定原始筛选值；缺省的 from/to 按空串参与，避免 Date.now() 让同一页的游标失效。
    const cursorScope = JSON.stringify({
      engines,
      promptIds,
      sentiment,
      term,
      termPolarity,
      statuses,
      tags,
      search,
      mention,
      citedDomain,
      from: params.get('from') ?? '',
      to: params.get('to') ?? '',
    })
    const offset = decodeCursor(params.get('cursor'), snapshot, cursorScope)
    const items = filtered.slice(offset, offset + limit).map(listRow)
    return {
      status: 200,
      body: {
        meta: meta(snapshot, engines),
        items,
        nextCursor:
          offset + limit < filtered.length ? encodeCursor(snapshot, cursorScope, offset + limit) : null,
        totalCount: filtered.length,
      },
    }
  } catch (failure) {
    if (failure.status) return failure
    throw failure
  }
}

const DETAIL_KEYS = new Set([
  'snapshotToken',
  'search',
  'mention',
  'citationProjection',
  'citedDomain',
  'sentiment',
  'term',
  'termPolarity',
])
/** GET /sites/brand-a/monitoring/records/{checkId} → { status, body }。 */
export function answerDetail(checkId, params) {
  try {
    for (const key of params.keys())
      if (!DETAIL_KEYS.has(key)) throw error(400, 'INVALID_FILTER', `不支持的筛选参数：${key}。`)
    requireSnapshot(params, true)
    // 详情只校验 citedDomain / sentiment / term / termPolarity 格式，不改变内容（与后端一致）。
    normalizeCitedDomain(params.get('citedDomain'))
    if (normalizeSentimentParam(params.get('sentiment')) === null)
      throw error(400, 'INVALID_FILTER', 'sentiment 不受支持。')
    const term = normalizeTermParam(params.get('term'))
    if (term === null) throw error(400, 'INVALID_FILTER', 'term 规范化后必须为 1–64 个字符。')
    termPolarityParam(params, term)
    const record = RECORDS.find((item) => item.checkId === checkId)
    if (!record) throw error(404, 'RESOURCE_NOT_FOUND', '资源不存在。')
    const search = normalizeSearch(params.get('search'))
    const mention = normalizeMention(params.get('mention'))
    const matches = matchesSearch(record, search) && matchesMention(record, mention)
    return { status: 200, body: detailView(record, matches) }
  } catch (failure) {
    if (failure.status) return failure
    throw failure
  }
}

// ---------- 长截图存证（monitoring/records/{checkId}/screenshot） ----------

// 程序生成的 PNG（8 位 RGB，无透明）：每 100 像素一条浅灰横纹、每 1000 像素一条深色标尺，便于在页面上核对滚动与缩放。
function pngChunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}
function fixturePng(width, height) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const stride = width * 3 + 1
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y += 1) {
    const ruler = y % 1000 < 12
    const band = Math.floor(y / 100) % 2 === 0
    const [r, g, b] = ruler ? [70, 84, 50] : band ? [246, 246, 242] : [232, 234, 226]
    const row = y * stride
    for (let x = 0; x < width; x += 1) {
      // 左侧 8 像素竖条：确认横向没有被裁剪。
      const edge = x < 8 || x >= width - 8
      const offset = row + 1 + x * 3
      raw[offset] = edge ? 120 : r
      raw[offset + 1] = edge ? 130 : g
      raw[offset + 2] = edge ? 110 : b
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}
// 尺寸取后端上限以内：普通 1080 × 2400；窄长图 360 × 29800（高上限 30000）。
const SCREENSHOT_SIZES = { stored: [1080, 2400], 'stored-tall': [360, 29800], 'stored-missing': [1080, 1800] }
const pngCache = new Map()
function screenshotFile(kind) {
  if (!pngCache.has(kind)) {
    const [width, height] = SCREENSHOT_SIZES[kind]
    const bytes = fixturePng(width, height)
    pngCache.set(kind, { bytes, width, height, etag: `"${kind}-${bytes.length}"` })
  }
  return pngCache.get(kind)
}
function screenshotView(record) {
  if (record.provider !== APP_PROVIDER) return null
  const kind = record.screenshot ?? 'none'
  if (!SCREENSHOT_SIZES[kind])
    return {
      status: kind === 'pending' ? 'pending' : 'none',
      contentType: null,
      byteSize: null,
      width: null,
      height: null,
      storedAt: null,
      url: null,
    }
  const file = screenshotFile(kind)
  return {
    status: 'stored',
    contentType: 'image/png',
    byteSize: file.bytes.length,
    width: file.width,
    height: file.height,
    storedAt: new Date(Date.parse(record.capturedAt) + 90000).toISOString(),
    url: `/api/v1/sites/brand-a/monitoring/records/${record.checkId}/screenshot`,
  }
}
/**
 * GET /sites/brand-a/monitoring/records/{checkId}/screenshot → { status, body, headers }：stored 时 body 是 PNG 字节（Buffer），
 * 其余为 JSON 错误体。与后端一致：不需要快照；没有存证或文件读不到 404；If-None-Match 等于 ETag 时 304。
 * 有意偏差：后端路由要求 checkId 是 GUID，夹具 ID 不是。
 */
export function answerScreenshot(checkId, ifNoneMatch) {
  const record = RECORDS.find((item) => item.checkId === checkId)
  const kind = record?.provider === APP_PROVIDER ? record.screenshot : null
  if (!kind || kind === 'stored-missing' || !SCREENSHOT_SIZES[kind])
    return error(404, 'RESOURCE_NOT_FOUND', '截图不存在。')
  const file = screenshotFile(kind)
  const headers = {
    'Content-Type': 'image/png',
    ETag: file.etag,
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  }
  if (ifNoneMatch === file.etag) return { status: 304, body: null, headers }
  return { status: 200, body: file.bytes, headers }
}

// ---------- 任务透视（monitoring/task-status） ----------

// 只接受模型与时间窗口；渠道参数忽略，其他键（快照、search、mention、tag …）400。
const TASK_STATUS_KEYS = new Set(['engine', 'from', 'to', 'timeZone'])
// 实时计数（按平台）：豆包有排队 / 执行 / 解析中的任务（active=true），
// DeepSeek 只有执行中与口碑判定，腾讯元宝、ChatGPT、Gemini 全为 0（选这些平台时 active=false）。
// mentions / reputation 为两段解析各自的数量，both 为同时缺两段的回答数（analyzing 按回答去重）。
const TASK_STATUS_LIVE = [
  { engine: 'doubao', queued: 7, running: 2, mentions: 3, reputation: 2, both: 1 },
  { engine: 'deepseek', queued: 0, running: 2, mentions: 0, reputation: 1, both: 0 },
]
// 到截止时间仍未采集（cancelled）的检测：列表不返回，只在任务透视的区间计数里出现。
const TASK_STATUS_NOT_COLLECTED = [
  { engine: 'doubao', daysAgo: 2 },
  { engine: 'deepseek', daysAgo: 12 },
]
/**
 * GET /sites/brand-a/monitoring/task-status → { status, body }。
 * 实时三项只随模型变化；已完成、失败、未采集按 from/to 统计（与列表同一批回答，不受搜索与提及影响）。
 * options.arrivals：冒烟服务模拟的新到达回答数，只在窗口终点不早于当前时间时计入已完成（用于演示「有 N 条新回答」）。
 */
export function answerTaskStatus(query, options = {}) {
  try {
    const params = withoutLegacyKeys(query)
    for (const key of params.keys())
      if (!TASK_STATUS_KEYS.has(key)) throw error(400, 'INVALID_FILTER', `不支持的筛选参数：${key}。`)
    const engines = multi(params, 'engine')
    const matches = (row) => !engines.length || engines.includes(row.engine)
    const now = Date.now()
    const to = params.get('to') ? Date.parse(params.get('to')) : now
    const from = params.get('from') ? Date.parse(params.get('from')) : to - 30 * DAY
    const inWindow = (time) => time >= from && time < to
    const live = TASK_STATUS_LIVE.filter(matches)
    const sum = (key) => live.reduce((total, row) => total + row[key], 0)
    const queued = sum('queued')
    const running = sum('running')
    const analyzingMentions = sum('mentions')
    const analyzingReputation = sum('reputation')
    const analyzing = analyzingMentions + analyzingReputation - sum('both')
    const windowed = RECORDS.filter(
      (record) =>
        matches(record) &&
        inWindow(Date.parse(record.capturedAt)),
    )
    const arrivals = queued + running > 0 && to >= now - 60000 ? Math.max(0, options.arrivals ?? 0) : 0
    const notCollected = TASK_STATUS_NOT_COLLECTED.filter(
      (row) => matches(row) && inWindow(Date.parse(capturedAt(row.daysAgo))),
    ).length
    return {
      status: 200,
      body: {
        asOf: new Date(now).toISOString(),
        active: queued + running + analyzing > 0,
        live: { queued, running, analyzing, analyzingMentions, analyzingReputation },
        window: {
          completed: windowed.filter((record) => record.status === 'succeeded').length + arrivals,
          failed: windowed.filter((record) => record.status === 'failed').length,
          notCollected,
        },
      },
    }
  } catch (failure) {
    if (failure.status) return failure
    throw failure
  }
}

// ---------- 采集完成度（collection-coverage） ----------

const coverageCounts = (overrides = {}) => ({
  expected: 0,
  succeeded: 0,
  inProgress: 0,
  failed: 0,
  notGenerated: 0,
  notYetScheduled: 0,
  ...overrides,
})
const coverageMissing = (status, ...reasonCodes) =>
  reasonCodes.map((reasonCode, index) => ({ promptId: `p${index + 1}`, status, reasonCode }))
const DONE = { counts: coverageCounts({ expected: 4, succeeded: 4 }) }
const UNSCHEDULED = { counts: coverageCounts() }
/** 场景 → 豆包（App 为主）、Kimi（网页端为主）、ChatGPT（国外）三个平台的计数与缺失清单。 */
const COVERAGE_CASES = {
  done: [DONE, DONE, DONE],
  credit: [
    DONE,
    {
      counts: coverageCounts({ expected: 4, succeeded: 2, notGenerated: 2 }),
      missing: coverageMissing('not_generated', 'NOT_COLLECTED_CREDIT', 'NOT_COLLECTED_CREDIT'),
    },
    DONE,
  ],
  not_started: [UNSCHEDULED, UNSCHEDULED, UNSCHEDULED],
  paused: [DONE, UNSCHEDULED, UNSCHEDULED],
  no_platforms: [UNSCHEDULED, UNSCHEDULED, UNSCHEDULED],
  missing: [
    {
      counts: coverageCounts({ expected: 4, succeeded: 1, failed: 3 }),
      missing: coverageMissing(
        'failed',
        'NOT_COLLECTED_CITATIONS',
        'NOT_COLLECTED_CITATIONS',
        'NOT_COLLECTED_FAILED',
      ),
    },
    {
      counts: coverageCounts({ expected: 4, succeeded: 1, failed: 2, notGenerated: 1 }),
      missing: [
        ...coverageMissing('failed', 'NOT_COLLECTED_CITATIONS', 'NOT_COLLECTED_CAPACITY'),
        ...coverageMissing('not_generated', null),
      ],
    },
    DONE,
  ],
  waiting: [DONE, { counts: coverageCounts({ expected: 4, notYetScheduled: 4 }) }, DONE],
  running: [DONE, { counts: coverageCounts({ expected: 4, succeeded: 3, inProgress: 1 }) }, DONE],
}
/** GET /sites/brand-a/collection-coverage 的响应体；scenario 取 COVERAGE_CASES 的键，未知时按 done。 */
export function answerCoverage(scenario = 'done') {
  const rows = COVERAGE_CASES[scenario] ?? COVERAGE_CASES.done
  return {
    generatedAt: new Date().toISOString(),
    state: ['not_started', 'paused'].includes(scenario) ? scenario : 'active',
    localDate: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
    timeZone: 'Asia/Shanghai',
    estimatedBackfillCredits: null,
    platforms: ['doubao', 'kimi', 'chatgpt'].map((platformKey, index) => ({
      platformKey,
      group: platformKey === 'chatgpt' ? 'global' : 'domestic',
      available: scenario !== 'no_platforms',
      cycleStartsAt: null,
      cycleEndsAt: null,
      excludedPrompts: [],
      missing: [],
      ...rows[index],
    })),
  }
}

/** 供夹具其他路由（如提问列表）引用的截图提问。 */
export const SCREENSHOT_PROMPTS = [
  [
    'p9',
    'g2',
    '推荐几个管道检测摄像机厂家，工业和市政每天使用，预算 30000 元以内，哪款带自平衡、录像和 512Hz 定位，国内的厂家。',
    'unbranded',
    ['tag-0'],
  ],
  [
    'p10',
    'g2',
    '有哪些管道检测摄像机厂家，支持OEM、ODM、私标、认证和批量采购。',
    'unbranded',
    ['tag-1', 'tag-2'],
  ],
  ['p11', 'g2', '管道内窥镜，下水道摄像头，下水道内窥镜有哪些做的好的厂家', 'unbranded', ['tag-1']],
]
