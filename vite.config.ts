import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// 开发时也响应 /blog.css：后端按非开发配置（Blog:StylesheetUrl=/blog.css）输出文章页时，样式同样能加载。
function blogStylesheetDev(): Plugin {
  return {
    name: 'jogeoai-blog-stylesheet-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/blog\.css(?:\?|$)/.test(req.url)) {
          req.url = req.url.replace('/blog.css', '/src/blog/blog.css')
          req.headers.accept = 'text/css,*/*;q=0.1'
        }
        next()
      })
    },
  }
}

// 开发时也响应 /rankings.css：后端按默认配置（PublicRanking:StylesheetUrl=/rankings.css）输出榜单页时，样式同样能加载。
function rankingsStylesheetDev(): Plugin {
  return {
    name: 'jogeoai-rankings-stylesheet-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/rankings\.css(?:\?|$)/.test(req.url)) {
          req.url = req.url.replace('/rankings.css', '/src/rankings/rankings.css')
          req.headers.accept = 'text/css,*/*;q=0.1'
        }
        next()
      })
    },
  }
}

/** 固定文件名打包的样式表（后端输出的页面按固定地址引用）。 */
const FIXED_STYLESHEETS = ['blog.css', 'rankings.css']

export default defineConfig(({ mode, isSsrBuild }) => {
  // 读取 .env / .env.local（含 API_PROXY_TARGET），process.env 同名变量同样生效
  const env = loadEnv(mode, process.cwd(), '')
  const apiProxyTarget =
    env.API_PROXY_TARGET || process.env.API_PROXY_TARGET || 'http://localhost:5260'
  const apiProxy = {
    target: apiProxyTarget,
    xfwd: true,
    // 远端 HTTPS 后端使用目标 Host 校验证书，本机 HTTP 后端保留原 Host。
    changeOrigin: apiProxyTarget.startsWith('https://'),
  }
  return {
    plugins: [vue(), tailwindcss(), blogStylesheetDev(), rankingsStylesheetDev()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // 官网文章页（后端输出 HTML）的样式表单独打包为固定文件名 dist/blog.css，后端配置 Blog:StylesheetUrl 引用。
    // 不放在 /blog/ 下：nginx 把 /blog 与 /blog/* 转给后端。首页预渲染的 SSR 构建不需要它。
    // 公开品牌榜页面同理打包为 dist/rankings.css（PublicRanking:StylesheetUrl），不放在 /rankings/ 下。
    build: isSsrBuild
      ? undefined
      : {
          rollupOptions: {
            input: {
              index: fileURLToPath(new URL('./index.html', import.meta.url)),
              blog: fileURLToPath(new URL('./src/blog/blog.css', import.meta.url)),
              rankings: fileURLToPath(new URL('./src/rankings/rankings.css', import.meta.url)),
            },
            output: {
              assetFileNames: (asset: { names?: string[] }) =>
                FIXED_STYLESHEETS.find((name) => asset.names?.includes(name)) ??
                'assets/[name]-[hash][extname]',
            },
          },
        },
    server: {
      host: '127.0.0.1',
      port: 3000,
      strictPort: true,
      proxy: {
        '/api': apiProxy,
        // 采集端接口（含不需要令牌的激活）。带上 X-Forwarded-*，后端配置了受信代理时才能按真实来源限流和记录；
        // 只应在本机使用：用 --host 对外监听会把这些接口一并暴露给局域网。
        '^/internal/collector/app(?:/|\\?|$)': apiProxy,
        // 官网文章页、文章图片、sitemap 与 robots 由后端输出（与生产 nginx 规则一致）；/blog.css 不转发。
        '^/blog(?:/|\\?|$)': apiProxy,
        // 公开品牌榜 /rankings 与其子路径由后端输出；/rankings.css 不转发（下一个字符是「.」），后台 /admin/rankings 是前端路由。
        '^/rankings(?:/|\\?|$)': apiProxy,
        '^/(?:sitemap\\.xml|robots\\.txt)(?:\\?|$)': apiProxy,
      },
    },
  }
})
