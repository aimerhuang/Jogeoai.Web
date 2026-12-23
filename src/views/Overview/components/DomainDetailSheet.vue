<script setup lang="ts">
import { snapshotScope } from '@/api/citationDomains'
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { Check, ChevronDown, ExternalLink, Share2 } from 'lucide-vue-next'
import type { CitationSnapshot, CitationUrl } from '@/api/citationDomains'
import type { OwnedUrlMarkResult } from '@/api/content'
import ModelMark from '@/components/common/ModelMark.vue'
import SiteIcon from '@/components/common/SiteIcon.vue'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { copyText } from '@/utils/answer'
import { citationSiteUrl } from '@/utils/citationDomains'
import { formatNumber } from '@/utils/format'
import { resolveModelName } from '@/utils/modelName'
import { errorMessage } from '@/utils/request'
import {
  answerRecordsLink,
  DOMAIN_URL_PAGE_SIZE,
  domainOptions,
  platformRows,
  setDomainQuery,
  snapshotPeriod,
  trendSeries,
} from '../domainDetail'
import { useCitationUrls } from '../useCitationUrls'
import { useDomainDetail } from '../useDomainDetail'
import DomainArticleList from './DomainArticleList.vue'
import DomainPlatformCard from './DomainPlatformCard.vue'
import UrlPromptSheet from './UrlPromptSheet.vue'

const CitationCountChart = defineAsyncComponent(() => import('./CitationCountChart.vue'))

/**
 * 引用域名详情抽屉：使用榜单当前的 summary 快照（同一 snapshotToken），不重新统计。
 * 平台芯片、平台分布与趋势来自 domain-detail，文章排行来自 /urls?domain=；
 * 选中平台只影响趋势与文章排行。快照失效时请父组件整体刷新，401/403/404 关闭抽屉。
 * 文章排行「数据详情」在本抽屉之上叠开 UrlPromptSheet（同一快照与平台芯片）。
 * 只用到快照 meta：首页 / 引用来源页传 summary，内容管理页传域名排行的 { meta }。
 */
const props = withDefaults(
  defineProps<{
    open: boolean
    domain: string
    /** 当前榜单已加载页中的域名（切换下拉）。 */
    domains: string[]
    summary: CitationSnapshot | undefined
    siteId: string
    /** 是否显示「复制分享链接」（链接按当前路由 + domain query 生成，只有首页与引用来源页能自动打开）。 */
    shareable?: boolean
  }>(),
  { shareable: true },
)
const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:domain': [value: string]
  refresh: []
  /** 文章排行标记 / 移除自有已写入（概览页不处理；内容管理页刷新列表与排行）。 */
  'owned-changed': [result: OwnedUrlMarkResult]
}>()

const route = useRoute(),
  router = useRouter()

// 一次替换整个视图状态：切换域名或重新打开时芯片回到「全部」、清空搜索与开关，只触发一轮请求。
interface ViewState {
  domain: string
  engine: string
  q: string
  mine: boolean
}
const view = shallowRef<ViewState>({ domain: '', engine: '', q: '', mine: false })
// 每次重置视图（打开、切换域名）递增：文章排行按它重建，丢掉未提交的搜索草稿与去抖计时。
const viewKey = ref(0)
// 抽屉请求绑定的快照：打开时跟随榜单 summary；关闭后保留（关闭动画期间不闪骨架屏），
// 关闭期间 summary 变化则清空；重新打开时先清空再绑定，按当前快照重新请求。
const snapshot = shallowRef<CitationSnapshot>()
watch(
  [() => props.open, () => props.domain],
  ([open, domain], previous) => {
    if (!open || !domain) return
    const reopened = !previous || !previous[0]
    if (!reopened && previous[1] === domain) return
    if (reopened) snapshot.value = undefined
    view.value = { domain, engine: '', q: '', mine: false }
    viewKey.value++
    snapshot.value = props.summary
  },
  { immediate: true, flush: 'sync' },
)
watch(
  [() => props.open, () => props.summary, () => view.value.domain],
  ([open, summary, domain]) => {
    if (open && domain) snapshot.value = summary
    else if (summary !== snapshot.value) snapshot.value = undefined
  },
  { immediate: true, flush: 'sync' },
)
function update(patch: Partial<Omit<ViewState, 'domain'>>) {
  // 关闭动画期间迟到的去抖提交等不再改筛选，避免为已关闭的抽屉发请求。
  if (!props.open) return
  view.value = { ...view.value, ...patch }
}

const active = () => snapshot.value
const detail = useDomainDetail({
  summary: active,
  siteId: () => props.siteId,
  domain: () => view.value.domain,
  engine: () => view.value.engine,
})
const urls = useCitationUrls({
  summary: active,
  siteId: () => props.siteId,
  limit: DOMAIN_URL_PAGE_SIZE,
  filters: () => ({
    domain: view.value.domain,
    engine: view.value.engine,
    q: view.value.q,
    mine: view.value.mine ? true : undefined,
  }),
})

const data = detail.detail
const needsRefresh = computed(() => detail.requiresRefresh.value || urls.requiresRefresh.value)
// 快照失效：每个快照只请求一次整体刷新，新 summary 到达后抽屉跟随新快照重新拉取；
// 新快照仍被拒绝时 10 秒内不再自动刷新（避免循环），保留横幅里的手动「刷新」。
const AUTO_REFRESH_INTERVAL_MS = 10_000
let refreshedToken = ''
let refreshedAt = -Infinity
function autoRefresh() {
  const token = props.summary?.meta.snapshotToken ?? ''
  if (!props.open || token === refreshedToken) return
  if (Date.now() - refreshedAt < AUTO_REFRESH_INTERVAL_MS) return
  refreshedToken = token
  refreshedAt = Date.now()
  emit('refresh')
}
watch(needsRefresh, (value) => {
  if (value) autoRefresh()
})
watch(
  () => detail.denied.value || urls.denied.value,
  (value) => {
    if (!value || !props.open) return
    toast.error(detail.error.value || urls.error.value || '无法访问该域名详情')
    emit('update:open', false)
  },
)

const total = computed(() => (data.value ? Number(data.value.citationEvents) : null))
const mineTotal = computed(() => (data.value ? Number(data.value.myCitationEvents) : null))
const platforms = computed(() => platformRows(data.value?.engines))
const series = computed(() => trendSeries(detail.trend.value))
const period = computed(() => snapshotPeriod(props.summary?.meta))
const options = computed(() => domainOptions(props.domains, view.value.domain))
const siteUrl = computed(() => citationSiteUrl(view.value.domain))
const recordsLink = computed(() =>
  answerRecordsLink(view.value.domain, period.value, view.value.engine, props.summary?.meta),
)
// 趋势分区：「全部」跟随基础详情，选中平台跟随平台趋势请求。
const trendLoading = computed(() =>
  view.value.engine ? detail.trendLoading.value : detail.loading.value,
)
const trendError = computed(() =>
  view.value.engine ? detail.trendError.value || detail.error.value : detail.error.value,
)

// 「数据详情」二级面板：抽屉关闭或切换域名时一并关闭（面板随之取消在途请求）。
const promptRow = shallowRef<CitationUrl | null>(null)
const promptOpen = ref(false)
const snapshotToken = computed(() => snapshot.value?.meta.snapshotToken ?? '')
function openPrompts(row: CitationUrl) {
  promptRow.value = row
  promptOpen.value = true
}
watch([() => props.open, viewKey], () => {
  promptOpen.value = false
})
/** 面板自动请求按抽屉同一限频处理；手动「刷新」直接请父组件刷新。 */
function onPromptRefresh(manual: boolean) {
  if (manual) emit('refresh')
  else autoRefresh()
}

async function share() {
  const href = router.resolve({ query: setDomainQuery(route.query, view.value.domain) }).href
  try {
    await copyText(new URL(href, window.location.origin).href)
    toast('链接已复制')
  } catch (failure) {
    toast.error(errorMessage(failure))
  }
}
function chipClass(selected: boolean) {
  return [
    'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs transition-colors',
    selected
      ? 'border-primary bg-primary-soft/60 font-medium text-primary'
      : 'bg-card text-foreground/80 hover:bg-muted',
  ]
}
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent class="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-4xl">
      <SheetHeader class="gap-2 border-b pr-12">
        <SheetTitle class="sr-only">{{ view.domain }} 引用详情</SheetTitle>
        <SheetDescription class="sr-only">
          该域名在当前榜单统计快照内的引用趋势、平台分布与文章排行。
        </SheetDescription>
        <div class="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <button
                type="button"
                class="inline-flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-base font-semibold hover:bg-muted"
                :aria-label="`切换域名，当前：${view.domain}`"
              >
                <SiteIcon :domain="view.domain" class="size-6" />
                <span class="truncate">{{ view.domain }}</span>
                <ChevronDown class="size-4 shrink-0 opacity-60" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="max-h-80 w-64 overflow-y-auto">
              <DropdownMenuLabel class="text-xs text-muted-foreground">
                当前榜单已加载的域名
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                v-for="item in options"
                :key="item"
                @select="item !== view.domain && emit('update:domain', item)"
              >
                <SiteIcon :domain="item" />
                <span class="flex-1 truncate">{{ item }}</span>
                <Check v-if="item === view.domain" class="size-4 text-primary" aria-hidden="true" />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <a
            v-if="siteUrl"
            :href="siteUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-primary"
            :title="`在新窗口打开 ${view.domain}`"
            :aria-label="`在新窗口打开 ${view.domain}`"
          >
            <ExternalLink class="size-4" aria-hidden="true" />
          </a>
          <Button
            v-if="shareable"
            variant="ghost"
            size="icon-sm"
            aria-label="复制分享链接"
            @click="share"
          >
            <Share2 />
          </Button>
          <Button as-child variant="outline" size="sm" class="ml-auto rounded-full">
            <RouterLink :to="recordsLink">查看回答记录</RouterLink>
          </Button>
        </div>
        <p class="text-xs text-muted-foreground">
          时间周期：
          <span class="tabular-nums">{{ period ? `${period.from} ~ ${period.to}` : '—' }}</span>
        </p>
      </SheetHeader>

      <div class="min-h-0 flex-1 space-y-4 overflow-y-auto bg-muted/30 p-4">
        <p
          v-if="needsRefresh"
          class="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700"
          role="status"
        >
          数据已更新，请刷新
          <Button variant="outline" size="sm" class="ml-auto h-7" @click="emit('refresh')">
            刷新
          </Button>
        </p>

        <!-- 平台芯片：「全部」与各平台次数不受芯片影响 -->
        <div class="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="按模型">
          <button
            type="button"
            :class="chipClass(!view.engine)"
            :aria-pressed="!view.engine"
            @click="update({ engine: '' })"
          >
            全部
            <span class="tabular-nums">{{ total === null ? '—' : formatNumber(total) }}</span>
          </button>
          <template v-if="data">
            <button
              v-for="row in platforms"
              :key="row.engine"
              type="button"
              :class="chipClass(view.engine === row.engine)"
              :aria-pressed="view.engine === row.engine"
              @click="update({ engine: row.engine })"
            >
              <ModelMark :engine="row.engine" size="sm" />
              {{ resolveModelName(row.engine) }}
              <span class="tabular-nums">{{ formatNumber(row.total) }}</span>
            </button>
          </template>
          <template v-else-if="detail.loading.value">
            <Skeleton v-for="n in 3" :key="n" class="h-8 w-24 shrink-0 rounded-full" />
          </template>
        </div>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <section
            class="min-w-0 rounded-xl border bg-card p-4 lg:col-span-2"
            aria-label="引用趋势"
          >
            <h3 class="text-sm font-semibold">引用趋势</h3>
            <Skeleton
              v-if="!detail.trend.value && trendLoading"
              class="mt-3 h-60 w-full"
              aria-busy="true"
            />
            <div
              v-else-if="!detail.trend.value && trendError"
              class="flex h-60 flex-col items-center justify-center gap-2 text-xs text-rose-700"
            >
              <p>{{ trendError }}</p>
              <Button v-if="!needsRefresh" variant="outline" size="sm" @click="detail.retry">
                重试
              </Button>
            </div>
            <p
              v-else-if="!series.dates.length"
              class="flex h-60 items-center justify-center text-xs text-muted-foreground"
            >
              暂无趋势数据
            </p>
            <CitationCountChart
              v-else
              class="mt-2"
              :dates="series.dates"
              :all="series.all"
              :mine="series.mine"
            />
            <p class="mt-2 text-xs leading-5 text-muted-foreground">
              “全部引用次数”为该域名下文章被引用总次数；“我的引用次数”为你发布的文章在该域名上的被引用次数。两指标统计维度可能不同，数值请以服务端口径为准。
            </p>
          </section>
          <DomainPlatformCard
            :rows="platforms"
            :total="total"
            :mine="mineTotal"
            :loading="detail.loading.value"
            :error="detail.error.value"
            :needs-refresh="needsRefresh"
            @retry="detail.retry"
          />
        </div>

        <DomainArticleList
          :key="viewKey"
          :urls="urls"
          :site-id="siteId"
          :q="view.q"
          :mine="view.mine"
          :needs-refresh="needsRefresh"
          @update:q="update({ q: $event })"
          @update:mine="update({ mine: $event })"
          @detail="openPrompts"
          @owned-changed="emit('owned-changed', $event)"
        />
      </div>
      <UrlPromptSheet
        v-model:open="promptOpen"
        :site-id="siteId"
        :snapshot-token="snapshotToken"
        :collection-scope="snapshotScope(snapshot?.meta)"
        :engine="view.engine"
        :row="promptRow"
        @refresh="onPromptRefresh"
      />
    </SheetContent>
  </Sheet>
</template>
