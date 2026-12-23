/**
 * 首页预渲染入口：仅供 scripts/prerender-home.mjs 在构建时以 SSR 方式打包调用，不进入浏览器产物。
 * 产出的 dist/home.html 由 nginx 对 `/` 精确匹配返回；其余路径仍回退 dist/index.html。
 */
import { createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import Home from '@/views/Home/index.vue'
import { FAQ_ITEMS } from '@/views/Home/homeData'

/** 与路由 Home 的 meta.title 及 guards.ts 的标题格式一致，避免挂载后标题变化。 */
export const HOME_TITLE = 'AI 搜索品牌可见度监测 · Jogeo AI'
export const HOME_DESCRIPTION =
  'Jogeo AI 持续追踪豆包、DeepSeek、腾讯元宝、千问等大模型如何提及、评价与引用你的品牌，免费体检看看你的品牌在 AI 回答中排第几。'

export async function renderHome() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/free-check', '/login', '/register', '/check/:token'].map((path) => ({
      path,
      component: Home,
    })),
  })
  await router.push('/')
  await router.isReady()
  const app = createSSRApp(Home).use(createPinia()).use(router)
  return renderToString(app)
}

export function faqJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_ITEMS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  }
}
