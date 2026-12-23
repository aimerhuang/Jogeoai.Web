<script setup lang="ts">
import { ArrowRight, CheckCircle2, CircleAlert, XCircle } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { COMPARISON_CLOSED_LOOP, COMPARISON_PAIN_POINTS } from '../homeData'

const emit = defineEmits<{ (e: 'open-check'): void }>()
</script>

<template>
  <section
    id="comparison"
    aria-labelledby="comparison-heading"
    data-reveal-section
    class="home-wrap py-16 sm:py-24"
  >
    <h2
      id="comparison-heading"
      data-reveal
      class="max-w-2xl text-figure font-semibold tracking-tight text-foreground sm:text-4xl"
    >
      只看单次回答截图，很难持续带来商机
    </h2>

    <div class="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
      <article
        data-reveal
        class="flex flex-col rounded-xl border border-border bg-muted p-6 sm:p-10"
      >
        <div class="flex items-center gap-3">
          <XCircle aria-hidden="true" class="size-6 shrink-0 text-muted-foreground" />
          <h3 class="text-xl font-semibold text-foreground">只靠手动试问</h3>
        </div>

        <div class="mt-8 space-y-3">
          <div
            v-for="item in COMPARISON_PAIN_POINTS"
            :key="item.title"
            class="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-4"
          >
            <div>
              <p class="text-sm font-semibold text-foreground">{{ item.title }}</p>
              <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ item.detail }}</p>
            </div>
            <CircleAlert aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          </div>
        </div>
      </article>

      <article
        data-reveal
        class="flex flex-col rounded-xl border border-primary/20 bg-primary-soft p-6 sm:p-10"
      >
        <div class="flex items-center gap-3">
          <CheckCircle2 aria-hidden="true" class="size-6 shrink-0 text-primary" />
          <h3 class="text-xl font-semibold text-foreground">在 Jogeo AI 建立闭环</h3>
        </div>

        <div class="mt-8 flex flex-1 flex-col rounded-xl border border-border bg-card p-5 sm:p-6">
          <ul class="space-y-3">
            <li
              v-for="point in COMPARISON_CLOSED_LOOP"
              :key="point"
              class="flex items-start gap-2.5 text-sm text-foreground"
            >
              <CheckCircle2 aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-primary" />
              <span>{{ point }}</span>
            </li>
          </ul>

          <div class="mt-auto pt-6">
            <Button type="button" class="h-9 rounded-full px-4 text-sm" @click="emit('open-check')">
              立即免费体检
              <ArrowRight aria-hidden="true" class="size-4" />
            </Button>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
