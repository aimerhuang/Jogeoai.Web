<script setup lang="ts">
import { Loader2, RefreshCw, WandSparkles } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { PROMPT_LIMIT } from '../logic'
import { useOnboardingFlow } from '../useOnboardingFlow'
import PromptCandidateCard from './PromptCandidateCard.vue'

/** 第 3 步「AI 推荐」：快速接口返回的候选，点击即加入或移出已选（最多 5 条）。 */
const flow = useOnboardingFlow()
const { state, notice, items, start } = flow.quickPrompts
</script>

<template>
  <div class="space-y-3">
    <div
      v-if="state === 'working'"
      class="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2.5 text-sm"
      aria-live="polite"
    >
      <Loader2 class="size-4 animate-spin text-primary" aria-hidden="true" />
      AI 正在根据品牌信息推荐监测问题，通常 10–20 秒…
    </div>
    <div
      v-else-if="state === 'failed'"
      class="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm"
      role="alert"
    >
      <span>{{ notice }} 也可以用核心词拓展或手动添加。</span>
      <Button variant="outline" size="sm" @click="start()">重试</Button>
    </div>
    <p v-else-if="state === 'done' && notice" class="text-sm text-muted-foreground">{{ notice }}</p>

    <div
      v-if="state === 'idle' && !items.length"
      class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-primary/30 bg-primary-soft/60 px-6 py-8 text-center"
    >
      <WandSparkles class="size-6 text-primary" aria-hidden="true" />
      <p class="text-sm text-muted-foreground">
        AI 会根据品牌信息推荐行业词和品牌词问题，不消耗积分。
      </p>
      <Button :disabled="!flow.brand.value" @click="start()">
        <WandSparkles aria-hidden="true" /> 开始推荐
      </Button>
    </div>

    <template v-if="items.length">
      <div class="space-y-2.5" :aria-busy="state === 'working'">
        <PromptCandidateCard
          v-for="item in items"
          :key="item.prompt"
          :text="item.prompt"
          :selected="flow.questionSelected(item.prompt)"
          :disabled="
            flow.busy.value ||
            (flow.selectedQuestions.value.length >= PROMPT_LIMIT &&
              !flow.questionSelected(item.prompt))
          "
          @toggle="flow.toggleQuestion(item.prompt)"
        >
          <template #extra>
            <span
              class="shrink-0 rounded px-1.5 py-0.5 text-xs"
              :class="item.branded ? 'bg-primary-soft text-primary' : 'bg-muted text-foreground/80'"
            >
              {{ item.branded ? '品牌词' : '行业词' }}
            </span>
          </template>
        </PromptCandidateCard>
      </div>
      <div class="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          :disabled="state === 'working' || !flow.brand.value"
          @click="start()"
        >
          <RefreshCw aria-hidden="true" /> 换一批
        </Button>
      </div>
    </template>
  </div>
</template>
