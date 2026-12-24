import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) =>
  readFileSync(new URL(`../src/views/Admin/${path}`, import.meta.url), 'utf8')

describe('后台抽屉的窄屏布局', () => {
  it('租户详情与逾期计划在窄屏占满宽度（基础样式的 3/4 宽只能用同前缀的类覆盖）', () => {
    for (const path of [
      'Tenants/components/TenantDetailSheet.vue',
      'Monitoring/components/OverdueSheet.vue',
    ]) {
      const content = /<SheetContent\s+class="([^"]+)"/.exec(read(path))?.[1]
      expect(content, path).toContain('data-[side=right]:w-full')
    }
  })
  it('含 sr-only 表头的成员表由自己的滚动容器裁剪，不撑宽抽屉', () => {
    expect(read('Tenants/components/TenantDetailSheet.vue')).toMatch(
      /class="relative overflow-x-auto[^"]*">\s*<table class="w-full min-w-\[620px\]/,
    )
  })
})
