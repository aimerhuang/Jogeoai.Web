<script setup lang="ts">
import { computed } from 'vue'
import { SearchCheck } from 'lucide-vue-next'
import { filterChipClass } from '@/components/common/filterChip'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { count } from '@/views/Admin/Users/logic'
import { formatAverageRank, formatRate, type ScopeView } from '../logic'

const props = defineProps<{
  views: ScopeView[]
  /** 当前范围的键（all 或平台地址段）。 */
  current: string
  brandName: (brandId: string) => string
  /** 正在抽查的品牌。 */
  inspecting: string | null
}>()
const emit = defineEmits<{ select: [key: string]; inspect: [brandId: string] }>()

const view = computed(
  () => props.views.find((item) => item.key === props.current) ?? props.views[0]!,
)
const isAll = computed(() => view.value.key === 'all')
</script>

<template>
  <section class="rounded-xl border bg-card" aria-labelledby="ranking-preview-title">
    <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <h3 id="ranking-preview-title" class="text-base font-semibold">排名预览</h3>
      <span class="text-xs text-muted-foreground">
        与公开页面同一口径：提及率与平均提及排名按分子分母现算，四舍五入保留 1 位小数。
      </span>
    </div>
    <div class="flex flex-wrap gap-2 border-b px-4 py-2.5" role="group" aria-label="范围">
      <button
        v-for="item in views"
        :key="item.key"
        type="button"
        :class="filterChipClass(item.key === current)"
        :aria-pressed="item.key === current"
        @click="emit('select', item.key)"
      >
        {{ item.label }}
        <span class="tabular-nums text-muted-foreground">
          {{ item.scope ? count(item.scope.eligibleAnswers) : '—' }}
        </span>
        <span v-if="item.scope?.insufficient" :class="tagClass('warn')">样本不足</span>
      </button>
    </div>

    <div v-if="!view.scope" class="px-4 py-10 text-center text-sm text-muted-foreground">
      这一期没有{{ isAll ? '「全部」范围' : `「${view.label}」` }}的结果（该平台本期没有任何回答）。
    </div>
    <template v-else>
      <div
        class="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm"
        :class="view.scope.insufficient && 'bg-amber-50 text-amber-800'"
        :role="view.scope.insufficient ? 'alert' : undefined"
      >
        <span class="tabular-nums"
          >本范围合格回答 {{ count(view.scope.eligibleAnswers) }} 条。</span
        >
        <template v-if="view.scope.insufficient">
          <span class="font-medium">
            {{
              isAll
                ? '样本不足：「全部」范围低于发布门槛，这一期不能发布。'
                : '样本不足：公开页面不显示这个平台的排名表（回答仍计入「全部」）。下表只供后台核对。'
            }}
          </span>
        </template>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[720px] text-sm">
          <thead class="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" class="px-4 py-2.5 text-right font-medium">排名</th>
              <th scope="col" class="px-3 py-2.5 text-left font-medium">品牌</th>
              <th scope="col" class="px-3 py-2.5 text-right font-medium">提及率</th>
              <th scope="col" class="px-3 py-2.5 text-right font-medium">提及次数</th>
              <th scope="col" class="px-3 py-2.5 text-right font-medium">平均提及排名</th>
              <th scope="col" class="px-4 py-2.5"><span class="sr-only">抽查</span></th>
            </tr>
          </thead>
          <tbody v-if="!view.scope.rows.length">
            <tr>
              <td colspan="6" class="px-4 py-10 text-center text-sm text-muted-foreground">
                这个范围没有排名行（这一期没有参与排名的品牌）。
              </td>
            </tr>
          </tbody>
          <tbody v-else class="divide-y">
            <tr
              v-for="row in view.scope.rows"
              :key="row.brandId"
              :class="row.brandId === inspecting && 'bg-primary-soft'"
            >
              <td class="w-16 px-4 py-2 text-right font-medium tabular-nums">
                {{ count(row.rank) }}
              </td>
              <th scope="row" class="px-3 py-2 text-left font-medium">
                {{ brandName(row.brandId) }}
              </th>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ formatRate(row.mentionRate) }}
                <span class="ml-1 text-xs text-muted-foreground">
                  {{ count(row.mentionRate.numerator) }}/{{ count(row.mentionRate.denominator) }}
                </span>
              </td>
              <td class="px-3 py-2 text-right tabular-nums">{{ count(row.mentions) }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ formatAverageRank(row) }}</td>
              <td class="px-4 py-2 text-right">
                <Button
                  variant="ghost"
                  size="sm"
                  :aria-label="`抽查 ${brandName(row.brandId)} 的命中片段`"
                  @click="emit('inspect', row.brandId)"
                >
                  <SearchCheck />
                  抽查
                </Button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>
