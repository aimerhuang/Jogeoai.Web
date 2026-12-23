<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft } from 'lucide-vue-next'
import BrandLogo from '@/components/common/BrandLogo.vue'
import AuthForm from '@/components/auth/AuthForm.vue'
import { loginErrorFromQuery, withoutQueryKey } from '@/utils/googleLogin'

const route = useRoute()
const router = useRouter()
const mode = computed<'login' | 'register'>(() =>
  route.name === 'Register' ? 'register' : 'login',
)

// 谷歌登录失败时后端 302 到 /login?authError=代码：显示中文提示，然后把 authError 从地址栏去掉（其他参数保留），刷新页面不再重复提示。
const authNotice = ref('')
watch(
  () => route.query.authError,
  (value) => {
    if (!value) return
    authNotice.value = loginErrorFromQuery(route.query)
    void router.replace({ query: withoutQueryKey(route.query, 'authError'), hash: route.hash })
  },
  { immediate: true },
)

function switchMode(next: 'login' | 'register') {
  void router.push({ name: next === 'register' ? 'Register' : 'Login', query: route.query })
}
</script>

<template>
  <main class="flex min-h-screen bg-background">
    <!-- 左栏：品牌文案，与引导页同一视觉语言 -->
    <aside
      class="relative hidden w-[420px] shrink-0 flex-col justify-between overflow-hidden border-r bg-muted px-10 py-10 lg:flex"
    >
      <RouterLink to="/" aria-label="返回 Jogeo AI 首页" class="relative w-fit">
        <BrandLogo />
      </RouterLink>
      <div class="relative">
        <h1 class="text-figure font-bold leading-tight tracking-tight">
          看见品牌<br />在 AI 回答中的位置
        </h1>
        <p class="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
          持续追踪各大模型对你的品牌、竞品与关键提问的回答，量化提及率、排名与曝光效果。
        </p>
      </div>
      <p class="relative text-xs text-muted-foreground">
        © {{ new Date().getFullYear() }} Jogeo AI
      </p>
    </aside>

    <!-- 右栏：表单 -->
    <section class="flex flex-1 flex-col justify-center px-6 py-10 sm:py-12">
      <div class="mx-auto w-full max-w-sm">
        <div class="mb-6 flex items-center justify-between gap-4">
          <RouterLink to="/" aria-label="返回 Jogeo AI 首页" class="lg:hidden">
            <BrandLogo size="sm" />
          </RouterLink>
          <RouterLink
            to="/"
            class="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft aria-hidden="true" class="size-4" />
            返回首页
          </RouterLink>
        </div>

        <AuthForm
          :mode="mode"
          :redirect="route.query.redirect"
          :invite-code="route.query.invite"
          :notice="authNotice"
          @switch-mode="switchMode"
        />
      </div>
    </section>
  </main>
</template>
