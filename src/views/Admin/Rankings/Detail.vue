<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ExternalLink, Pause, Play, RefreshCw } from 'lucide-vue-next'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useUserStore } from '@/stores/user'
import { count, formatTime } from '@/views/Admin/Users/logic'
import BrandsSection from './components/BrandsSection.vue'
import EditionsTable from './components/EditionsTable.vue'
import ExclusionsSection from './components/ExclusionsSection.vue'
import NotMigrated from './components/NotMigrated.vue'
import QuestionsSection from './components/QuestionsSection.vue'
import { providerName, rankingErrorMessage, rankingStatus } from './logic'
import { useRankingConfig } from './useRankingConfig'

const route = useRoute()
const user = useUserStore()
const rankingId = computed(() => String(route.params.rankingId ?? ''))
const page = useRankingConfig(rankingId)
const { config } = page

const errorText = computed(() =>
  page.failure.value ? rankingErrorMessage(page.failure.value) : '',
)
const editionsError = computed(() =>
  page.editionsFailure.value ? rankingErrorMessage(page.editionsFailure.value) : '',
)
const ranking = computed(() => config.value?.ranking ?? null)
const active = computed(() => ranking.value?.status === 'active')

function reload() {
  void page.load(true)
  void page.loadEditions(true)
}

// 启用 / 暂停需要确认。
const statusOpen = ref(false)
const statusError = ref('')
function openStatus() {
  statusError.value = ''
  statusOpen.value = true
}
async function confirmStatus() {
  const failure = await page.setStatus(active.value ? 'paused' : 'active')
  if (failure) statusError.value = failure
  else statusOpen.value = false
}
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <nav aria-label="面包屑" class="flex items-center gap-2 text-sm text-muted-foreground">
      <RouterLink
        :to="{ name: 'AdminRankings', query: { all: '1' } }"
        class="hover:text-foreground hover:underline"
      >
        榜单管理
      </RouterLink>
      <span aria-hidden="true">/</span>
      <span class="text-foreground">{{ ranking?.name ?? '榜单' }}</span>
    </nav>

    <NotMigrated v-if="page.notMigrated.value" />

    <template v-else>
      <!-- 基本信息 -->
      <section class="rounded-xl border bg-card px-5 py-4">
        <div v-if="page.loading.value && !config" class="space-y-2">
          <Skeleton class="h-7 w-64" />
          <Skeleton class="h-5 w-96" />
        </div>
        <div v-else-if="!config" class="py-6 text-center text-sm text-muted-foreground">
          <template v-if="errorText">
            <p role="alert">加载失败：{{ errorText }}</p>
            <Button class="mt-3" variant="outline" size="sm" @click="page.load()">重试</Button>
          </template>
          <template v-else>尚未加载榜单。</template>
        </div>
        <template v-else-if="ranking">
          <div class="flex flex-wrap items-start gap-4">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-xl font-semibold tracking-tight">{{ ranking.name }}</h2>
                <span :class="tagClass(rankingStatus(ranking.status).tone)">
                  {{ rankingStatus(ranking.status).label }}
                </span>
              </div>
              <p class="text-sm text-muted-foreground">
                {{ ranking.industry
                }}<template v-if="ranking.summary"> · {{ ranking.summary }}</template>
              </p>
            </div>
            <div class="ml-auto flex items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                aria-label="刷新"
                :disabled="page.loading.value || page.editionsLoading.value"
                @click="reload"
              >
                <RefreshCw
                  :class="{ 'animate-spin': page.loading.value || page.editionsLoading.value }"
                />
              </Button>
              <Button variant="outline" size="sm" as-child>
                <!-- 公开页面由后端输出，整页打开。 -->
                <a :href="`/rankings/${ranking.slug}`" target="_blank" rel="noopener">
                  <ExternalLink />
                  公开页面
                </a>
              </Button>
              <Button
                size="sm"
                :variant="active ? 'outline' : 'default'"
                :disabled="page.busy.value"
                @click="openStatus"
              >
                <component :is="active ? Pause : Play" />
                {{ active ? '暂停榜单' : '启用榜单' }}
              </Button>
            </div>
          </div>
          <dl class="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt class="text-xs text-muted-foreground">下一次自动采集</dt>
              <dd class="mt-0.5 tabular-nums">
                <template v-if="config.nextCollectAt">{{
                  formatTime(config.nextCollectAt)
                }}</template>
                <span v-else class="text-muted-foreground">榜单未启用，不会自动采集</span>
              </dd>
            </div>
            <div>
              <dt class="text-xs text-muted-foreground">参与采集的平台</dt>
              <dd class="mt-0.5">
                {{
                  ranking.providers.length ? ranking.providers.map(providerName).join('、') : '—'
                }}
              </dd>
            </div>
            <div>
              <dt class="text-xs text-muted-foreground">公开地址</dt>
              <dd class="mt-0.5 font-mono text-xs leading-5">/rankings/{{ ranking.slug }}</dd>
            </div>
            <div>
              <dt class="text-xs text-muted-foreground">最近修改</dt>
              <dd class="mt-0.5 tabular-nums">
                {{ formatTime(ranking.updatedAt) }}
                <span class="text-xs text-muted-foreground"
                  >（版本 {{ count(ranking.rowVersion) }}）</span
                >
              </dd>
            </div>
          </dl>
          <p class="mt-3 text-xs text-muted-foreground">
            名单、别名、排除词与问题集的改动都从下一期（或下一次计算）起生效，已发布的各期不变；每个改动都写入后台审计日志。
          </p>
        </template>
      </section>

      <EditionsTable
        :ranking-id="rankingId"
        :items="page.editions.value"
        :loading="page.editionsLoading.value"
        :error="editionsError"
        :details="page.details.value"
        :pending="page.detailsPending.value"
        :my-user-id="user.userInfo?.userId ?? null"
        @reload="page.loadEditions()"
      />

      <template v-if="config">
        <BrandsSection
          :brands="config.brands"
          :stats="page.brands.value"
          :busy="page.busy.value"
          :create="page.createBrand"
          :update="page.updateBrand"
        />
        <ExclusionsSection
          :exclusions="config.exclusions"
          :busy="page.busy.value"
          :save="page.setExclusions"
        />
        <QuestionsSection
          :questions="config.questions"
          :stats="page.questions.value"
          :busy="page.busy.value"
          :create="page.createQuestion"
          :update="page.updateQuestion"
        />
      </template>
    </template>

    <ConfirmDialog
      v-model:open="statusOpen"
      :title="active ? '暂停榜单' : '启用榜单'"
      :description="
        active
          ? '暂停后不再建新一期，已发布的各期仍然公开；正在采集的期照常完成。'
          : `启用后 Worker 每周到点建新一期并调用真实 AI 平台采集（会预留积分）。需要至少 1 个启用的问题和 2 个参与排名的品牌；当前启用问题 ${page.questions.value.active} 个、品牌 ${page.brands.value.active} 个。`
      "
      :confirm-text="active ? '确认暂停' : '确认启用'"
      :destructive="active"
      :busy="page.busy.value"
      @confirm="confirmStatus"
    >
      <p
        v-if="statusError"
        class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        role="alert"
      >
        {{ statusError }}
      </p>
    </ConfirmDialog>
  </div>
</template>
