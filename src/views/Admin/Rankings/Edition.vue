<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { RefreshCw } from 'lucide-vue-next'
import { adminRankingsApi } from '@/api/adminRankings'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/composables/useResource'
import { useUserStore } from '@/stores/user'
import { count, formatTime } from '@/views/Admin/Users/logic'
import EditionActionDialog from './components/EditionActionDialog.vue'
import MentionsPanel from './components/MentionsPanel.vue'
import NotMigrated from './components/NotMigrated.vue'
import QualityHints from './components/QualityHints.vue'
import ScopeTable from './components/ScopeTable.vue'
import {
  actionSpec,
  ALL_SCOPE,
  brandNameLookup,
  editionStatus,
  errorCodeLabel,
  qualityHints,
  rankingErrorMessage,
  scopeViews,
  weekRange,
  type EditionActionKind,
} from './logic'
import { useEdition } from './useEdition'

const route = useRoute()
const user = useUserStore()
const rankingId = computed(() => String(route.params.rankingId ?? ''))
const editionId = computed(() => String(route.params.editionId ?? ''))
const page = useEdition(editionId)
const { edition } = page

// 榜单配置只用于面包屑的名称和品牌名的兜底；读取失败不影响这一页。
const config = useResource(
  () => (user.userInfo?.userId ? `${user.contextKey}:${rankingId.value}` : ''),
  (signal) => adminRankingsApi.get(rankingId.value, signal),
)

const errorText = computed(() =>
  page.failure.value ? rankingErrorMessage(page.failure.value) : '',
)
const brandName = computed(() =>
  brandNameLookup(edition.value?.result, config.data.value?.brands ?? []),
)
const views = computed(() => scopeViews(edition.value?.result))
const scope = ref(ALL_SCOPE)
watch(editionId, () => (scope.value = ALL_SCOPE))
const hints = computed(() => qualityHints(edition.value?.quality, brandName.value))
const mentionsError = computed(() =>
  page.mentionsFailure.value ? rankingErrorMessage(page.mentionsFailure.value) : '',
)

function publisher(by: string | null | undefined): string {
  if (!by) return ''
  const me = user.userInfo?.userId
  return me && by.toLowerCase() === me.toLowerCase() ? '我' : `管理员 ${by.slice(0, 8)}`
}

async function inspect(brandId: string) {
  page.inspect(brandId)
  await nextTick()
  document
    .getElementById('ranking-mentions')
    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// ---------- 操作 ----------
const pending = ref<EditionActionKind | null>(null)
const actionError = ref('')
const spec = computed(() =>
  pending.value && edition.value
    ? actionSpec(pending.value, edition.value.weekStart, edition.value.plannedChecks)
    : null,
)
function open(kind: EditionActionKind) {
  actionError.value = ''
  pending.value = kind
}
async function confirm(reason: string) {
  const kind = pending.value
  if (!kind) return
  const failure = await page.act(kind, reason)
  if (failure) actionError.value = failure
  else pending.value = null
}
// 状态变了（重新读取或其他操作）且当前操作不再允许时关闭确认框。
watch(page.actions, (actions) => {
  if (pending.value && !actions.includes(pending.value) && !page.busy.value) pending.value = null
})
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <nav
      aria-label="面包屑"
      class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
    >
      <RouterLink
        :to="{ name: 'AdminRankings', query: { all: '1' } }"
        class="hover:text-foreground hover:underline"
      >
        榜单管理
      </RouterLink>
      <span aria-hidden="true">/</span>
      <RouterLink
        :to="{ name: 'AdminRankingDetail', params: { rankingId } }"
        class="hover:text-foreground hover:underline"
      >
        {{ config.data.value?.ranking.name ?? '榜单' }}
      </RouterLink>
      <span aria-hidden="true">/</span>
      <span class="text-foreground">
        {{ edition ? `${edition.weekStart} 当周` : '一期详情' }}
      </span>
    </nav>

    <NotMigrated v-if="page.notMigrated.value" />

    <template v-else>
      <section class="rounded-xl border bg-card px-5 py-4">
        <div v-if="page.loading.value && !edition" class="space-y-2">
          <Skeleton class="h-7 w-64" />
          <Skeleton class="h-5 w-96" />
        </div>
        <div v-else-if="!edition" class="py-6 text-center text-sm text-muted-foreground">
          <template v-if="errorText">
            <p role="alert">加载失败：{{ errorText }}</p>
            <Button class="mt-3" variant="outline" size="sm" @click="page.load()">重试</Button>
          </template>
          <template v-else>尚未加载这一期。</template>
        </div>
        <template v-else>
          <div class="flex flex-wrap items-start gap-4">
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-xl font-semibold tracking-tight tabular-nums">
                  {{ weekRange(edition.weekStart) }}
                </h2>
                <span
                  :class="
                    tagClass(
                      editionStatus(edition.status).tone,
                      edition.status === 'ready' ? 'font-semibold' : undefined,
                    )
                  "
                >
                  {{ editionStatus(edition.status).label }}
                </span>
              </div>
              <p v-if="edition.status === 'ready'" class="text-sm font-medium text-amber-800">
                这一期已计算完成，确认排名与质量提示后发布；发布前公开页面继续显示上一期。
              </p>
              <p v-else-if="edition.status === 'collecting'" class="text-sm text-muted-foreground">
                {{
                  edition.runId
                    ? '采集中：回答齐了或超过等待上限后自动计算。'
                    : '采集中，但还没建出采集轮次：Worker 下一轮会补发；也可以放弃这一期。'
                }}
              </p>
            </div>
            <div class="ml-auto flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                aria-label="刷新"
                :disabled="page.loading.value"
                @click="page.load(true)"
              >
                <RefreshCw :class="{ 'animate-spin': page.loading.value }" />
              </Button>
              <Button
                v-for="kind in page.actions.value"
                :key="kind"
                size="sm"
                :variant="
                  actionSpec(kind, edition.weekStart).primary
                    ? 'default'
                    : actionSpec(kind, edition.weekStart).destructive
                      ? 'destructive'
                      : 'outline'
                "
                :disabled="page.busy.value"
                @click="open(kind)"
              >
                {{ actionSpec(kind, edition.weekStart).label }}
              </Button>
              <span v-if="!page.actions.value.length" class="text-xs text-muted-foreground">
                当前状态没有可执行的操作
              </span>
            </div>
          </div>

          <dl class="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt class="text-xs text-muted-foreground">采集</dt>
              <dd class="mt-0.5 tabular-nums">
                第 {{ count(edition.collectAttempt) }} 次 · 计划
                <template v-if="edition.plannedChecks !== null">
                  {{ count(edition.plannedChecks) }} 条回答
                </template>
                <span v-else class="text-muted-foreground">—（还没建出轮次）</span>
              </dd>
            </div>
            <div>
              <dt class="text-xs text-muted-foreground">采集开始</dt>
              <dd class="mt-0.5 tabular-nums">{{ formatTime(edition.collectStartedAt) }}</dd>
            </div>
            <div>
              <dt class="text-xs text-muted-foreground">最近计算</dt>
              <dd class="mt-0.5 tabular-nums">{{ formatTime(edition.computedAt) }}</dd>
            </div>
            <div>
              <dt class="text-xs text-muted-foreground">口径版本</dt>
              <dd class="mt-0.5 font-mono text-xs leading-5">
                {{ edition.calcVersion ?? '—' }} / {{ edition.mentionVersion ?? '—' }}
              </dd>
            </div>
            <div v-if="edition.result">
              <dt class="text-xs text-muted-foreground">问题数</dt>
              <dd class="mt-0.5 tabular-nums">
                {{ count(edition.result.questionCount) }} 个
                <span class="text-xs text-muted-foreground">
                  （{{ edition.result.categories.length }} 类，示例
                  {{ edition.result.examples.length }} 个）
                </span>
              </dd>
            </div>
            <div v-if="edition.result">
              <dt class="text-xs text-muted-foreground">合格回答的采集时间</dt>
              <dd class="mt-0.5 tabular-nums">
                <template v-if="edition.result.collectedFrom">
                  {{ formatTime(edition.result.collectedFrom) }} 至
                  {{ formatTime(edition.result.collectedTo) }}
                </template>
                <span v-else class="text-muted-foreground">没有合格回答</span>
              </dd>
            </div>
            <div v-if="edition.publishedAt">
              <dt class="text-xs text-muted-foreground">发布</dt>
              <dd class="mt-0.5 tabular-nums">
                {{ formatTime(edition.publishedAt) }}
                <span class="text-xs text-muted-foreground">{{
                  publisher(edition.publishedBy)
                }}</span>
              </dd>
            </div>
            <div v-if="edition.withdrawnAt">
              <dt class="text-xs text-muted-foreground">下线</dt>
              <dd class="mt-0.5 tabular-nums">
                {{ formatTime(edition.withdrawnAt) }}
                <span class="text-xs text-muted-foreground">{{
                  publisher(edition.withdrawnBy)
                }}</span>
                <div
                  v-if="edition.withdrawReason"
                  class="text-xs break-words text-muted-foreground"
                >
                  原因：{{ edition.withdrawReason }}
                </div>
              </dd>
            </div>
          </dl>
          <p
            v-if="edition.failureCode || edition.failureMessage"
            class="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
            role="alert"
          >
            建不了采集：{{ edition.failureMessage || '未记录原因' }}
            <span v-if="edition.failureCode" class="font-mono text-xs">
              （{{ errorCodeLabel(edition.failureCode) }}）
            </span>
          </p>
        </template>
      </section>

      <template v-if="edition">
        <div
          v-if="!edition.result"
          class="rounded-xl border border-dashed bg-card px-6 py-12 text-center text-sm text-muted-foreground"
        >
          这一期还没有计算结果{{ edition.status === 'collecting' ? '，采集完成后自动计算' : '' }}。
        </div>
        <template v-else>
          <QualityHints :hints="hints" :computed="!!edition.quality" />
          <ScopeTable
            :views="views"
            :current="scope"
            :brand-name="brandName"
            :inspecting="page.mentionBrand.value"
            @select="scope = $event"
            @inspect="inspect"
          />
          <MentionsPanel
            :brands="edition.result.brands"
            :brand-id="page.mentionBrand.value"
            :offset="page.mentionOffset.value"
            :page="page.mentions.value"
            :loading="page.mentionsLoading.value"
            :error="mentionsError"
            @select="page.inspect"
            @page="page.pageMentions"
            @reload="page.reloadMentions"
          />
        </template>
      </template>
    </template>

    <EditionActionDialog
      :spec="spec"
      :busy="page.busy.value"
      :error="actionError"
      @close="pending = null"
      @confirm="confirm"
    />
  </div>
</template>
