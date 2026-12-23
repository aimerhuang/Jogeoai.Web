import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '@vue/compiler-sfc'
import { planEngines } from '@/views/Subscription/logic'

const source = readFileSync(
  new URL('../src/components/common/ModelMark.vue', import.meta.url),
  'utf8',
)
const logoUrl = (file: string) => new URL(`../src/assets/model-logos/${file}`, import.meta.url)
/** 引擎代码对应的本地 logo 文件名（.svg 或 .png），不存在时为 undefined。 */
const logoFileName = (code: string) =>
  [`${code}.svg`, `${code}.png`].find((file) => existsSync(logoUrl(file)))

describe('ModelMark', () => {
  it('SFC 可解析，logo 来自本地资源，不请求外部图标', () => {
    expect(parse(source).errors).toEqual([])
    expect(source).toContain("import.meta.glob<string>('../../assets/model-logos/*.{svg,png}'")
    expect(source).not.toMatch(/https?:\/\/|favicon/)
  })

  it('已核实的模型都有本地 logo，未知模型灰底首字兜底', () => {
    for (const code of [
      'doubao',
      'tencent_yuanbao',
      'deepseek',
      'qwen',
      'kimi',
      'ernie',
      'zhipu_qingyan',
      'chatgpt',
      'perplexity',
      'copilot',
      'gemini',
      'google',
    ])
      expect(logoFileName(code), code).toBeDefined()
    expect(source).toContain("'google-ai-mode': 'google'")
    expect(source).toContain("'google-ai-overview': 'google'")
    expect(source).toContain('bg-foreground/10')
    expect(source).toContain('resolveModelName')
  })

  it('豆包使用官方位图标识并铺满圆形，其余 logo 保留白底描边', () => {
    expect(logoFileName('doubao')).toBe('doubao.png')
    expect(existsSync(logoUrl('doubao.svg'))).toBe(false)
    const png = readFileSync(logoUrl('doubao.png'))
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(128)
    expect(png.readUInt32BE(20)).toBe(128)
    expect(source).toContain("new Set(['doubao'])")
    expect(source).toContain('size-full rounded-full object-cover')
    expect(source).toContain('border border-border bg-white')
    expect(source).toContain('size-[65%]')
  })

  it('logo 文件不引用外部资源', () => {
    for (const code of ['chatgpt', 'kimi', 'copilot', 'google'])
      expect(readFileSync(logoUrl(`${code}.svg`), 'utf8')).not.toMatch(
        /xlink:href|<image|https?:\/\/(?!www\.w3\.org)/,
      )
  })

  it('套餐卡片引擎使用后端引擎代码，均有 logo', () => {
    const engines = planEngines({ code: 'pro' })
    expect(engines.length).toBeGreaterThan(0)
    for (const { key } of engines) {
      const code = key.startsWith('google-') ? 'google' : key
      expect(logoFileName(code), key).toBeDefined()
    }
  })
})
