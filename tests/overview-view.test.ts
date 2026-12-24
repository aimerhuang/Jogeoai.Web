import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '@vue/compiler-sfc'

const read = (path: string) =>
  readFileSync(new URL(`../src/views/Overview/${path}`, import.meta.url), 'utf8')

describe('Overview 视图', () => {
  it('index.vue 不直接发请求，只经 useDashboard', () => {
    const source = read('index.vue')
    expect(source).not.toMatch(/analyticsApi|request\.get|axios/)
    expect(source).toMatch(/useDashboard\(\)/)
  })
  it('数据质量提示不再提到采集方式', () => {
    const source = read('components/QualityNotice.vue')
    expect(source).not.toMatch(/采集方式|answerCountsByChannel/)
    expect(source).toContain('条回答待分析，指标可能偏低')
  })
  it('上期加载失败、回答分析失败等系统告警不展示给用户', () => {
    for (const file of ['components/QualityNotice.vue', 'index.vue', '../Prompts/index.vue'])
      expect(read(file)).not.toMatch(/previousError|previous-error|上一周期数据加载失败|条回答分析失败/)
  })
  it('所有 SFC 可解析且不含 Element Plus', () => {
    for (const file of [
      'index.vue',
      'components/FilterBar.vue',
      'components/KpiCards.vue',
      'components/TrendChart.vue',
      'components/CompetitorRanking.vue',
      'components/GroupTables.vue',
      'components/QualityNotice.vue',
      'components/CitationSources.vue',
      'components/CitationRankings.vue',
      'components/RankingCard.vue',
      'components/RankBadge.vue',
      'OverviewRoot.vue',
      'Citations/index.vue',
      'Citations/CitationUrlTable.vue',
      'components/DomainDetailSheet.vue',
      'components/DomainPlatformCard.vue',
      'components/DomainArticleList.vue',
      'components/CitationCountChart.vue',
    ]) {
      const source = read(file)
      expect(source).not.toMatch(/element-plus|<el-/)
      expect(parse(source).errors).toEqual([])
    }
  })

  it('引用来源的两张宽表在窄屏横向滚动，不裁掉也不压扁列', () => {
    for (const file of ['components/CitationSources.vue', 'Citations/CitationUrlTable.vue'])
      expect(read(file)).toMatch(
        /<div class="overflow-x-auto rounded-lg border">\s*<table class="w-full min-w-\[\d+px\]/,
      )
  })

  it('首页用 CitationRankings 双卡替换域名来源，不再渲染环形图', () => {
    const index = read('index.vue')
    expect(index).toMatch(/<CitationRankings\b/)
    expect(index).not.toMatch(/<CitationSources\b|CitationDonut/)
    const rankings = read('components/CitationRankings.vue')
    expect(rankings).not.toMatch(/CitationDonut|request\.get|axios/)
    // 一次 summary：域名 Top5 与文章 Top5 同一快照，总数取 summary.metrics
    expect(rankings.match(/useCitationSources\(/g)).toHaveLength(1)
    expect(rankings).toMatch(/const TOP = 5/)
    expect(rankings).toMatch(/pageSize: TOP/)
    expect(rankings).toMatch(/useCitationUrls\(\{\s*summary: \(\) => sources\.summary\.value/)
    expect(rankings).toMatch(/limit: TOP/)
    expect(rankings).toMatch(/metrics\.distinctDomains/)
    expect(rankings).toMatch(/metrics\.distinctUrls/)
    expect(rankings).toMatch(/引用域名排行榜/)
    expect(rankings).toMatch(/引用文章排行榜/)
    expect(rankings).toMatch(/name: 'OverviewCitations'/)
    expect(rankings).toMatch(/citationsLinkQuery\(tab,/)
    // 点击域名名称打开详情抽屉，外链改为域名旁的小图标
    expect(rankings).toMatch(/<button[^>]*\n[^]*?@click="drawer\.show\(row\.domain\)"/)
    expect(rankings).toMatch(/<ExternalLink class="size-3\.5" aria-hidden="true" \/>/)
    // 外链新窗口打开且不泄露 opener / referrer
    expect(rankings.match(/target="_blank"/g)?.length).toBe(
      rankings.match(/rel="noopener noreferrer"/g)?.length,
    )
    const card = read('components/RankingCard.vue')
    expect(card).toMatch(/共 \{\{ formatNumber\(total\) \}\} 条/)
    expect(card).toMatch(/查看全部/)
    expect(card).toMatch(/state === 'loading'/)
    expect(card).toMatch(/state === 'error'/)
    expect(card).toMatch(/state === 'empty'/)
  })
  it('分组卡：指标名在卡片外上方，环比读取后端差值并区分持平与不可比', () => {
    const source = read('components/GroupTables.vue')
    const template = source.slice(source.indexOf('<template>'))
    expect(template.indexOf('<h3')).toBeGreaterThan(-1)
    expect(template.indexOf('<h3')).toBeLessThan(template.indexOf('rounded-xl border bg-card'))
    expect(source).toMatch(/groupDelta\(/)
    expect(source).toMatch(/持平/)
    expect(template).toMatch(/>分组</)
    expect(template).toMatch(/>当前值</)
    expect(template).toMatch(/>环比</)
  })
  it('站点图标逻辑只在共享 SiteIcon 中，域名来源复用它', () => {
    for (const file of [
      'components/CitationSources.vue',
      'components/CitationRankings.vue',
      'Citations/CitationUrlTable.vue',
    ]) {
      const source = read(file)
      expect(source, file).toContain("import SiteIcon from '@/components/common/SiteIcon.vue'")
      expect(source, file).toMatch(/<SiteIcon :domain="row.domain" \/>/)
      expect(source, file).not.toMatch(/favicon|markBroken|<img/)
    }
  })

  it('引用来源页：一次 summary 两个 Tab 共用，tab/range/engine 与 query 同步', () => {
    const page = read('Citations/index.vue')
    expect(page).not.toMatch(/citationDomainsApi|request\.get|axios/)
    expect(page.match(/useCitationSources\(/g)).toHaveLength(1)
    expect(page.match(/useCitationUrls\(/g)).toHaveLength(1)
    expect(page).toMatch(/const PAGE_SIZE = 15/)
    expect(page).toMatch(/pageSize: PAGE_SIZE/)
    expect(page).toMatch(/useCitationUrls\(\{\s*summary: \(\) => sources\.summary\.value/)
    expect(page).toMatch(/limit: PAGE_SIZE/)
    expect(page).toMatch(/usePageScope\(\)/)
    expect(page).toMatch(/citationTabFromQuery\(route\.query\)/)
    expect(page).toMatch(/citationFiltersFromQuery\(route\.query\)/)
    expect(page).toMatch(/router\.replace\(\{ query \}\)/)
    expect(page).toMatch(/返回概览/)
    expect(page).toMatch(/name: 'Overview',\s*query: overviewQueryFromCitations\(filters\.value\)/)
    expect(page).toMatch(/引用域名/)
    expect(page).toMatch(/引用文章/)
    // 精简筛选：只传模型选项源，不渲染分组/竞品/标签
    expect(page).toMatch(/<FilterBar\b/)
    expect(page).not.toMatch(/:groups=|:competitors=|:tags=/)
    expect(page).toMatch(/<CitationSources v-if="tab === 'domains'" :sources="sources" \/>/)
    expect(page).toMatch(/<CitationUrlTable v-else :sources="sources" :urls="urls" \/>/)
  })
  it('域名 Tab 复用 CitationSources：接收共享实例，新增排名列，首屏重试走 retryDomains', () => {
    const source = read('components/CitationSources.vue')
    expect(source).not.toMatch(/useCitationSources\(/)
    expect(source).toMatch(/defineProps<\{ sources: CitationSourcesInstance \}>/)
    const template = source.slice(source.indexOf('<template>'))
    const head = template.slice(template.indexOf('<thead'), template.indexOf('</thead>'))
    expect(head.indexOf('排名')).toBeGreaterThan(-1)
    expect(head.indexOf('排名')).toBeLessThan(head.indexOf('>域名<'))
    expect(template).toMatch(/<RankBadge\s/)
    expect(template).toMatch(/rankChange\(row\.rank, row\.previousRank, 'previousRank' in row\)/)
    expect(template).toMatch(/@click="sources\.retryDomains"/)
    expect(template).not.toMatch(/colspan="4"/)
    expect(template).toMatch(/CitationDonut/)
  })
  it('文章 Tab：排名 / 文章标题 / 来源域名 / 引用次数，外链仅 http(s) 且不泄露 opener', () => {
    const source = read('Citations/CitationUrlTable.vue')
    const template = source.slice(source.indexOf('<template>'))
    const head = template.slice(template.indexOf('<thead'), template.indexOf('</thead>'))
    const order = ['>排名<', '>文章标题<', '>来源域名<', '>引用次数<'].map((label) =>
      head.indexOf(label),
    )
    expect(order.every((index) => index > -1)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(template).toMatch(/<SiteIcon :domain="row\.domain" \/>/)
    expect(template).toMatch(/articleTitle\(row\)\.label/)
    expect(template).toMatch(/citationExternalUrl\(row\.url\)/)
    expect(template.match(/target="_blank"/g)?.length).toBe(
      template.match(/rel="noopener noreferrer"/g)?.length,
    )
    expect(template).toMatch(/citationPercentage\(row\.eventShare\)/)
    expect(template).toMatch(/共 \{\{ formatNumber\(filteredCount\) \}\} 条/)
    expect(template).toMatch(/@click="urls\.retry"/)
    // 页码条与域名表共用 CursorPager，不复制分页模板。
    expect(template).toMatch(/<CursorPager\b/)
    expect(template).toMatch(/:loaded-pages="pages\.length"/)
    expect(template).toMatch(/@next="urls\.nextPage"/)
    expect(template).toMatch(/@go="urls\.goToPage"/)
    expect(template).toMatch(/:next-disabled="needsRefresh"/)
    expect(read('components/CitationSources.vue')).toMatch(/<CursorPager\b/)
    expect(template).toMatch(/citationEmptyText\(/)
    expect(template).toMatch(/needsRefresh/)
    expect(source).not.toMatch(/useCitationUrls\(|useCitationSources\(/)
  })
})
