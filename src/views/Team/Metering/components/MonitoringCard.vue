<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight } from 'lucide-vue-next'
import type { TeamPlatform } from '@/api/team'
import ModelMark from '@/components/common/ModelMark.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { resolveModelName } from '@/utils/modelName'

/** 大模型监控卡：团队已启用平台图标，每个平台一个（最多 6 个 + 「+N」）；「升级解锁 N 个引擎」只在存在下一档时显示，CTA 指向 /subscription（PRD D04）。 */
const props = defineProps<{
  engines: TeamPlatform[]
  unlock: number
  loading: boolean
  error: string
}>()
const emit = defineEmits<{ retry: [] }>()
const MAX_ICONS = 6
const shown = computed(() => props.engines.slice(0, MAX_ICONS))
const extra = computed(() => Math.max(0, props.engines.length - MAX_ICONS))
</script>

<template>
  <section class="flex flex-col rounded-xl border bg-card px-5 py-4" aria-label="大模型监控">
    <div class="flex items-center justify-between gap-2">
      <h3 class="flex items-center gap-2 text-base font-semibold">
        大模型监控
        <span
          v-if="!loading && !error"
          class="rounded-sm bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary tabular-nums"
        >
          {{ engines.length }} 个引擎
        </span>
      </h3>
      <RouterLink
        to="/team/monitoring"
        class="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        aria-label="前往大模型监控配置"
      >
        <ArrowRight class="size-4" />
      </RouterLink>
    </div>

    <div class="mt-3 flex-1">
      <div v-if="loading" class="flex flex-wrap gap-2">
        <Skeleton v-for="n in 4" :key="n" class="size-7 rounded-full" />
      </div>
      <div v-else-if="error" class="text-sm text-rose-700">
        <p>{{ error }}</p>
        <Button variant="outline" size="xs" class="mt-2" @click="emit('retry')">重试</Button>
      </div>
      <p v-else-if="!engines.length" class="text-sm text-muted-foreground">
        团队内尚未启用任何监控引擎。
      </p>
      <ul v-else class="flex flex-wrap items-center gap-2" aria-label="已启用引擎">
        <li
          v-for="engine in shown"
          :key="engine.platformKey"
          class="inline-flex"
          :title="resolveModelName(engine.platformKey, engine.displayName)"
        >
          <ModelMark :engine="engine.platformKey" size="lg" />
        </li>
        <li
          v-if="extra"
          class="inline-flex size-7 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums text-muted-foreground"
          :title="`另有 ${extra} 个引擎`"
        >
          +{{ extra }}
        </li>
      </ul>
    </div>

    <RouterLink
      v-if="unlock > 0"
      to="/subscription"
      class="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
    >
      升级解锁 {{ unlock }} 个引擎
      <ArrowRight class="size-3.5" />
    </RouterLink>
  </section>
</template>
