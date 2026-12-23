<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert, CircleCheck, CircleX } from 'lucide-vue-next'
import { cn } from '@/lib/utils'
import type { ArticleAnalysis, CheckGroup, CheckStatus } from './seo'

const props = defineProps<{ analysis: ArticleAnalysis }>()

const GROUPS: readonly { value: CheckGroup; label: string; hint: string }[] = [
  { value: 'seo', label: '搜索结果', hint: '标题、描述、关键词与封面' },
  { value: 'content', label: '内容结构', hint: '篇幅、层级、配图与链接' },
  { value: 'geo', label: 'GEO：AI 引用', hint: '让 AI 回答更容易理解并引用这篇文章' },
]
const ORDER: Record<CheckStatus, number> = { fail: 0, warn: 1, pass: 2 }
const icon = { pass: CircleCheck, warn: CircleAlert, fail: CircleX }
const tone = { pass: 'text-emerald-600', warn: 'text-amber-600', fail: 'text-rose-600' }

const groups = computed(() =>
  GROUPS.map((group) => ({
    ...group,
    checks: props.analysis.checks
      .filter((check) => check.group === group.value)
      .sort((a, b) => ORDER[a.status] - ORDER[b.status]),
  })),
)
const counts = computed(() => ({
  fail: props.analysis.checks.filter((check) => check.status === 'fail').length,
  warn: props.analysis.checks.filter((check) => check.status === 'warn').length,
  pass: props.analysis.checks.filter((check) => check.status === 'pass').length,
}))
const scoreTone = computed(() =>
  props.analysis.score >= 80
    ? 'bg-emerald-500'
    : props.analysis.score >= 50
      ? 'bg-amber-500'
      : 'bg-rose-500',
)
const stats = computed(() => {
  const value = props.analysis.stats
  return [
    { label: '字数', value: value.words },
    { label: '阅读', value: `${value.readingMinutes} 分钟` },
    { label: '小标题', value: value.headings },
    { label: '图片', value: value.images },
    { label: '站内链接', value: value.internalLinks },
    { label: '外部链接', value: value.externalLinks },
  ]
})
</script>

<template>
  <div class="space-y-5">
    <div>
      <div class="flex items-baseline justify-between">
        <span class="text-sm font-medium">优化得分</span>
        <span class="text-figure font-semibold tabular-nums">{{ analysis.score }}</span>
      </div>
      <div
        class="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        :aria-valuenow="analysis.score"
        aria-valuemin="0"
        aria-valuemax="100"
      >
        <div
          :class="cn('h-full rounded-full transition-all', scoreTone)"
          :style="{ width: `${analysis.score}%` }"
        />
      </div>
      <p class="mt-2 text-xs text-muted-foreground tabular-nums">
        {{ counts.fail }} 个问题 · {{ counts.warn }} 条建议 ·
        {{ counts.pass }} 项通过。建议不影响保存和发布。
      </p>
    </div>

    <dl class="grid grid-cols-3 gap-2">
      <div v-for="item in stats" :key="item.label" class="rounded-lg bg-muted/60 px-2.5 py-2">
        <dt class="text-xs text-muted-foreground">{{ item.label }}</dt>
        <dd class="text-sm font-semibold tabular-nums">{{ item.value }}</dd>
      </div>
    </dl>

    <section v-for="group in groups" :key="group.value" class="space-y-2">
      <header>
        <h3 class="text-sm font-semibold">{{ group.label }}</h3>
        <p class="text-xs text-muted-foreground">{{ group.hint }}</p>
      </header>
      <ul class="space-y-1.5">
        <li v-for="check in group.checks" :key="check.id" class="flex gap-2">
          <component
            :is="icon[check.status]"
            :class="cn('mt-0.5 size-4 shrink-0', tone[check.status])"
            aria-hidden="true"
          />
          <div class="min-w-0">
            <p class="text-sm">
              <span class="sr-only"
                >{{
                  check.status === 'pass' ? '通过' : check.status === 'warn' ? '建议' : '问题'
                }}：</span
              >
              {{ check.label }}
            </p>
            <p v-if="check.detail" class="text-xs break-words text-muted-foreground">
              {{ check.detail }}
            </p>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
