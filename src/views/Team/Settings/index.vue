<script setup lang="ts">
import { Building2, CircleDollarSign, History, Sparkles, Tag, Users } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import OverviewCard from './components/OverviewCard.vue'
import { useTeamSettings } from './useTeamSettings'

const page = useTeamSettings()
const { teamName, initial, planName, startedText, loading, error, summaryLoaded, cards } = page

/** 无后端支撑的开关（D08）：禁用占位，不绑定任何状态。 */
const pendingSwitches = [
  {
    key: 'brand-visibility',
    label: '调整品牌可见性',
    description: '关闭后，成员无法查看无对应权限的品牌入口',
  },
  {
    key: 'hide-platform-logo',
    label: '隐藏平台 Logo',
    description: '收起侧栏顶部平台标识，仅保留团队切换区域',
  },
]
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-6">
    <header class="flex flex-wrap items-start gap-4">
      <div class="flex min-w-0 items-center gap-4">
        <span
          class="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-base font-semibold text-primary"
          aria-hidden="true"
        >
          {{ initial }}
        </span>
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="truncate text-xl font-semibold tracking-tight">
              {{ teamName || '未命名团队' }}
            </h2>
            <Badge v-if="planName" variant="outline" class="border-primary/40 text-primary">
              {{ planName }}
            </Badge>
            <Skeleton v-else-if="loading" class="h-5 w-14 rounded-4xl" />
          </div>
          <p v-if="startedText" class="mt-1 text-sm text-muted-foreground">{{ startedText }}</p>
          <Skeleton v-else-if="loading" class="mt-1.5 h-4 w-40" />
        </div>
      </div>
      <span class="ml-auto inline-flex" title="即将上线">
        <Button disabled>邀请成员</Button>
      </span>
    </header>

    <div
      v-if="error"
      class="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
      role="alert"
    >
      <span>{{ error }}</span>
      <Button variant="outline" size="sm" @click="page.reload">重试</Button>
    </div>

    <section class="space-y-4">
      <h3 class="text-base font-semibold">配置概览</h3>
      <div v-if="loading" class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Skeleton v-for="n in 6" :key="n" class="h-52 rounded-xl" />
      </div>
      <div v-else class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <OverviewCard
          :icon="Building2"
          title="品牌管理"
          :value="cards.brands.value"
          :ratio="cards.brands.ratio"
          :tone="cards.brands.tone"
          :foot="cards.brands.foot"
          to="/team/brands"
        />
        <OverviewCard
          :icon="Sparkles"
          title="大模型监控配置"
          :value="cards.monitoring.value"
          :foot="cards.monitoring.foot"
          to="/team/monitoring"
        >
          <div v-if="cards.monitoring.engines.length" class="flex flex-wrap gap-2">
            <ModelMark
              v-for="engine in cards.monitoring.engines"
              :key="engine.platformKey"
              :engine="engine.platformKey"
              size="lg"
            />
          </div>
          <p v-else-if="summaryLoaded" class="text-xs text-muted-foreground">尚未启用任何平台</p>
        </OverviewCard>
        <OverviewCard
          :icon="Tag"
          title="提问分组"
          :value="cards.promptGroups.value"
          :foot="cards.promptGroups.foot"
          to="/prompts"
        />
        <OverviewCard
          :icon="Users"
          title="成员&邀请"
          :value="cards.members.value"
          :ratio="cards.members.ratio"
          :tone="cards.members.tone"
          :foot="cards.members.foot"
          to="/team/members"
        />
        <OverviewCard
          :icon="CircleDollarSign"
          title="计量中心"
          :value="cards.metering.value"
          :ratio="cards.metering.ratio"
          :tone="cards.metering.tone"
          :foot="cards.metering.foot"
          to="/team/metering"
        />
        <OverviewCard :icon="History" title="团队日志" value="团队日志即将上线" disabled />
      </div>
    </section>

    <section class="flex flex-wrap gap-x-12 gap-y-4 border-t pt-5">
      <div
        v-for="item in pendingSwitches"
        :key="item.key"
        class="flex items-start gap-3 text-muted-foreground"
        title="即将上线"
      >
        <Switch disabled :aria-label="item.label" class="mt-0.5" />
        <div>
          <p class="text-sm">{{ item.label }}</p>
          <p class="text-xs">{{ item.description }}</p>
        </div>
      </div>
    </section>
  </div>
</template>
