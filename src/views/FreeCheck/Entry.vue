<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import BrandLogo from '@/components/common/BrandLogo.vue'
import { useUserStore } from '@/stores/user'
import CheckForm from '@/views/Home/CheckForm.vue'

const user = useUserStore()
</script>

<template>
  <div class="min-h-screen bg-background">
    <header class="border-b border-border bg-card">
      <div class="mx-auto flex min-h-16 max-w-4xl items-center justify-between gap-4 px-5 sm:px-8">
        <RouterLink :to="user.userInfo ? '/overview' : '/'" aria-label="Jogeo AI">
          <BrandLogo size="sm" />
        </RouterLink>
        <div class="flex items-center gap-4 text-sm">
          <RouterLink
            :to="user.userInfo ? '/overview' : '/'"
            class="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft aria-hidden="true" class="size-4" />
            {{ user.userInfo ? '返回工作台' : '返回首页' }}
          </RouterLink>
          <RouterLink
            v-if="!user.userInfo"
            to="/login"
            class="font-medium text-primary underline-offset-4 hover:underline"
          >
            登录
          </RouterLink>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-xl px-5 py-10 sm:px-8 sm:py-14">
      <div class="mb-6 text-center">
        <h1 class="text-figure font-semibold tracking-tight text-foreground">
          AI 搜索品牌可见度免费体检
        </h1>
        <p class="mt-2 text-sm leading-relaxed text-muted-foreground">
          输入品牌与一个同行竞品，实测多家主流 AI 在回答客户品类提问时会提到谁。
        </p>
      </div>
      <CheckForm />
    </main>
  </div>
</template>
