import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '@vue/compiler-sfc'
import {
  citationFaviconUrl,
  SITE_INITIAL_PALETTE,
  siteInitial,
  siteInitialColor,
} from '@/utils/citationDomains'

const source = readFileSync(
  new URL('../src/components/common/SiteIcon.vue', import.meta.url),
  'utf8',
)

describe('citationFaviconUrl', () => {
  it('规范化主机走本站 site-icons 接口（小写、编码），不直连站点', () => {
    expect(citationFaviconUrl('zy-cam.com')).toBe('/api/v1/site-icons/zy-cam.com')
    expect(citationFaviconUrl('WWW.Example.COM')).toBe('/api/v1/site-icons/www.example.com')
    expect(citationFaviconUrl('a.b.c-d.cn')).toBe('/api/v1/site-icons/a.b.c-d.cn')
  })
  it('非 ASCII 主机、带路径/端口/协议或空值返回 null', () => {
    for (const domain of [
      '',
      '中文.com',
      'example.com/path',
      'example.com:8080',
      'https://example.com',
      'a b.com',
      'javascript:alert(1)',
      '.',
      '..',
    ])
      expect(citationFaviconUrl(domain), domain).toBeNull()
  })
})

describe('首字母兜底', () => {
  it('去掉 www. 取第一个字母或数字', () => {
    expect(siteInitial('www.zhihu.com')).toBe('Z')
    expect(siteInitial('36kr.com')).toBe('3')
    expect(siteInitial('--')).toBe('#')
  })
  it('配色对同一域名稳定（忽略大小写），且来自固定 8 色调色板', () => {
    expect(SITE_INITIAL_PALETTE).toHaveLength(8)
    expect(new Set(SITE_INITIAL_PALETTE).size).toBe(8)
    for (const domain of ['zy-cam.com', 'sanyipace.com', 'inspectioncamera.cn']) {
      expect(siteInitialColor(domain)).toBe(siteInitialColor(domain))
      expect(siteInitialColor(domain.toUpperCase())).toBe(siteInitialColor(domain))
      expect(SITE_INITIAL_PALETTE).toContain(siteInitialColor(domain))
    }
  })
  it('不同域名分散到多种颜色', () => {
    const domains = [
      'zy-cam.com',
      'sanyipace.com',
      'srodcn.com',
      'bwell-tec.com',
      'wohlerusa.com',
      'iesdouyin.com',
      'inspectioncamera.cn',
      'zhihu.com',
      '36kr.com',
      'baidu.com',
    ]
    expect(new Set(domains.map(siteInitialColor)).size).toBeGreaterThanOrEqual(4)
  })
  it('每种颜色同时提供亮色与暗色主题的背景和文字', () => {
    for (const classes of SITE_INITIAL_PALETTE) {
      expect(classes).toMatch(/(^| )bg-[a-z]+-\d+ /)
      expect(classes).toMatch(/ text-[a-z]+-\d+ /)
      expect(classes).toMatch(/ dark:bg-[a-z]+-\d+\/\d+ /)
      expect(classes).toMatch(/ dark:text-[a-z]+-\d+$/)
    }
  })
})

describe('SiteIcon 组件', () => {
  const template = source.slice(source.indexOf('<template>'))
  it('SFC 可解析，图片地址只来自 citationFaviconUrl，不设置 referrerpolicy', () => {
    expect(parse(source).errors).toEqual([])
    expect(source).toMatch(/citationFaviconUrl\(props\.domain\)/)
    expect(source).not.toMatch(/https?:\/\/|favicon\.ico|referrerpolicy/)
  })
  it('加载前先显示首字母，load 后切换为图片，error 后回退首字母并移除图片', () => {
    // 首字母在未 loaded 时渲染；图片在 loaded 前透明叠放（仍参与布局，lazy 加载照常触发）。
    expect(template).toMatch(/<template v-if="!loaded">\{\{ siteInitial\(domain\) \}\}<\/template>/)
    expect(template).toMatch(/:class="loaded \? 'opacity-100' : 'opacity-0'"/)
    expect(template).toMatch(/@load="status = 'loaded'"/)
    expect(template).toMatch(/@error="status = 'failed'"/)
    expect(source).toMatch(/status\.value === 'failed' \? null : iconUrl\.value/)
    expect(template).toMatch(/<img\s+v-if="src"\s+:key="src"/)
    expect(template).toMatch(/loaded \? 'bg-white' : siteInitialColor\(domain\)/)
  })
  it('图标地址变化时重置加载状态（按地址而非原始 domain，避免仅大小写变化时卡在首字母）', () => {
    expect(source).toMatch(
      /const iconUrl = computed\(\(\) => citationFaviconUrl\(props\.domain\)\)/,
    )
    expect(source).toMatch(/watch\(iconUrl, \(\) => \{\s*status\.value = 'pending'\s*\}\)/)
  })
  it('默认 size-5 圆形，调用方 class 经 cn 合并覆盖', () => {
    expect(template).toMatch(/size-5[^']*rounded-full/)
    expect(template).toMatch(/props\.class,/)
    expect(source).toMatch(/import \{ cn \} from '@\/lib\/utils'/)
  })
})

describe('fixture', () => {
  it('冒烟服务器对 /site-icons/* 返回 404，预览不访问外网', () => {
    const fixture = readFileSync(new URL('./dashboard-smoke-server.mjs', import.meta.url), 'utf8')
    expect(fixture).toMatch(/path\.startsWith\('\/site-icons\/'\)\)\s*return send\(\s*404,/)
    expect(fixture).toContain("code: 'SITE_ICON_NOT_FOUND'")
  })
})
