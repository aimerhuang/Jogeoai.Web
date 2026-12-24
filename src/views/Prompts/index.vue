<script setup lang="ts">
import { computed, ref } from 'vue'
import { withoutLegacyQuery } from '@/utils/legacyQuery'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FolderPlus,
  Loader2,
  Plus,
  RefreshCw,
  SquareCheckBig,
  TrendingUp,
} from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { useBrandStore } from '@/stores/brand'
import { tagClass } from '@/components/common/tag'
import { formatDay } from '@/utils/format'
import type { PromptViewWithGroup } from '@/api/prompts'
import EngineAvatars from './components/EngineAvatars.vue'
import GroupDialog from './components/GroupDialog.vue'
import MentionCell from './components/MentionCell.vue'
import PromptDialog from './components/PromptDialog.vue'
import PromptModelsPopover from './components/PromptModelsPopover.vue'
import CreatePromptsDialog from './create/CreatePromptsDialog.vue'
import PromptsFilterBar from './components/PromptsFilterBar.vue'
import TrendCell from './components/TrendCell.vue'
import { domesticReason, domesticReasonLabel } from './domesticEligibility'
import {
  brandedLabel,
  canDisable,
  emptyScopeText,
  localeLabel,
  promptPlatforms,
  UNGROUPED_KEY,
} from './logic'
import { usePromptsPage, type GroupRowModel } from './usePromptsPage'

const brand = useBrandStore()
const route = useRoute()
const router = useRouter()
const page = usePromptsPage()
// 旧链接里的采集渠道参数被忽略：首次进入时从地址栏移除。
const cleanedQuery = withoutLegacyQuery(route.query)
if (cleanedQuery) void router.replace({ query: cleanedQuery })
const { filters, sortDirection, expanded, rows, selecting, selected } = page

const source = <T,>(resource: {
  data: { value: T[] | undefined }
  loading: { value: boolean }
  error: { value: string }
}) => ({
  data: resource.data.value,
  loading: resource.loading.value,
  error: resource.error.value,
})
const metricsPending = computed(() => page.performance.loading.value)
const columnCount = 9

// ---------- 对话框状态 ----------
const promptDialog = ref(false)
const editingPrompt = ref<PromptViewWithGroup | null>(null)
const defaultGroupId = ref<string | null>(null)
const groupDialog = ref(false)
const editingGroup = ref<GroupRowModel | null>(null)
const archiveTarget = ref<PromptViewWithGroup | null>(null)
const archiveBusy = ref(false)
const bulkConfirm = ref<'archive' | null>(null)

// 新增走「新增监测问题」弹窗；从分组行进入时以分组名预填核心词。
// 提问页唯一的可写判断在 usePromptsPage（owner / admin / member）；viewer 与系统管理员只读视角都不可写。
const canWrite = page.canWrite
// 行内选择模型：可写角色，且品牌的平台列表已读取成功（读取失败时不允许修改，PRD R1.7）。
const canEditScope = computed(
  () =>
    canWrite.value &&
    !page.platforms.loading.value &&
    !page.platforms.error.value &&
    page.scopeTargets.value.length > 0,
)
const createDialog = ref(false)
const createKeyword = ref<string | null>(null)
const createGroups = computed(() =>
  (page.groups.data.value?.items ?? []).map((group) => ({ groupId: group.groupId, name: group.name })),
)
function openCreatePrompt(groupId: string | null = null) {
  if (!canWrite.value) return
  createKeyword.value = groupId ? (createGroups.value.find((group) => group.groupId === groupId)?.name ?? null) : null
  createDialog.value = true
}
function openEditPrompt(prompt: PromptViewWithGroup) {
  if (!canWrite.value) return
  editingPrompt.value = prompt
  defaultGroupId.value = prompt.groupId ?? null
  promptDialog.value = true
}
async function savePrompt(data: Parameters<typeof page.savePrompt>[0]) {
  if (await page.savePrompt(data, editingPrompt.value)) promptDialog.value = false
}
function openGroupDialog(group: GroupRowModel | null) {
  if (!canWrite.value) return
  editingGroup.value = group
  groupDialog.value = true
}
async function saveGroup(name: string) {
  if (await page.saveGroup(name, editingGroup.value)) groupDialog.value = false
}
async function confirmArchive() {
  if (!archiveTarget.value) return
  archiveBusy.value = true
  const done = await page.archivePrompt(archiveTarget.value)
  archiveBusy.value = false
  if (done) archiveTarget.value = null
}
async function confirmBulkArchive() {
  await page.bulkArchive()
  bulkConfirm.value = null
}
function groupSelectionState(row: GroupRowModel): boolean | 'indeterminate' {
  if (!row.prompts.length) return false
  const count = row.prompts.filter((item) => selected.value.has(item.promptId)).length
  return count === 0 ? false : count === row.prompts.length ? true : 'indeterminate'
}
const groupOptions = computed(() => rows.value.filter((row) => row.groupId))
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <!-- 页头：筛选。品牌名在侧栏切换器里，页面标题在顶栏，这里不重复。 -->
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div class="ml-auto">
        <PromptsFilterBar
          v-model:filters="filters"
          :tags="source(page.tags)"
          :engines="source(page.reportEngines)"
        />
      </div>
    </div>

    <div
      v-if="page.groups.error.value || page.summary.error.value"
      class="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
      role="alert"
    >
      <span>{{ page.groups.error.value || page.summary.error.value }}</span>
      <Button variant="outline" size="sm" @click="page.reload">重试</Button>
    </div>
    <p
      v-if="page.performance.error.value"
      class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-700"
      role="status"
    >
      提及率暂不可用：{{ page.performance.error.value }}
    </p>
    <p
      v-else-if="page.performance.data.value?.previousError"
      class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-700"
      role="status"
    >
      上一周期数据加载失败，趋势暂不显示：{{ page.performance.data.value?.previousError }}
    </p>
    <p
      v-if="page.monitoringNotice.value"
      class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-700"
      role="status"
    >
      {{ page.monitoringNotice.value }}
    </p>

    <section class="rounded-xl border bg-card">
      <!-- 工具栏 -->
      <div class="flex flex-wrap items-center gap-3 px-5 py-4">
        <h3 class="text-base font-semibold">
          分组数量
          <span class="tabular-nums">({{ page.groupCount.value ?? '—' }})</span>
        </h3>
        <span class="text-sm text-muted-foreground tabular-nums">
          已启用提问 ({{ page.enabledCount.value ?? '—' }}/{{ page.totalCount.value ?? '—' }})
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="刷新"
          :disabled="page.groups.loading.value"
          @click="page.reload"
        >
          <RefreshCw :class="{ 'animate-spin': page.groups.loading.value }" />
        </Button>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <Button :disabled="!brand.currentBrandId || !canWrite" @click="openCreatePrompt()">
            <Plus />
            创建提问
          </Button>
          <Button
            variant="outline"
            :disabled="!brand.currentBrandId || !canWrite"
            @click="openGroupDialog(null)"
          >
            <FolderPlus />
            新建分组
          </Button>
          <!-- 批量模式里只有写操作：没有写权限时禁用，批量操作条也就不会出现。 -->
          <Button
            variant="outline"
            :class="selecting && 'border-primary/40 text-primary'"
            :aria-pressed="selecting"
            :disabled="!canWrite && !selecting"
            @click="page.toggleSelecting"
          >
            <SquareCheckBig />
            {{ selecting ? '退出批量' : '批量选择' }}
          </Button>
        </div>
      </div>

      <!-- 批量操作条 -->
      <div
        v-if="selecting"
        class="flex flex-wrap items-center gap-2 border-y bg-primary/[0.03] px-5 py-2.5 text-sm"
      >
        <span class="tabular-nums">已选 {{ selected.size }} 条</span>
        <Button
          size="sm"
          variant="outline"
          :disabled="!selected.size || page.saving.value"
          @click="page.bulkEnable(true)"
        >
          启用
        </Button>
        <Button
          size="sm"
          variant="outline"
          :disabled="!selected.size || page.saving.value"
          @click="page.bulkEnable(false)"
        >
          停用
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button size="sm" variant="outline" :disabled="!selected.size || page.saving.value">
              移动到分组
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem @select="page.bulkMove(null)">未分组</DropdownMenuItem>
            <DropdownMenuSeparator v-if="groupOptions.length" />
            <DropdownMenuItem
              v-for="row in groupOptions"
              :key="row.key"
              @select="page.bulkMove(row.groupId)"
            >
              {{ row.name }}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="sm"
          variant="destructive"
          :disabled="!selected.size || page.saving.value"
          @click="bulkConfirm = 'archive'"
        >
          删除
        </Button>
        <Loader2 v-if="page.saving.value" class="size-4 animate-spin text-muted-foreground" />
      </div>

      <!-- 表格 -->
      <div class="overflow-x-auto">
        <table class="w-full min-w-[960px] text-sm">
          <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
            <tr>
              <th scope="col" class="w-12 px-3 py-3" />
              <th scope="col" class="px-3 py-3 text-left font-medium">分组</th>
              <th scope="col" class="w-32 px-3 py-3 text-center font-medium">
                <Tooltip>
                  <TooltipTrigger as-child>
                    <span class="cursor-help underline decoration-dotted underline-offset-4"
                      >提问监测平台</span
                    >
                  </TooltipTrigger>
                  <TooltipContent>{{
                    canWrite
                      ? '每条提问实际监测的 AI 平台；点击头像可单独调整，新增的平台会立即补采一次'
                      : '每条提问实际监测的 AI 平台'
                  }}</TooltipContent>
                </Tooltip>
              </th>
              <th scope="col" class="w-20 px-3 py-3 text-center font-medium">
                <Tooltip>
                  <TooltipTrigger as-child>
                    <span class="cursor-help underline decoration-dotted underline-offset-4"
                      >排名</span
                    >
                  </TooltipTrigger>
                  <TooltipContent>按提问的平均排名即将上线</TooltipContent>
                </Tooltip>
              </th>
              <th scope="col" class="w-28 px-3 py-3 text-center font-medium">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded hover:text-foreground"
                  :aria-label="
                    sortDirection === 'desc'
                      ? '提及率降序，点击切换为升序'
                      : '提及率升序，点击切换为降序'
                  "
                  @click="sortDirection = sortDirection === 'desc' ? 'asc' : 'desc'"
                >
                  提及率
                  <component
                    :is="sortDirection === 'desc' ? ArrowDownWideNarrow : ArrowUpNarrowWide"
                    class="size-3.5"
                  />
                </button>
              </th>
              <th scope="col" class="w-28 px-3 py-3 text-center font-medium">
                <Tooltip>
                  <TooltipTrigger as-child>
                    <span class="cursor-help underline decoration-dotted underline-offset-4"
                      >趋势</span
                    >
                  </TooltipTrigger>
                  <TooltipContent>提及率较上一等长周期的变化（百分点）</TooltipContent>
                </Tooltip>
              </th>
              <th scope="col" class="w-24 px-3 py-3 text-center font-medium">启用状态</th>
              <th scope="col" class="w-28 px-3 py-3 text-center font-medium">创建</th>
              <th scope="col" class="w-20 px-3 py-3 text-right font-medium">操作</th>
            </tr>
          </thead>

          <tbody v-if="page.groups.loading.value && !rows.length">
            <tr v-for="n in 3" :key="n">
              <td :colspan="columnCount" class="px-5 py-3"><Skeleton class="h-8 w-full" /></td>
            </tr>
          </tbody>
          <tbody v-else-if="!rows.length">
            <tr>
              <td
                :colspan="columnCount"
                class="px-5 py-14 text-center text-sm text-muted-foreground"
              >
                <template v-if="page.groups.error.value">加载失败，请点击上方「重试」。</template>
                <template v-else-if="page.hasFilters.value">没有符合条件的提问。</template>
                <template v-else>
                  还没有监控提问。
                  <button
                    type="button"
                    class="text-primary hover:underline"
                    @click="openCreatePrompt()"
                  >
                    创建第一个提问
                  </button>
                </template>
              </td>
            </tr>
          </tbody>
          <tbody v-else class="divide-y">
            <template v-for="row in rows" :key="row.key">
              <!-- 分组行 -->
              <tr class="bg-card">
                <td class="px-3 py-3 text-center align-middle">
                  <div class="flex items-center justify-center gap-1">
                    <Checkbox
                      v-if="selecting"
                      :model-value="groupSelectionState(row)"
                      :disabled="!row.prompts.length"
                      :aria-label="`选择分组 ${row.name} 的全部提问`"
                      @update:model-value="(checked) => page.selectGroup(row, checked === true)"
                    />
                    <button
                      type="button"
                      class="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      :aria-expanded="expanded.has(row.key)"
                      :aria-label="expanded.has(row.key) ? '收起分组' : '展开分组'"
                      @click="page.toggleGroup(row.key)"
                    >
                      <component
                        :is="expanded.has(row.key) ? ChevronDown : ChevronRight"
                        class="size-4"
                      />
                    </button>
                  </div>
                </td>
                <td class="px-3 py-3">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-semibold">{{ row.name }}</span>
                    <Badge variant="secondary" class="bg-primary-soft text-primary tabular-nums">
                      {{ row.promptCount }} 个用户提问
                    </Badge>
                    <RouterLink
                      v-if="row.groupId"
                      :to="{ path: '/insights', query: { group: row.groupId } }"
                      class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <TrendingUp class="size-3.5" />
                      可见度分析
                    </RouterLink>
                  </div>
                  <p class="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    <template v-if="row.key === UNGROUPED_KEY">未归入任何分组的提问</template>
                    <template v-else
                      >{{ row.enabledCount }} 条启用 · 共 {{ row.promptCount }} 条</template
                    >
                  </p>
                </td>
                <td class="px-3 py-3 text-center text-muted-foreground">--</td>
                <td class="px-3 py-3 text-center text-muted-foreground">-</td>
                <td class="px-3 py-3 text-center">
                  <MentionCell
                    :rate="row.mention.rate"
                    :pending="metricsPending || (!row.complete && !row.state.error)"
                    emphasis
                    hint="该周期内没有合格回答"
                  />
                </td>
                <td class="px-3 py-3 text-center">
                  <TrendCell
                    :delta="row.delta"
                    :pending="metricsPending || (!row.complete && !row.state.error)"
                  />
                </td>
                <td class="px-3 py-3 text-center font-semibold text-primary tabular-nums">
                  {{ row.enabledCount }}/{{ row.promptCount }}
                </td>
                <td class="px-3 py-3 text-center text-xs text-muted-foreground tabular-nums">
                  {{ row.createdAt ? formatDay(row.createdAt) : '—' }}
                </td>
                <td class="px-3 py-3">
                  <div class="flex items-center justify-end gap-0.5">
                    <Button
                      v-if="canWrite"
                      variant="ghost"
                      size="icon-sm"
                      :aria-label="`在 ${row.name} 中创建提问`"
                      @click="openCreatePrompt(row.groupId)"
                    >
                      <Plus />
                    </Button>
                    <DropdownMenu v-if="row.groupId && canWrite">
                      <DropdownMenuTrigger as-child>
                        <Button variant="ghost" size="icon-sm" aria-label="分组操作"
                          ><Ellipsis
                        /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem @select="openGroupDialog(row)"
                          >重命名分组</DropdownMenuItem
                        >
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </td>
              </tr>

              <!-- 提问行 -->
              <template v-if="expanded.has(row.key)">
                <tr v-if="row.state.loading && !row.prompts.length">
                  <td
                    :colspan="columnCount"
                    class="bg-muted/20 px-5 py-3 text-xs text-muted-foreground"
                  >
                    <Loader2 class="mr-1 inline size-3 animate-spin" />正在加载提问…
                  </td>
                </tr>
                <tr v-else-if="row.state.error && !row.prompts.length">
                  <td :colspan="columnCount" class="bg-muted/20 px-5 py-3 text-xs text-rose-700">
                    {{ row.state.error }}
                    <button
                      type="button"
                      class="ml-2 text-primary hover:underline"
                      @click="page.loadGroupPrompts(row.groupId)"
                    >
                      重试
                    </button>
                  </td>
                </tr>
                <tr v-else-if="!row.prompts.length">
                  <td
                    :colspan="columnCount"
                    class="bg-muted/20 px-5 py-3 text-xs text-muted-foreground"
                  >
                    该分组暂无符合条件的提问
                  </td>
                </tr>
                <tr
                  v-for="(prompt, index) in row.prompts"
                  :key="prompt.promptId"
                  class="bg-muted/20 hover:bg-muted/40"
                >
                  <td class="px-3 py-3 text-center text-xs text-muted-foreground tabular-nums">
                    <Checkbox
                      v-if="selecting"
                      :model-value="selected.has(prompt.promptId)"
                      :aria-label="`选择提问 ${prompt.content}`"
                      @update:model-value="
                        (checked) => page.toggleSelected(prompt.promptId, checked === true)
                      "
                    />
                    <template v-else>{{ index + 1 }}</template>
                  </td>
                  <td class="max-w-0 px-3 py-3">
                    <p class="truncate" :title="prompt.content">{{ prompt.content }}</p>
                    <div
                      class="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
                    >
                      <span
                        class="rounded-sm px-1.5 py-px font-medium"
                        :class="
                          prompt.brandedStatus === 'branded'
                            ? 'bg-rose-50 text-rose-700'
                            : prompt.brandedStatus === 'unbranded'
                              ? 'bg-muted text-foreground/70'
                              : 'bg-amber-50 text-amber-700'
                        "
                      >
                        {{ brandedLabel(prompt.brandedStatus) }}
                      </span>
                      <span>{{ localeLabel(prompt.locale) }}</span>
                      <Tooltip v-if="domesticReason(prompt.domesticEligibility)">
                        <TooltipTrigger as-child>
                          <span
                            :class="tagClass('warn')"
                            tabindex="0"
                            :aria-label="`国内平台不采集：${domesticReasonLabel(domesticReason(prompt.domesticEligibility))}`"
                            >国内平台不采集</span
                          >
                        </TooltipTrigger>
                        <TooltipContent>{{
                          domesticReasonLabel(domesticReason(prompt.domesticEligibility))
                        }}</TooltipContent>
                      </Tooltip>
                      <span
                        v-for="tag in prompt.tags"
                        :key="tag.tagId"
                        class="rounded-sm border px-1.5 py-px"
                      >
                        {{ tag.name }}
                      </span>
                    </div>
                  </td>
                  <td class="px-3 py-3 text-center">
                    <PromptModelsPopover
                      v-if="prompt.enabled && canEditScope"
                      :prompt="prompt"
                      :targets="page.scopeTargets.value"
                      @save="(patch) => page.savePromptScope(prompt, patch)"
                    />
                    <template v-else-if="prompt.enabled">
                      <EngineAvatars
                        v-if="promptPlatforms(prompt, page.scopeTargets.value).length"
                        :platforms="promptPlatforms(prompt, page.scopeTargets.value)"
                      />
                      <span
                        v-else-if="prompt.targetScope === 'custom'"
                        class="text-xs text-amber-700"
                        :title="emptyScopeText(prompt).title"
                        >{{ emptyScopeText(prompt).label }}</span
                      >
                    </template>
                    <span v-else class="text-xs text-muted-foreground">已停用</span>
                  </td>
                  <td class="px-3 py-3 text-center text-muted-foreground">-</td>
                  <td class="px-3 py-3 text-center">
                    <MentionCell
                      :rate="page.promptRate(prompt.promptId)"
                      :pending="metricsPending"
                      hint="该周期内没有合格回答"
                    />
                  </td>
                  <td class="px-3 py-3 text-center">
                    <TrendCell
                      :delta="page.promptDelta(prompt.promptId)"
                      :pending="metricsPending"
                    />
                  </td>
                  <td class="px-3 py-3 text-center">
                    <Switch
                      :model-value="prompt.enabled"
                      :disabled="
                        !canWrite ||
                        page.saving.value ||
                        (prompt.enabled && !canDisable(prompt, page.enabledCount.value))
                      "
                      :aria-label="prompt.enabled ? '停用该提问' : '启用该提问'"
                      @update:model-value="(checked) => page.toggleEnabled(prompt, checked)"
                    />
                  </td>
                  <td class="px-3 py-3 text-center text-xs text-muted-foreground tabular-nums">
                    {{ formatDay(prompt.createdAt) }}
                  </td>
                  <td class="px-3 py-3">
                    <div class="flex items-center justify-end">
                      <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                          <Button variant="ghost" size="icon-sm" aria-label="提问操作"
                            ><Ellipsis
                          /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" class="w-44">
                          <!-- 没有写权限时菜单里只剩只读的「查看回答记录」。 -->
                          <DropdownMenuItem v-if="canWrite" @select="openEditPrompt(prompt)"
                            >编辑提问</DropdownMenuItem
                          >
                          <DropdownMenuItem as-child>
                            <RouterLink
                              :to="{ path: '/model-answer', query: { range: filters.preset, promptId: prompt.promptId, parentSnapshotToken: page.performance.data.value?.snapshotToken } }"
                            >
                              查看回答记录
                            </RouterLink>
                          </DropdownMenuItem>
                          <DropdownMenuSub v-if="canWrite">
                            <DropdownMenuSubTrigger>移动到分组</DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                              <DropdownMenuLabel class="text-xs text-muted-foreground"
                                >目标分组</DropdownMenuLabel
                              >
                              <DropdownMenuItem
                                :disabled="!prompt.groupId"
                                @select="page.movePrompt(prompt, null)"
                              >
                                未分组
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                v-for="target in groupOptions"
                                :key="target.key"
                                :disabled="target.groupId === prompt.groupId"
                                @select="page.movePrompt(prompt, target.groupId)"
                              >
                                {{ target.name }}
                              </DropdownMenuItem>
                            </DropdownMenuSubContent>
                          </DropdownMenuSub>
                          <template v-if="canWrite">
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              class="text-destructive focus:text-destructive"
                              @select="archiveTarget = prompt"
                            >
                              删除提问
                            </DropdownMenuItem>
                          </template>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>
                </tr>
                <tr v-if="row.state.nextCursor || (row.state.error && row.prompts.length)">
                  <td :colspan="columnCount" class="bg-muted/20 px-5 py-2 text-xs">
                    <span v-if="row.state.error" class="mr-2 text-rose-700">{{
                      row.state.error
                    }}</span>
                    <button
                      type="button"
                      class="text-primary hover:underline disabled:opacity-60"
                      :disabled="row.state.loading"
                      @click="page.loadGroupPrompts(row.groupId, !row.state.error)"
                    >
                      {{
                        row.state.loading ? '加载中…' : row.state.error ? '重试' : '加载更多提问'
                      }}
                    </button>
                  </td>
                </tr>
              </template>
            </template>
          </tbody>
        </table>
      </div>
    </section>

    <PromptDialog
      v-model:open="promptDialog"
      :prompt="editingPrompt"
      :default-group-id="defaultGroupId"
      :groups="rows"
      :tags="page.tags.data.value ?? []"
      :saving="page.saving.value"
      :enabled-count="page.enabledCount.value"
      :site-id="brand.currentBrandId"
      @save="savePrompt"
    />
    <CreatePromptsDialog
      v-model:open="createDialog"
      :brand="brand.currentBrand"
      :groups="createGroups"
      :tags="page.tags.data.value ?? []"
      :initial-keyword="createKeyword"
      @created="page.reload()"
    />
    <GroupDialog
      v-model:open="groupDialog"
      :group="editingGroup"
      :saving="page.saving.value"
      @save="saveGroup"
    />
    <ConfirmDialog
      :open="!!archiveTarget"
      title="确认删除提问"
      :description="`删除后该提问不再参与后续监控，历史回答与积分记录仍会保留。\n\n${archiveTarget?.content ?? ''}`"
      confirm-text="删除"
      destructive
      :busy="archiveBusy"
      @update:open="(open) => !open && (archiveTarget = null)"
      @confirm="confirmArchive"
    />
    <ConfirmDialog
      :open="bulkConfirm === 'archive'"
      title="确认批量删除"
      :description="`将删除已选的 ${selected.size} 条提问，历史回答与积分记录仍会保留。`"
      confirm-text="删除"
      destructive
      :busy="page.saving.value"
      @update:open="(open) => !open && (bulkConfirm = null)"
      @confirm="confirmBulkArchive"
    />
  </div>
</template>
