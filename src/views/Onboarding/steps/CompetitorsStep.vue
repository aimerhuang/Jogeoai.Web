<script setup lang="ts">
import { Loader2, Plus, RefreshCw } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import PromptCandidateCard from '../parts/PromptCandidateCard.vue'
import { useOnboardingFlow } from '../useOnboardingFlow'
const flow = useOnboardingFlow()
const { state, notice, items, start } = flow.competitorSuggestions
const reasonOf = (name: string) => items.value.find((item) => item.name === name)?.reason
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex items-center gap-3">
      <span
        class="rounded-md bg-primary-soft px-2 py-1 text-xs font-medium text-primary tabular-nums"
      >
        已选 {{ flow.selectedCompetitors.value.length }}/{{ flow.competitorMax.value }} 个
      </span>
      <span class="text-xs text-muted-foreground">可跳过，创建完成后可在控制台继续添加</span>
      <Button
        v-if="state !== 'idle' || items.length"
        variant="outline"
        size="sm"
        class="ml-auto h-8 rounded-lg border-primary/40 text-primary hover:bg-primary-soft/60"
        :disabled="flow.busy.value || state === 'working' || !flow.brand.value"
        @click="start()"
      >
        <RefreshCw aria-hidden="true" />换一批
      </Button>
    </div>
    <p
      v-if="state === 'working'"
      class="mt-3 flex items-center gap-2 text-sm text-muted-foreground"
      aria-live="polite"
    >
      <Loader2 class="size-4 animate-spin text-primary" />AI 正在推荐竞品，通常 10–20 秒…
    </p>
    <div
      v-else-if="state === 'failed'"
      class="mt-3 flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm"
      role="alert"
    >
      <span>{{ notice }} 可以手动添加或直接完成创建。</span>
      <Button variant="outline" size="sm" @click="start()">重试</Button>
    </div>
    <p v-else-if="state === 'done' && notice" class="mt-3 text-sm text-muted-foreground">
      {{ notice }}
    </p>
    <div class="mt-3 max-h-[52vh] min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
      <PromptCandidateCard
        v-for="item in flow.competitorOptions.value"
        :key="item.name"
        :text="item.name"
        :selected="flow.competitorSelected(item)"
        :disabled="
          flow.busy.value ||
          (flow.selectedCompetitors.value.length >= flow.competitorMax.value &&
            !flow.competitorSelected(item))
        "
        @toggle="flow.toggleCompetitor(item)"
      >
        <template #extra>
          <span class="flex shrink-0 flex-col items-end text-xs text-muted-foreground">
            <span v-if="item.domains?.length">{{ item.domains[0] }}</span>
            <span v-if="reasonOf(item.name)">{{ reasonOf(item.name) }}</span>
          </span>
        </template>
      </PromptCandidateCard>
      <p
        v-if="state !== 'working' && !flow.competitorOptions.value.length"
        class="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground"
      >
        暂无推荐竞品，可以在下方手动添加。
      </p>
    </div>
    <form class="mt-3 flex flex-col gap-2 sm:flex-row" @submit.prevent="flow.addCustomCompetitor">
      <Input
        v-model="flow.customCompetitorName.value"
        class="h-11 flex-1 rounded-xl"
        placeholder="竞品名称"
        aria-label="竞品名称"
        maxlength="200"
        :disabled="flow.busy.value"
      />
      <Input
        v-model="flow.customCompetitorWebsite.value"
        class="h-11 flex-1 rounded-xl"
        placeholder="官网（可选）"
        aria-label="竞品官网"
        inputmode="url"
        maxlength="2048"
        :disabled="flow.busy.value"
      />
      <Button
        type="submit"
        variant="outline"
        size="icon-lg"
        class="size-11 shrink-0 rounded-xl"
        aria-label="添加竞品"
        :disabled="
          flow.busy.value ||
          !flow.customCompetitorName.value.trim() ||
          flow.selectedCompetitors.value.length >= flow.competitorMax.value
        "
      >
        <Plus />
      </Button>
    </form>
  </div>
</template>
