<script setup lang="ts">
import { computed } from 'vue'
import { House } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { brandInitial } from './logic'
import { useBrandManagement } from './useBrandManagement'
import BrandInfoSection from './components/BrandInfoSection.vue'
import BrandList from './components/BrandList.vue'
import CompetitorsSection from './components/CompetitorsSection.vue'
import MembersSection from './components/MembersSection.vue'
import MonitoringSection from './components/MonitoringSection.vue'

const page = useBrandManagement()
const {
  canEdit,
  list,
  brands,
  filtered,
  query,
  selectedId,
  detail,
  competitors,
  targets,
  brand,
  activeCompetitors,
  brandLimitState,
  competitorLimitState,
  platforms,
  dailyLimit,
  memberCount,
  targetsFollowing,
  editing,
  form,
  errors,
  saving,
  competitorsEditing,
  competitorDialog,
  competitorTarget,
  competitorForm,
  competitorErrors,
  competitorSaving,
  archiveTarget,
  archiving,
} = page

const detailError = computed(() => detail.error.value)
</script>

<template>
  <div class="mx-auto grid grid-cols-1 max-w-[1400px] gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
    <BrandList
      :brands="brands"
      :filtered="filtered"
      :selected-id="selectedId"
      :query="query"
      :loading="list.loading.value"
      :error="list.error.value"
      :limit="brandLimitState"
      :can-edit="canEdit"
      @update:query="query = $event"
      @select="page.select"
      @add="page.addBrand"
      @retry="list.reload"
    />

    <!-- 列表加载中 -->
    <div v-if="list.loading.value && !brands.length" class="space-y-4">
      <Skeleton class="h-12 w-72" />
      <Skeleton class="h-64 w-full rounded-xl" />
      <Skeleton class="h-40 w-full rounded-xl" />
    </div>

    <!-- 无品牌空态 -->
    <section
      v-else-if="!brands.length"
      class="flex min-h-[50vh] flex-col items-center justify-center rounded-xl border border-dashed bg-card px-6 py-16 text-center"
    >
      <h3 class="text-base font-semibold">尚未添加品牌</h3>
      <p class="mt-2 max-w-md text-sm text-muted-foreground">
        {{
          list.error.value
            ? '品牌列表加载失败，请重试。'
            : '通过五步引导创建第一个品牌后，即可在此维护品牌信息、竞品与监控配置。'
        }}
      </p>
      <Button
        v-if="!list.error.value"
        class="mt-4"
        :disabled="!canEdit || brandLimitState.reached"
        @click="page.addBrand"
      >
        添加品牌
      </Button>
    </section>

    <div v-else-if="brand" class="min-w-0 space-y-4">
      <!-- 页头 -->
      <header class="flex items-center gap-3">
        <span
          class="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-semibold text-white"
          aria-hidden="true"
        >
          {{ brandInitial(brand.name) }}
        </span>
        <h2 class="min-w-0 flex-1 truncate text-base font-semibold" :title="brand.name">
          {{ brand.name }}
        </h2>
        <Button
          variant="outline"
          size="icon"
          class="text-primary"
          aria-label="进入工作空间"
          title="设为当前品牌并进入概览"
          @click="page.enterWorkspace"
        >
          <House />
        </Button>
      </header>

      <div
        v-if="detailError"
        class="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        role="alert"
      >
        <span>品牌详情加载失败：{{ detailError }}</span>
        <Button variant="outline" size="sm" @click="detail.reload">重试</Button>
      </div>

      <div class="min-w-0 space-y-4">
        <BrandInfoSection
          :brand="brand"
          :editing="editing"
          :form="form"
          :errors="errors"
          :saving="saving"
          :can-edit="canEdit && !detailError"
          @update:form="form = $event"
          @edit="page.startEdit"
          @cancel="page.cancelEdit"
          @save="page.saveBrand"
        />
        <CompetitorsSection
          :competitors="activeCompetitors"
          :loading="competitors.loading.value"
          :error="competitors.error.value"
          :limit="competitorLimitState"
          :editing="competitorsEditing"
          :can-edit="canEdit"
          :dialog-open="competitorDialog"
          :dialog-target="competitorTarget"
          :form="competitorForm"
          :errors="competitorErrors"
          :saving="competitorSaving"
          :archive-target="archiveTarget"
          :archiving="archiving"
          @update:editing="competitorsEditing = $event"
          @update:dialog-open="competitorDialog = $event"
          @update:form="competitorForm = $event"
          @update:archive-target="archiveTarget = $event"
          @open="page.openCompetitor"
          @save="page.saveCompetitor"
          @archive="page.confirmArchive"
          @retry="competitors.reload"
        />
        <MonitoringSection
          :site-id="brand.siteId"
          :brand-name="brand.name"
          :follows-team-default="targetsFollowing"
          :platforms="platforms"
          :daily-limit="dailyLimit"
          :loading="targets.loading.value"
          :error="targets.error.value"
          :can-edit="canEdit"
          @retry="targets.reload"
        />
        <MembersSection :member-count="memberCount" />
      </div>
    </div>
  </div>
</template>
