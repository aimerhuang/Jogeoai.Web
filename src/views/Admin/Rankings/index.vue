<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronRight, RefreshCw } from 'lucide-vue-next'
import { adminRankingsApi } from '@/api/adminRankings'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/composables/useResource'
import { useUserStore } from '@/stores/user'
import { count, formatTime } from '@/views/Admin/Users/logic'
import NotMigrated from './components/NotMigrated.vue'
import { editionStatus, isNotMigrated, rankingErrorMessage, rankingStatus } from './logic'

const user = useUserStore()
const route = useRoute()
const router = useRouter()

// useResource 只保留错误文案；这里另记错误对象，用来识别 503 未迁移。
const failure = shallowRef<unknown>()
const loadedKey = ref('')
const key = () => (user.userInfo?.userId ? user.contextKey : '')
const list = useResource(key, async (signal) => {
  failure.value = undefined
  const current = key()
  try {
    const result = await adminRankingsApi.list(signal)
    loadedKey.value = current
    return result
  } catch (error) {
    if (!signal.aborted) failure.value = error
    throw error
  }
})
const items = computed(() => list.data.value?.items ?? [])
const notMigrated = computed(() => isNotMigrated(failure.value))
const errorText = computed(() => (failure.value ? rankingErrorMessage(failure.value) : ''))

// 首期只有一张榜单：直接进入它的详情（从详情页返回列表时带 all=1，不再跳转）。
watch(
  () => list.data.value,
  (data) => {
    if (data?.items.length === 1 && route.query.all !== '1')
      void router.replace({ name: 'AdminRankingDetail', params: { rankingId: data.items[0]!.id } })
  },
)
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">榜单管理</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          公开行业品牌榜（/rankings）：维护品牌、别名、排除词与问题集，确认每一期后发布。时间一律为北京时间。
        </p>
      </div>
      <Button
        class="ml-auto"
        variant="ghost"
        size="icon"
        aria-label="刷新"
        :disabled="list.loading.value"
        @click="list.reload"
      >
        <RefreshCw :class="{ 'animate-spin': list.loading.value }" />
      </Button>
    </div>

    <NotMigrated v-if="notMigrated" />
    <div v-else class="overflow-x-auto rounded-xl border bg-card">
      <table class="w-full min-w-[960px] text-sm">
        <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
          <tr>
            <th scope="col" class="px-4 py-3 text-left font-medium">榜单</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">状态</th>
            <th scope="col" class="px-3 py-3 text-right font-medium">参与排名的品牌</th>
            <th scope="col" class="px-3 py-3 text-right font-medium">启用的问题</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">最近一期</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">下一次采集</th>
            <th scope="col" class="px-4 py-3"><span class="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody v-if="list.loading.value && !items.length">
          <tr v-for="n in 2" :key="n">
            <td colspan="7" class="px-4 py-2.5"><Skeleton class="h-10 w-full" /></td>
          </tr>
        </tbody>
        <tbody v-else-if="!items.length">
          <tr>
            <td colspan="7" class="px-4 py-14 text-center text-sm text-muted-foreground">
              <template v-if="errorText">
                <p role="alert">加载失败：{{ errorText }}</p>
                <Button class="mt-3" variant="outline" size="sm" @click="list.reload">重试</Button>
              </template>
              <template v-else-if="loadedKey !== key()">尚未加载榜单。</template>
              <template v-else>暂无榜单。榜单由迁移创建，首期只有「智能手机」一张。</template>
            </td>
          </tr>
        </tbody>
        <tbody v-else class="divide-y">
          <tr v-for="row in items" :key="row.id" class="align-top">
            <td class="px-4 py-2.5">
              <RouterLink
                :to="{ name: 'AdminRankingDetail', params: { rankingId: row.id } }"
                class="font-medium hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {{ row.name }}
              </RouterLink>
              <div class="text-xs text-muted-foreground">
                {{ row.industry }} · /rankings/{{ row.slug }}
              </div>
            </td>
            <td class="px-3 py-2.5">
              <span :class="tagClass(rankingStatus(row.status).tone)">
                {{ rankingStatus(row.status).label }}
              </span>
            </td>
            <td class="px-3 py-2.5 text-right tabular-nums">{{ count(row.activeBrandCount) }}</td>
            <td class="px-3 py-2.5 text-right tabular-nums">
              {{ count(row.activeQuestionCount) }}
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap tabular-nums">
              <template v-if="row.latestWeekStart">
                {{ row.latestWeekStart }} 当周
                <span
                  v-if="row.latestStatus"
                  :class="tagClass(editionStatus(row.latestStatus).tone, 'ml-1')"
                >
                  {{ editionStatus(row.latestStatus).label }}
                </span>
              </template>
              <span v-else class="text-muted-foreground">还没有任何一期</span>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap tabular-nums">
              <span v-if="row.nextCollectAt">{{ formatTime(row.nextCollectAt) }}</span>
              <span v-else class="text-muted-foreground">未启用，不采集</span>
            </td>
            <td class="px-4 py-2.5 text-right">
              <Button variant="ghost" size="sm" as-child>
                <RouterLink :to="{ name: 'AdminRankingDetail', params: { rankingId: row.id } }">
                  管理
                  <ChevronRight />
                </RouterLink>
              </Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
