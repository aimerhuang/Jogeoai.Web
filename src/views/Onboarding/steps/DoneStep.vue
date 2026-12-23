<script setup lang="ts">
import { CircleCheck } from 'lucide-vue-next'
import { useOnboardingFlow } from '../useOnboardingFlow'
const flow = useOnboardingFlow()
</script>

<template>
  <div class="space-y-5">
    <div
      class="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
    >
      <CircleCheck class="mt-0.5 size-5 shrink-0" />
      <p>
        <strong v-if="flow.brand.value?.name">{{ flow.brand.value.name }}，准备就绪。</strong>
        团队、品牌和监控配置已保存，现在可以进入控制台查看品牌在 AI 回答中的表现。
      </p>
    </div>
    <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div class="rounded-xl border bg-card px-4 py-3">
        <dt class="text-xs text-muted-foreground">团队</dt>
        <dd class="mt-1 truncate text-sm font-semibold">{{ flow.teamName.value || '—' }}</dd>
      </div>
      <div class="rounded-xl border bg-card px-4 py-3">
        <dt class="text-xs text-muted-foreground">品牌</dt>
        <dd class="mt-1 truncate text-sm font-semibold">{{ flow.brand.value?.name || '—' }}</dd>
        <dd v-if="flow.brand.value?.primaryDomain" class="truncate text-xs text-muted-foreground">
          {{ flow.brand.value.primaryDomain }}
        </dd>
      </div>
      <div class="rounded-xl border bg-card px-4 py-3">
        <dt class="text-xs text-muted-foreground">监控提问</dt>
        <dd class="mt-1 text-sm font-semibold tabular-nums">
          {{ flow.selectedQuestions.value.length }} 条
        </dd>
      </div>
      <div class="rounded-xl border bg-card px-4 py-3">
        <dt class="text-xs text-muted-foreground">关注竞品</dt>
        <dd class="mt-1 text-sm font-semibold tabular-nums">
          {{ flow.selectedCompetitors.value.length }} 个
        </dd>
      </div>
    </dl>
    <ul v-if="flow.selectedQuestions.value.length" class="space-y-2">
      <li
        v-for="q in flow.selectedQuestions.value"
        :key="q"
        class="rounded-xl border bg-card px-4 py-3 text-sm"
      >
        {{ q }}
      </li>
    </ul>
  </div>
</template>
