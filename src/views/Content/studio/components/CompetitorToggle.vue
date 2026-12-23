<script setup lang="ts">
import { computed } from 'vue'
import { Info } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import { tagClass } from '@/components/common/tag'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { articleTypeLabel } from '../logic'
import type { ArticleStudio } from '../useArticleStudio'

/** 加入竞品：可用时默认开启并列出将纳入的竞品；类型要求竞品时固定开启；不可用时置灰并按 reason 提示。 */
const props = defineProps<{ studio: ArticleStudio; siteId: string }>()

const ready = computed(() => props.studio.selectedReady.value)
const state = computed(() => props.studio.competitors.value)
const available = computed(() => ready.value && state.value.available)
const on = computed(() => available.value && props.studio.includeCompetitors.value)
const lockedBy = computed(() => {
  const type = props.studio.articleType.value
  return available.value && props.studio.competitorsLocked.value && type
    ? articleTypeLabel(type)
    : ''
})
</script>

<template>
  <div>
    <label
      :class="cn('flex min-h-9 items-center gap-3 text-sm', !available && 'text-muted-foreground')"
    >
      <Switch
        :model-value="on"
        :disabled="!available || !!lockedBy"
        aria-label="加入竞品"
        @update:model-value="studio.setIncludeCompetitors($event)"
      />
      纳入近 7 天采集到的已配置竞品
    </label>
    <template v-if="ready">
      <p v-if="state.available" class="mt-1 text-xs text-muted-foreground">
        <template v-if="lockedBy">{{ lockedBy }}需要点名竞品，已固定开启。</template>
        {{ state.hint }}
      </p>
      <p v-else class="mt-1 flex flex-wrap items-start gap-1.5 text-xs text-amber-800">
        <Info class="mt-px size-3.5 shrink-0" aria-hidden="true" />
        <span>{{ state.hint }}</span>
        <RouterLink
          v-if="state.action === 'configure' && siteId"
          :to="{ name: 'TeamBrandDetail', params: { siteId } }"
          class="text-primary underline"
        >
          去配置竞品
        </RouterLink>
      </p>
      <ul
        v-if="state.available && state.names.length"
        class="mt-2 flex flex-wrap gap-1.5"
        aria-label="将纳入的竞品"
      >
        <li
          v-for="name in state.names"
          :key="name"
          :class="tagClass('neutral', on ? '' : 'opacity-50')"
        >
          {{ name }}
        </li>
      </ul>
    </template>
  </div>
</template>
