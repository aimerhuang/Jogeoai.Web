<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2, RefreshCw, WandSparkles } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { Brand } from '@/types'
import CandidateList from './CandidateList.vue'
import { recommendationDirection } from './logic'
import type { CandidatePick } from './types'
import { useRecommendation } from './useRecommendation'

/** AI 推荐：基于品牌信息生成候选，按「监测方向 = 分组」展示，勾选后加入已选清单。 */
const props = defineProps<{
  brand: Brand | null
  excluded: () => string[]
  isAdded: (content: string) => boolean
  locale: string
}>()
const emit = defineEmits<{ add: [items: CandidatePick[]] }>()

const recommendation = useRecommendation({
  brand: () => props.brand,
  excluded: props.excluded,
  locale: () => props.locale,
})
const { state, notice, prompts } = recommendation
const checked = ref<string[]>([])
const business = ref('')

const candidates = computed(() =>
  prompts.value.map((item, index) => ({
    key: `ai-${index}-${item.prompt}`,
    content: item.prompt,
    groupName: recommendationDirection(item),
    branded: item.branded,
    note: item.intent ?? item.reason ?? null,
    added: props.isAdded(item.prompt),
  })),
)
watch(
  () => candidates.value.length,
  (length, previous) => {
    // 新到的候选默认勾选（已加入的除外）。
    const fresh = candidates.value.slice(previous ?? 0, length).filter((item) => !item.added)
    checked.value = [...new Set([...checked.value, ...fresh.map((item) => item.key)])]
  },
)
watch(
  () => props.brand?.siteId,
  () => {
    recommendation.reset()
    checked.value = []
  },
)

function addChecked() {
  const picked = candidates.value.filter((item) => checked.value.includes(item.key) && !item.added)
  if (!picked.length) return
  emit(
    'add',
    picked.map((item) => ({ content: item.content, groupName: item.groupName, branded: item.branded })),
  )
  checked.value = []
}
function submitBusiness() {
  if (business.value.trim()) void recommendation.start({ businessDescription: business.value })
}
defineExpose({ cancel: recommendation.cancel, hasCandidates: computed(() => prompts.value.length > 0) })
</script>

<template>
  <div class="space-y-3">
    <div
      v-if="state === 'idle' && !candidates.length"
      class="flex items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-3"
    >
      <p class="text-sm text-muted-foreground">根据品牌信息推荐问题，不消耗积分</p>
      <Button size="sm" :disabled="!brand" @click="recommendation.start()">
        <WandSparkles aria-hidden="true" /> 开始推荐
      </Button>
    </div>

    <div v-if="state === 'working'" class="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2.5 text-sm" aria-live="polite">
      <span class="flex items-center gap-2"><Loader2 class="size-4 animate-spin" aria-hidden="true" />{{ notice }}</span>
      <Button variant="ghost" size="sm" @click="recommendation.cancel()">取消</Button>
    </div>
    <div v-else-if="state === 'failed'" class="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm" role="alert">
      <span>{{ notice }}</span>
      <Button variant="outline" size="sm" @click="recommendation.start()">重试</Button>
    </div>
    <div v-else-if="state === 'needs_input'" class="space-y-2 rounded-lg border border-amber-300 bg-amber-50/60 p-3 text-sm">
      <p>{{ notice }}</p>
      <p class="text-muted-foreground">
        可以先到「品牌信息」补充资料，或在下面用一两句话描述主营业务后重试。
      </p>
      <Textarea v-model="business" rows="2" maxlength="4000" placeholder="例如：为中小企业提供 AI 写作与营销内容生成工具" aria-label="主营业务" />
      <div class="flex justify-end">
        <Button size="sm" :disabled="!business.trim()" @click="submitBusiness">补充后重试</Button>
      </div>
    </div>
    <p v-else-if="state === 'done' && notice" class="text-sm text-muted-foreground">{{ notice }}</p>

    <template v-if="candidates.length">
      <CandidateList v-model="checked" :candidates="candidates" />
      <div class="flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" :disabled="state === 'working'" @click="recommendation.start()">
          <RefreshCw aria-hidden="true" /> 换一批
        </Button>
        <Button size="sm" :disabled="!checked.length" @click="addChecked">加入已选清单（{{ checked.length }}）</Button>
      </div>
    </template>
  </div>
</template>
