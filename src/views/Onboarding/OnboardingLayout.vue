<script setup lang="ts">
import { computed } from 'vue'
import { Languages, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import BrandLogo from '@/components/common/BrandLogo.vue'
import { avatarInitial, roleLabel } from '@/utils/role'
import StepNav from './StepNav.vue'
import { STEPS } from './logic'
import { useOnboardingFlow } from './useOnboardingFlow'

const flow = useOnboardingFlow()
const meta = computed(() => STEPS[flow.step.value - 1]!)
const displayName = computed(
  () => flow.user.userInfo?.displayName || flow.user.userInfo?.email || '账户',
)
</script>

<template>
  <TooltipProvider :delay-duration="200">
    <div class="flex min-h-screen bg-background">
      <!-- 左栏 -->
      <aside
        class="relative hidden w-[400px] shrink-0 flex-col overflow-hidden border-r bg-muted px-10 pt-9 pb-7 lg:flex"
      >
        <div class="relative flex items-center">
          <BrandLogo />
        </div>
        <div class="relative mt-16">
          <h1 class="text-figure leading-[1.25] font-bold tracking-tight">
            用一个品牌<br />开始监控
          </h1>
          <p class="mt-5 text-sm text-muted-foreground">团队是协作空间，品牌是你要追踪的对象。</p>
        </div>
        <div class="relative mt-auto mb-16 pl-6">
          <StepNav :current="flow.step.value" :busy="flow.busy.value" @go="flow.goTo" />
        </div>
        <div class="relative flex items-center gap-3">
          <span
            class="inline-flex size-9 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary"
          >
            {{ avatarInitial(flow.user.userInfo?.displayName, flow.user.userInfo?.email) }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-semibold">{{ displayName }}</span>
            <span class="block text-xs text-muted-foreground">{{
              roleLabel(flow.user.currentTenant?.role)
            }}</span>
          </span>
          <Tooltip>
            <TooltipTrigger as-child>
              <button
                type="button"
                class="inline-flex size-8 cursor-not-allowed items-center justify-center rounded-full border bg-white text-xs font-medium text-muted-foreground"
                aria-disabled="true"
                aria-label="当前语言：中文，多语言即将上线"
              >
                中
              </button>
            </TooltipTrigger>
            <TooltipContent><Languages class="mr-1 inline size-3" />多语言即将上线</TooltipContent>
          </Tooltip>
        </div>
      </aside>

      <!-- 右栏 -->
      <section class="flex min-h-screen min-w-0 flex-1 flex-col">
        <!-- 窄屏步骤条 -->
        <div class="flex items-center gap-3 border-b bg-card px-4 py-3 lg:hidden">
          <BrandLogo size="sm" :show-name="false" />
          <span class="text-xs text-muted-foreground tabular-nums"
            >{{ flow.step.value }} / {{ STEPS.length }}</span
          >
          <span class="text-sm font-semibold">{{ meta.label }}</span>
          <div class="ml-auto flex gap-1" aria-hidden="true">
            <span
              v-for="i in 5"
              :key="i"
              class="h-1 w-5 rounded-full"
              :class="i <= flow.step.value ? 'bg-primary' : 'bg-muted'"
            />
          </div>
        </div>

        <!-- 第 3 步含技巧面板与三张方式卡片，放宽内容宽度。 -->
        <div
          class="mx-auto flex w-full flex-1 flex-col px-6 pt-10 pb-6 lg:px-12 lg:pt-24"
          :class="flow.step.value === 3 ? 'max-w-4xl' : 'max-w-2xl'"
        >
          <h2 class="text-figure font-bold tracking-tight">{{ meta.title }}</h2>
          <p class="mt-1.5 text-sm text-muted-foreground">{{ meta.description }}</p>

          <div
            v-if="flow.error.value"
            role="alert"
            class="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          >
            {{ flow.error.value }}
          </div>

          <div
            v-if="!flow.ready.value && !flow.error.value"
            class="mt-10 flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Loader2 class="size-4 animate-spin" />正在载入引导进度…
          </div>
          <div v-else-if="!flow.ready.value" class="mt-6">
            <Button variant="outline" :disabled="flow.busy.value" @click="flow.initialize">
              重新加载
            </Button>
          </div>
          <div v-else class="mt-6 flex min-h-0 flex-1 flex-col">
            <slot />
          </div>

          <div class="mt-6 flex items-center justify-end gap-3 border-t pt-4">
            <span
              v-if="flow.draftSaving.value"
              role="status"
              class="mr-auto text-xs text-muted-foreground"
              >草稿保存中…</span
            >
            <Button
              v-if="flow.step.value > 1 && flow.step.value < 5"
              variant="outline"
              size="lg"
              class="h-11 min-w-28 rounded-xl"
              :disabled="flow.busy.value"
              @click="flow.previous"
            >
              ← 上一步
            </Button>
            <Button
              size="lg"
              class="h-11 min-w-28 rounded-xl"
              :disabled="flow.busy.value || !flow.canContinue.value"
              @click="flow.next"
            >
              <Loader2 v-if="flow.busy.value" class="animate-spin" />
              {{
                flow.step.value === 5 ? '进入控制台' : flow.step.value === 4 ? '完成创建' : '下一步'
              }}
            </Button>
          </div>
        </div>
      </section>
    </div>
  </TooltipProvider>
</template>
