<script setup lang="ts">
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-vue-next'
import { cn } from '@/lib/utils'
import type { QualityHint } from '../logic'

defineProps<{
  hints: QualityHint[]
  /** 这一期是否已计算（质量提示为空时区分「还没计算」）。 */
  computed: boolean
}>()

const toneClass = (tone: QualityHint['tone']) =>
  cn(
    'rounded-lg border px-3 py-2.5',
    tone === 'bad' && 'border-rose-200 bg-rose-50 text-rose-800',
    tone === 'warn' && 'border-amber-200 bg-amber-50 text-amber-900',
    tone === 'good' && 'border-emerald-200 bg-emerald-50 text-emerald-800',
  )
</script>

<template>
  <section class="rounded-xl border bg-card" aria-labelledby="ranking-quality-title">
    <div class="border-b px-4 py-3">
      <h3 id="ranking-quality-title" class="text-base font-semibold">质量提示</h3>
    </div>
    <div class="space-y-2 px-4 py-3">
      <p v-if="!computed" class="py-4 text-center text-sm text-muted-foreground">
        这一期还没计算，暂无质量提示。
      </p>
      <div v-for="hint in hints" :key="hint.key" :class="toneClass(hint.tone)">
        <p class="flex items-center gap-1.5 text-sm font-medium">
          <XCircle v-if="hint.tone === 'bad'" class="size-4 shrink-0" aria-hidden="true" />
          <CheckCircle2
            v-else-if="hint.tone === 'good'"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          <AlertTriangle v-else class="size-4 shrink-0" aria-hidden="true" />
          {{ hint.title }}
        </p>
        <ul v-if="hint.items.length" class="mt-1 list-disc space-y-0.5 pl-6 text-sm tabular-nums">
          <li v-for="item in hint.items" :key="item">{{ item }}</li>
        </ul>
      </div>
    </div>
  </section>
</template>
