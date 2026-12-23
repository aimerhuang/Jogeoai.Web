<script setup lang="ts">
import { computed } from 'vue'
import ModelMark from '@/components/common/ModelMark.vue'
import { tagClass } from '@/components/common/tag'
import {
  healthPrecise,
  healthText,
  levelMeta,
  percentText,
  PLATFORM_REASON,
  platformLabel,
  roundHalfAway,
  sharePercents,
  toCount,
  toNumber,
  type DrillSource,
  type ReputationSummary,
} from '../logic'

/**
 * AI 平台口碑对比：标题在卡片外上方（与概览「分组数据总览」一致），每个有判定样本的平台一张卡片
 * （与 KPI 同一 0–100 健康度），无数据平台折叠为一行说明，不以 0 分卡片出现。
 */
const props = defineProps<{ summary: ReputationSummary; labels: Map<string, string> }>()
const emit = defineEmits<{ drill: [source: DrillSource] }>()

const cards = computed(() =>
  props.summary.platforms.map((platform) => {
    const difference = toNumber(platform.healthDifference)
    const rounded = difference === null ? null : roundHalfAway(difference)
    return {
      platform,
      label: platformLabel(props.labels, platform.platformKey),
      shares: sharePercents(platform.score),
      level: levelMeta(platform.score.level),
      difference:
        rounded === null
          ? null
          : rounded === 0
            ? '与整体持平'
            : `较整体 ${rounded > 0 ? '+' : ''}${rounded}`,
      differenceTone:
        rounded === null || rounded === 0 ? '' : rounded > 0 ? 'text-emerald-700' : 'text-rose-700',
    }
  }),
)
// 按原因分组，每个原因一行，避免平台多时变成一长段重复括注。
const withoutData = computed(() => {
  const groups = new Map<string, string[]>()
  for (const item of props.summary.platformsWithoutData) {
    const reason = PLATFORM_REASON[item.reason] ?? item.reason
    groups.set(reason, [
      ...(groups.get(reason) ?? []),
      platformLabel(props.labels, item.platformKey),
    ])
  }
  return [...groups].map(([reason, names]) => ({ key: reason, reason, names: names.join('、') }))
})
</script>

<template>
  <section aria-labelledby="reputation-platform-title">
    <header class="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 id="reputation-platform-title" class="text-sm font-semibold whitespace-nowrap">
        AI 模型口碑对比
      </h2>
      <p class="text-xs text-muted-foreground tabular-nums">
        {{ toCount(summary.quality.platformsWithData) }} 个平台 ·
        {{ toCount(summary.quality.questionsWithData) }} 个监测问题有数据
      </p>
    </header>
    <div>
      <p
        v-if="!cards.length"
        class="rounded-xl border border-dashed bg-card px-4 py-8 text-center text-sm text-muted-foreground"
      >
        当前筛选下没有平台有已判定回答
      </p>
      <ul v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <li v-for="card in cards" :key="card.platform.platformKey">
          <button
            type="button"
            class="flex h-full w-full flex-col gap-2.5 rounded-xl border p-4 text-left transition-colors hover:border-primary/40"
            :class="card.platform.score.lowSample ? 'border-dashed bg-muted/30' : 'bg-card'"
            :aria-label="`${card.label}，查看该平台回答`"
            @click="emit('drill', { origin: card.label, platform: card.platform.platformKey })"
          >
            <span class="flex items-center gap-2">
              <ModelMark :engine="card.platform.engine" size="md" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium">{{ card.label }}</span>
                <span class="text-xs text-muted-foreground tabular-nums">
                  {{ toCount(card.platform.score.classified) }} 条
                </span>
              </span>
              <span
                class="inline-flex h-7 min-w-10 items-center justify-center rounded-md border px-1.5 text-sm font-semibold tabular-nums"
                :class="
                  card.platform.score.lowSample
                    ? 'border-dashed border-foreground/20 text-muted-foreground'
                    : card.level?.badge
                "
                :title="`健康度 ${healthPrecise(card.platform.score)}`"
              >
                {{ healthText(card.platform.score) }}
              </span>
            </span>
            <span class="flex flex-wrap items-center gap-1.5 text-xs">
              <span v-if="card.platform.isBest" :class="tagClass('good')"> 最佳 </span>
              <span v-if="card.platform.isWorst" :class="tagClass('bad')"> 最需关注 </span>
              <span v-if="card.platform.score.lowSample" :class="tagClass()"> 样本不足 </span>
              <span v-if="card.platform.score.partialCoverage" :class="tagClass('warn')">
                部分覆盖
              </span>
              <span
                v-if="card.difference"
                class="ml-auto tabular-nums"
                :class="card.differenceTone"
              >
                {{ card.difference }}
              </span>
            </span>
            <span
              v-if="card.shares"
              class="flex h-2 overflow-hidden rounded-full bg-muted"
              aria-hidden="true"
            >
              <span class="bg-emerald-500" :style="{ width: `${card.shares.positive}%` }" />
              <span class="bg-foreground/15" :style="{ width: `${card.shares.neutral}%` }" />
              <span class="bg-rose-500" :style="{ width: `${card.shares.negative}%` }" />
            </span>
            <span
              v-if="card.shares"
              class="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums"
            >
              <span class="text-emerald-700">正 {{ percentText(card.shares.positive) }}</span>
              <span>中 {{ percentText(card.shares.neutral) }}</span>
              <span class="text-rose-700">负 {{ percentText(card.shares.negative) }}</span>
            </span>
          </button>
        </li>
      </ul>
      <div
        v-if="withoutData.length"
        class="mt-3 space-y-1 rounded-lg border bg-muted/50 px-3 py-2 text-xs leading-5 text-muted-foreground"
      >
        <p class="font-medium">以下平台暂无数据</p>
        <p v-for="group in withoutData" :key="group.key">
          <span class="text-foreground/70">{{ group.reason }}：</span>{{ group.names }}
        </p>
      </div>
    </div>
  </section>
</template>
