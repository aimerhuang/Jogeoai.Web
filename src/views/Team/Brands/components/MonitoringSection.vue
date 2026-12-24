<script setup lang="ts">
import { computed } from 'vue'
import { Radar } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import ModelMark from '@/components/common/ModelMark.vue'
import type { EnabledPlatform } from '../logic'

/**
 * 大模型监控配置：已启用平台图标（每个平台一个）+ 套餐监控频次；「配置监控」跳转团队监控页并选中该品牌
 * （/team/monitoring?siteId=…，viewer 为「查看监控配置」）。
 * 右上角标记按 followsTeamDefault 显示「跟随团队默认」/「单独配置」。
 * 已启用但暂不可用的平台图标置灰，恢复后自动采集。
 */
const props = defineProps<{
  siteId: string
  brandName: string
  /** 品牌是否跟随团队默认监控配置；目标未加载时为 null（不显示标记）。 */
  followsTeamDefault: boolean | null
  platforms: EnabledPlatform[]
  /** 套餐 dailyMonitoringLimit；订阅未加载时为 null。 */
  dailyLimit: number | null
  loading: boolean
  error: string
  canEdit: boolean
}>()
const emit = defineEmits<{ retry: [] }>()
const dailyFrequency = computed(() => `${props.dailyLimit ?? '—'} 次/天`)
const unavailableCount = computed(
  () => props.platforms.filter((platform) => !platform.available).length,
)
const platformTitle = (platform: EnabledPlatform) =>
  platform.available ? platform.label : `${platform.label}（暂不可用）`
const configLink = computed(() => ({ path: '/team/monitoring', query: { siteId: props.siteId } }))
</script>

<template>
  <section
    id="monitoring"
    class="scroll-mt-20 rounded-xl border bg-card"
    aria-labelledby="monitoring-title"
  >
    <header class="flex items-center justify-between gap-3 border-b px-5 py-3">
      <h3 id="monitoring-title" class="flex items-center gap-2 text-sm font-semibold">
        <Radar class="size-4 text-primary" aria-hidden="true" />
        大模型监控配置
      </h3>
      <span
        v-if="followsTeamDefault !== null"
        class="max-w-[50%] truncate rounded-md px-2 py-0.5 text-xs"
        :class="
          followsTeamDefault ? 'bg-primary-soft text-primary' : 'bg-muted text-muted-foreground'
        "
        :title="`${brandName}：${followsTeamDefault ? '跟随团队默认配置' : '单独配置'}`"
      >
        {{ followsTeamDefault ? '跟随团队默认' : '单独配置' }}
      </span>
    </header>
    <div class="space-y-3 px-5 py-4">
      <div v-if="loading" class="flex items-center gap-2">
        <Skeleton v-for="n in 3" :key="n" class="size-7 rounded-full" />
      </div>
      <div
        v-else-if="error"
        class="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        role="alert"
      >
        <span>{{ error }}</span>
        <Button variant="outline" size="xs" @click="emit('retry')">重试</Button>
      </div>
      <template v-else>
        <ul
          v-if="platforms.length"
          class="flex flex-wrap items-center gap-2"
          aria-label="已启用的监控引擎"
        >
          <li
            v-for="platform in platforms"
            :key="platform.platformKey"
            class="inline-flex"
            :class="platform.available ? '' : 'opacity-50 grayscale'"
            :title="platformTitle(platform)"
          >
            <ModelMark :engine="platform.platformKey" size="lg" />
            <span class="sr-only">{{ platformTitle(platform) }}</span>
          </li>
        </ul>
        <p v-else class="text-sm text-muted-foreground">尚未启用任何监控引擎。</p>
        <p v-if="unavailableCount" class="text-xs text-amber-700 tabular-nums">
          {{ unavailableCount }} 个平台暂不可用，恢复后自动采集。
        </p>
        <p class="text-xs text-muted-foreground tabular-nums">
          套餐每日监控上限 {{ dailyFrequency }}，按所选频率采集
        </p>
        <Button as-child :variant="canEdit ? 'default' : 'outline'" class="w-full">
          <RouterLink :to="configLink">{{ canEdit ? '配置监控' : '查看监控配置' }}</RouterLink>
        </Button>
        <p v-if="followsTeamDefault" class="text-xs text-muted-foreground">
          当前跟随团队默认配置{{ canEdit ? '，修改并保存后将改为单独配置' : '' }}。
        </p>
      </template>
    </div>
  </section>
</template>
