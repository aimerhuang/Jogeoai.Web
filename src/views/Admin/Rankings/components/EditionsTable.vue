<script setup lang="ts">
import { ChevronRight, Loader2 } from 'lucide-vue-next'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { RankingEdition, RankingEditionListItem } from '@/api/adminRankings'
import { count, formatTime } from '@/views/Admin/Users/logic'
import { editionStatus, EDITION_DETAIL_PREFETCH, errorCodeLabel, PLATFORMS } from '../logic'

const props = defineProps<{
  rankingId: string
  items: RankingEditionListItem[] | null
  loading: boolean
  error: string
  details: ReadonlyMap<string, RankingEdition>
  pending: ReadonlySet<string>
  /** 当前用户，用来把发布人显示为「我」。 */
  myUserId: string | null
}>()
const emit = defineEmits<{ reload: [] }>()

const COLUMNS = 7 + PLATFORMS.length

/** 某一期某平台的合格回答数：详情未取到时 undefined（显示加载中或「—」），没有这个平台的结果时 null。 */
function platformCount(editionId: string, slug: string): number | null | undefined {
  const detail = props.details.get(editionId)
  if (!detail) return undefined
  const scope = detail.result?.scopes.find((item) => item.platform === slug)
  return scope ? count(scope.eligibleAnswers) : null
}
function insufficient(editionId: string, slug: string): boolean {
  return !!props.details.get(editionId)?.result?.scopes.find((item) => item.platform === slug)
    ?.insufficient
}
function publisher(editionId: string): string {
  const by = props.details.get(editionId)?.publishedBy
  if (!by) return ''
  return props.myUserId && by.toLowerCase() === props.myUserId.toLowerCase()
    ? '我'
    : `管理员 ${by.slice(0, 8)}`
}
</script>

<template>
  <section class="rounded-xl border bg-card" aria-labelledby="ranking-editions-title">
    <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <h3 id="ranking-editions-title" class="text-base font-semibold">各期</h3>
      <span class="text-xs text-muted-foreground">
        按统计周倒序。「待发布」的期需要确认后才会公开；各平台合格回答数与发布人取自各期详情（最近
        {{ EDITION_DETAIL_PREFETCH }} 期）。
      </span>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full min-w-[1280px] text-sm">
        <thead class="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" rowspan="2" class="px-4 py-2.5 text-left align-bottom font-medium">
              统计周
            </th>
            <th scope="col" rowspan="2" class="px-3 py-2.5 text-left align-bottom font-medium">
              状态
            </th>
            <th scope="col" rowspan="2" class="px-3 py-2.5 text-right align-bottom font-medium">
              计划回答
            </th>
            <th scope="col" rowspan="2" class="px-3 py-2.5 text-right align-bottom font-medium">
              合格回答（全部）
            </th>
            <th
              scope="colgroup"
              :colspan="PLATFORMS.length"
              class="border-b px-3 pt-2.5 pb-1 text-center font-medium"
            >
              各平台合格回答
            </th>
            <th scope="col" rowspan="2" class="px-3 py-2.5 text-left align-bottom font-medium">
              发布
            </th>
            <th scope="col" rowspan="2" class="px-3 py-2.5 text-left align-bottom font-medium">
              最近计算
            </th>
            <th scope="col" rowspan="2" class="px-4 py-2.5">
              <span class="sr-only">操作</span>
            </th>
          </tr>
          <tr>
            <th
              v-for="platform in PLATFORMS"
              :key="platform.slug"
              scope="col"
              class="px-2 pt-1 pb-2.5 text-right font-medium"
            >
              {{ platform.name }}
            </th>
          </tr>
        </thead>
        <tbody v-if="loading && !items?.length">
          <tr v-for="n in 3" :key="n">
            <td :colspan="COLUMNS + 1" class="px-4 py-2.5"><Skeleton class="h-9 w-full" /></td>
          </tr>
        </tbody>
        <tbody v-else-if="!items?.length">
          <tr>
            <td :colspan="COLUMNS + 1" class="px-4 py-10 text-center text-sm text-muted-foreground">
              <template v-if="error">
                <p role="alert">加载失败：{{ error }}</p>
                <Button class="mt-3" variant="outline" size="sm" @click="emit('reload')">
                  重试
                </Button>
              </template>
              <template v-else-if="!items">尚未加载各期。</template>
              <template v-else>
                还没有任何一期。榜单启用后，Worker 在每周的采集时刻自动建新一期并发起采集。
              </template>
            </td>
          </tr>
        </tbody>
        <tbody v-else class="divide-y">
          <tr
            v-for="item in items"
            :key="item.id"
            class="align-top"
            :class="item.status === 'ready' && 'bg-amber-50/60'"
          >
            <td class="px-4 py-2.5 whitespace-nowrap tabular-nums">
              <RouterLink
                :to="{
                  name: 'AdminRankingEdition',
                  params: { rankingId, editionId: item.id },
                }"
                class="font-medium hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {{ item.weekStart }} 当周
              </RouterLink>
              <div v-if="count(item.collectAttempt) > 1" class="text-xs text-muted-foreground">
                第 {{ count(item.collectAttempt) }} 次采集
              </div>
            </td>
            <td class="px-3 py-2.5">
              <span
                :class="
                  tagClass(
                    editionStatus(item.status).tone,
                    item.status === 'ready' ? 'font-semibold' : undefined,
                  )
                "
              >
                {{ editionStatus(item.status).label }}
              </span>
              <div
                v-if="item.status === 'failed' && (item.failureCode || item.failureMessage)"
                class="mt-1 max-w-56 text-xs text-rose-700"
                :title="item.failureMessage ?? ''"
              >
                {{ item.failureMessage || errorCodeLabel(item.failureCode) }}
              </div>
            </td>
            <td class="px-3 py-2.5 text-right tabular-nums">
              <span v-if="item.plannedChecks !== null">{{ count(item.plannedChecks) }}</span>
              <span v-else class="text-muted-foreground" title="还没建出采集轮次">—</span>
            </td>
            <td class="px-3 py-2.5 text-right tabular-nums">
              <template v-if="item.eligibleAnswers !== null">
                {{ count(item.eligibleAnswers) }}
                <span v-if="item.allInsufficient" :class="tagClass('bad', 'ml-1')">样本不足</span>
              </template>
              <span v-else class="text-muted-foreground" title="还没计算">—</span>
            </td>
            <td
              v-for="platform in PLATFORMS"
              :key="platform.slug"
              class="px-2 py-2.5 text-right tabular-nums"
              :class="insufficient(item.id, platform.slug) && 'text-amber-700'"
              :title="insufficient(item.id, platform.slug) ? '样本不足' : undefined"
            >
              <Loader2
                v-if="pending.has(item.id)"
                class="ml-auto size-3.5 animate-spin text-muted-foreground"
                aria-label="加载中"
              />
              <template v-else-if="platformCount(item.id, platform.slug) != null">
                {{ platformCount(item.id, platform.slug) }}
              </template>
              <span v-else class="text-muted-foreground">—</span>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap tabular-nums">
              <template v-if="item.publishedAt">
                {{ formatTime(item.publishedAt) }}
                <div v-if="publisher(item.id)" class="text-xs text-muted-foreground">
                  {{ publisher(item.id) }}
                </div>
              </template>
              <template v-else-if="item.withdrawnAt">
                <span class="text-muted-foreground">下线于 {{ formatTime(item.withdrawnAt) }}</span>
              </template>
              <span v-else class="text-muted-foreground">—</span>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap tabular-nums">
              {{ formatTime(item.computedAt) }}
            </td>
            <td class="px-4 py-2.5 text-right">
              <Button :variant="item.status === 'ready' ? 'default' : 'ghost'" size="sm" as-child>
                <RouterLink
                  :to="{
                    name: 'AdminRankingEdition',
                    params: { rankingId, editionId: item.id },
                  }"
                >
                  {{ item.status === 'ready' ? '预览并发布' : '查看' }}
                  <ChevronRight />
                </RouterLink>
              </Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
