// 构建后预渲染首页：以 SSR 打包 src/prerender/home.ts，渲染 `/` 并写入 dist/home.html。
// dist/index.html 保持空壳 SPA，避免其他路由回退时带上首页正文与 canonical。
// 站点绝对地址取 VITE_SITE_URL（默认 https://jogeoai.com）。
import { readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, loadEnv } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = fileURLToPath(new URL('../node_modules/.cache/prerender-home', import.meta.url))
const env = loadEnv('production', root, '')
const siteUrl = (process.env.VITE_SITE_URL || env.VITE_SITE_URL || 'https://jogeoai.com').replace(
  /\/+$/,
  '',
)

const escapeHtml = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
// JSON-LD 放进 <script> 时转义 `<`，防止内容提前闭合标签。
const jsonForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

await build({
  root,
  logLevel: 'warn',
  build: { ssr: 'src/prerender/home.ts', outDir, emptyOutDir: true, minify: false },
})

const entry = pathToFileURL(`${outDir}/home.js`).href
const { renderHome, faqJsonLd, HOME_TITLE, HOME_DESCRIPTION } = await import(entry)
const appHtml = await renderHome()

const shell = await readFile(`${root}/dist/index.html`, 'utf8')
if (!shell.includes('<div id="app"></div>') || !shell.includes('<title>')) {
  throw new Error('dist/index.html 缺少 <div id="app"></div> 或 <title>，无法预渲染首页')
}

const canonical = `${siteUrl}/`
const head = [
  `<title>${escapeHtml(HOME_TITLE)}</title>`,
  `<meta name="description" content="${escapeHtml(HOME_DESCRIPTION)}" />`,
  `<link rel="canonical" href="${canonical}" />`,
  `<meta property="og:type" content="website" />`,
  `<meta property="og:site_name" content="Jogeo AI" />`,
  `<meta property="og:title" content="${escapeHtml(HOME_TITLE)}" />`,
  `<meta property="og:description" content="${escapeHtml(HOME_DESCRIPTION)}" />`,
  `<meta property="og:url" content="${canonical}" />`,
  `<meta property="og:locale" content="zh_CN" />`,
  `<script type="application/ld+json">${jsonForScript(faqJsonLd())}</script>`,
].join('\n    ')

const html = shell
  .replace(/<title>[^<]*<\/title>/, head)
  .replace('<div id="app"></div>', `<div id="app">${appHtml}</div>`)

await writeFile(`${root}/dist/home.html`, html)
await rm(outDir, { recursive: true, force: true })
console.log(
  `prerender: dist/home.html (${Math.round(html.length / 1024)} KB, canonical ${canonical})`,
)
