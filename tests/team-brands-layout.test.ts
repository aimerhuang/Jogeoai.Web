import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../src/views/Team/Brands/index.vue', import.meta.url), 'utf8')

describe('品牌管理精简布局', () => {
  it('移除右侧目录及其预留列、滚动观察状态', () => {
    expect(source).not.toContain('PageToc')
    expect(source).not.toContain('tocRevision')
    expect(source).not.toContain('xl:grid-cols-[minmax(0,1fr)_200px]')
  })

  it('保留品牌列表与全部业务区块', () => {
    expect(source).toContain('lg:grid-cols-[260px_minmax(0,1fr)]')
    for (const component of [
      'BrandList',
      'BrandInfoSection',
      'CompetitorsSection',
      'MonitoringSection',
      'MembersSection',
    ]) {
      expect(source).toContain(`<${component}`)
    }
  })
})
