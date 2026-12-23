<script setup lang="ts">
import { ExternalLink, Loader2 } from 'lucide-vue-next'
import type { CitationDomainCandidate } from '@/api/adminCitationDomains'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@/utils/format'
import {
  attemptErrorText,
  canRequeue,
  categoryLabel,
  confidenceText,
  count,
  fetchErrorText,
  HIGH_CONFIDENCE,
  isOpen,
  ruleScopeText,
  siteTypeLabel,
  statusLabel,
  statusTone,
} from '../logic'
import type { ReviewAction } from '../useCitationDomainsPage'

defineProps<{
  items: CitationDomainCandidate[]
  loading: boolean
  loaded: boolean
  error: string
  hasMore: boolean
  filtered: boolean
  selected: Set<string>
  busy: boolean
}>()
const emit = defineEmits<{
  action: [action: ReviewAction, row: CitationDomainCandidate]
  toggle: [domain: string, value: boolean]
  loadMore: []
  reload: []
  clear: []
}>()
const COLUMNS = 6
</script>

<template>
  <div class="overflow-x-auto rounded-xl border bg-card">
    <table class="w-full min-w-[1120px] text-sm">
      <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
        <tr>
          <th scope="col" class="w-10 px-4 py-3"><span class="sr-only">选择</span></th>
          <th scope="col" class="px-3 py-3 text-left font-medium">域名</th>
          <th scope="col" class="px-3 py-3 text-right font-medium whitespace-nowrap">
            近 30 天引用回答
          </th>
          <th scope="col" class="px-3 py-3 text-left font-medium">建议</th>
          <th scope="col" class="px-3 py-3 text-left font-medium">识别依据</th>
          <th scope="col" class="px-4 py-3 text-right font-medium">操作</th>
        </tr>
      </thead>
      <tbody v-if="loading && !items.length">
        <tr v-for="n in 6" :key="n">
          <td :colspan="COLUMNS" class="px-4 py-2.5"><Skeleton class="h-12 w-full" /></td>
        </tr>
      </tbody>
      <tbody v-else-if="!items.length">
        <tr>
          <td :colspan="COLUMNS" class="px-4 py-14 text-center text-sm text-muted-foreground">
            <template v-if="error">
              <p role="alert">加载失败：{{ error }}</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('reload')">
                重试
              </Button>
            </template>
            <template v-else-if="!loaded">尚未加载候选域名。</template>
            <template v-else-if="filtered">
              <p>没有符合条件的域名。</p>
              <Button class="mt-3" variant="outline" size="sm" @click="emit('clear')">
                查看全部状态
              </Button>
            </template>
            <template v-else>暂无候选域名。</template>
          </td>
        </tr>
      </tbody>
      <tbody v-else class="divide-y">
        <tr v-for="row in items" :key="row.domain" class="align-top">
          <td class="px-4 py-3">
            <Checkbox
              v-if="row.status === 'pending_review' && row.suggestion"
              :model-value="selected.has(row.domain)"
              :disabled="busy"
              :aria-label="`选择 ${row.domain}`"
              @update:model-value="(checked) => emit('toggle', row.domain, checked === true)"
            />
          </td>
          <td class="max-w-[260px] px-3 py-3">
            <div class="flex items-center gap-1.5">
              <a
                :href="`https://${row.domain}/`"
                target="_blank"
                rel="noopener noreferrer"
                class="truncate font-medium hover:underline"
                :title="`打开 ${row.domain}`"
              >
                {{ row.domain }}
              </a>
              <ExternalLink class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </div>
            <div class="mt-1 flex flex-wrap items-center gap-1.5">
              <span :class="tagClass(statusTone(row.status))">{{ statusLabel(row.status) }}</span>
              <span
                v-if="row.existingRuleDomain"
                :class="tagClass()"
                :title="`命中字典规则 ${row.existingRuleDomain}，只缺类别`"
              >
                补全字典
              </span>
            </div>
          </td>
          <td class="px-3 py-3 text-right tabular-nums">{{ count(row.citationAnswers) }}</td>
          <td class="max-w-[280px] px-3 py-3">
            <template v-if="row.status === 'approved' && row.review">
              <p class="font-medium">{{ categoryLabel(row.review.websiteCategory) }}</p>
              <p class="mt-0.5 text-xs text-muted-foreground">
                规则 {{ row.review.ruleDomain }} · {{ row.review.reviewerName ?? '管理员' }}于
                {{ formatDate(row.review.reviewedAt) }} 通过
              </p>
            </template>
            <template v-else-if="row.status === 'superseded'">
              <p class="text-muted-foreground">
                已被规则 {{ row.review?.supersededBy ?? '—' }} 覆盖
              </p>
            </template>
            <template v-else-if="row.status === 'rejected'">
              <p class="text-muted-foreground">
                已驳回{{ row.review?.note ? `：${row.review.note}` : '' }}
              </p>
            </template>
            <template v-else-if="row.suggestion">
              <p class="flex flex-wrap items-center gap-1.5">
                <span class="font-medium">{{ categoryLabel(row.suggestion.websiteCategory) }}</span>
                <span
                  :class="
                    tagClass(Number(row.suggestion.confidence) >= HIGH_CONFIDENCE ? 'good' : 'warn')
                  "
                  title="模型置信度"
                >
                  置信度 {{ confidenceText(row.suggestion.confidence) }}
                </span>
              </p>
              <p class="mt-0.5 text-xs text-muted-foreground">
                {{ siteTypeLabel(row.suggestion.siteType) }} ·
                {{ ruleScopeText(row.suggestion.ruleDomain, row.suggestion.includeSubdomains) }}
              </p>
              <p v-if="row.suggestion.reason" class="mt-0.5 text-xs">{{ row.suggestion.reason }}</p>
            </template>
            <template v-else-if="row.status === 'queued'">
              <p class="text-muted-foreground">等待下一次每日识别</p>
              <p v-if="row.lastErrorCode" class="mt-0.5 text-xs text-muted-foreground tabular-nums">
                上次失败：{{ attemptErrorText(row.lastErrorCode) }}（已尝试
                {{ count(row.attempts) }} 次）
              </p>
            </template>
            <template v-else-if="row.status === 'unresolved'">
              <p>{{ attemptErrorText(row.lastErrorCode) || '多次识别失败' }}</p>
              <p class="mt-0.5 text-xs text-muted-foreground">请人工选择类别后通过，或驳回。</p>
            </template>
          </td>
          <td class="max-w-[360px] px-3 py-3 text-xs">
            <p v-if="row.evidence.pageTitle" class="truncate" :title="row.evidence.pageTitle">
              <span class="text-muted-foreground">首页：</span>{{ row.evidence.pageTitle }}
            </p>
            <p v-else-if="row.evidence.fetchErrorCode" class="text-muted-foreground">
              {{ fetchErrorText(row.evidence.fetchErrorCode) }}
            </p>
            <ul v-if="row.evidence.citedTitles.length" class="mt-1 space-y-0.5">
              <li
                v-for="title in row.evidence.citedTitles.slice(0, 3)"
                :key="title"
                class="truncate text-muted-foreground"
                :title="title"
              >
                · {{ title }}
              </li>
            </ul>
            <p
              v-if="
                !row.evidence.pageTitle &&
                !row.evidence.fetchErrorCode &&
                !row.evidence.citedTitles.length
              "
              class="text-muted-foreground"
            >
              —
            </p>
          </td>
          <td class="px-4 py-3">
            <div class="flex justify-end gap-1.5">
              <Button
                v-if="isOpen(row.status)"
                size="sm"
                :disabled="busy"
                @click="emit('action', 'approve', row)"
              >
                {{ row.suggestion ? '审核' : '定类' }}
              </Button>
              <Button
                v-if="isOpen(row.status)"
                size="sm"
                variant="outline"
                :disabled="busy"
                @click="emit('action', 'reject', row)"
              >
                驳回
              </Button>
              <Button
                v-if="canRequeue(row.status)"
                size="sm"
                variant="ghost"
                :disabled="busy"
                @click="emit('action', 'requeue', row)"
              >
                重新识别
              </Button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="items.length" class="flex items-center justify-between border-t px-4 py-2.5 text-xs">
      <span class="text-muted-foreground tabular-nums">已加载 {{ items.length }} 个域名</span>
      <p v-if="error" class="text-rose-700" role="alert">{{ error }}</p>
      <Button
        v-if="hasMore"
        variant="outline"
        size="sm"
        :disabled="loading"
        @click="emit('loadMore')"
      >
        <Loader2 v-if="loading" class="animate-spin" />
        加载更多
      </Button>
      <span v-else class="text-muted-foreground">没有更多了</span>
    </div>
  </div>
</template>
