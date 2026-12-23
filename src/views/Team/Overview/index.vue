<script setup lang="ts">
import BrandSummaryTable from './components/BrandSummaryTable.vue'
import ColumnPresetTabs from './components/ColumnPresetTabs.vue'
import SummaryFilters from './components/SummaryFilters.vue'
import { useTeamOverview } from './useTeamOverview'

const overview = useTeamOverview()
const { state, page, pageSize, summary, legacyApi, catalog, engines, brands, columns, paged } =
  overview
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <SummaryFilters
      v-model:state="state"
      :engines="{ data: catalog.data.value ? engines : undefined, loading: catalog.loading.value, error: catalog.error.value }"
      :brands="brands"
    />

    <div class="flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-60 flex-1">
        <h2 class="whitespace-nowrap text-base font-semibold">品牌维度</h2>
        <p class="mt-0.5 text-xs text-muted-foreground tabular-nums">
          <template v-if="overview.totalBrands.value !== null"
            >共 {{ overview.totalBrands.value }} 个品牌。</template
          >
          <template v-else-if="summary.loading.value">正在汇总团队内各品牌的表现…</template>
          <template v-else>按品牌横向比较提及率、曝光效果分数、平均排名与监控提问数。</template>
        </p>
      </div>
      <ColumnPresetTabs
        :preset="state.preset"
        @update:preset="state = { ...state, preset: $event }"
      />
    </div>

    <BrandSummaryTable
      :columns="columns"
      :page="paged"
      :page-size="pageSize"
      :loading="summary.loading.value"
      :error="summary.error.value"
      :legacy="legacyApi"
      :filtered="!!state.siteId"
      @update:page="page = $event"
      @update:page-size="pageSize = $event"
      @reload="overview.reload"
    />
  </div>
</template>
