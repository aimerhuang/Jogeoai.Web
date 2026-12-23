<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'
import BrandLogo from '@/components/common/BrandLogo.vue'
import { Button } from '@/components/ui/button'

const emit = defineEmits<{
  (e: 'open-check'): void
  (e: 'open-auth', mode: 'login' | 'register'): void
}>()
// 公开品牌榜入口：部署时有已发布的期才打开（构建变量，默认关闭），不为此请求接口。
const showRankings = import.meta.env.VITE_PUBLIC_RANKINGS_ENABLED === 'true'
</script>

<template>
  <header class="sticky top-0 z-30 border-b border-border/80 bg-card/90 backdrop-blur-md">
    <nav aria-label="首页导航" class="home-wrap flex min-h-16 items-center justify-between gap-4">
      <a href="#top" aria-label="Jogeo AI 首页" class="shrink-0">
        <BrandLogo size="sm" />
      </a>

      <div class="flex items-center gap-2 sm:gap-6">
        <!-- 品牌榜与文章页由后端输出，整页跳转（不是前端路由）。 -->
        <a
          v-if="showRankings"
          href="/rankings"
          class="text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground"
        >
          AI 品牌榜
        </a>
        <a
          href="/blog"
          class="text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          文章
        </a>
        <a
          href="#faq"
          class="hidden text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline"
        >
          常见问题
        </a>
        <Button
          type="button"
          variant="ghost"
          class="h-9 rounded-full px-3 text-sm sm:px-4"
          @click="emit('open-auth', 'login')"
        >
          登录
        </Button>
        <Button type="button" class="h-9 rounded-full px-4 text-sm" @click="emit('open-check')">
          免费体检
          <ArrowRight aria-hidden="true" class="hidden size-4 sm:block" />
        </Button>
      </div>
    </nav>
  </header>
</template>
