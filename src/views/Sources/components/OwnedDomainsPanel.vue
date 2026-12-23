<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  Check,
  Earth,
  FileText,
  Loader2,
  MousePointerClick,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-vue-next'
import type { OwnedDomain } from '@/api/sources'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import SiteIcon from '@/components/common/SiteIcon.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDay, formatNumber } from '@/utils/format'
import {
  DEFAULT_DOMAIN_PAGE_SIZE,
  DOMAIN_PAGE_SIZES,
  domainErrorText,
  filterDomains,
  isConfigConflict,
  NOTE_MAX_LENGTH,
  noteError,
  paginate,
} from '../domainLogic'
import { useOwnedDomains } from '../useOwnedDomains'
import AddDomainDialog from './AddDomainDialog.vue'

/**
 * 「自有域名」标签页：品牌配置里的主域名与附加域名（与品牌设置同一份数据），统计卡、搜索、前端分页、
 * 备注行内编辑、添加与删除附加域名。主域名只能改备注，域名本身在团队管理 · 品牌管理中修改。
 */
const props = defineProps<{
  siteId: string
  contextKey: () => string
  canWrite: boolean
}>()

const state = useOwnedDomains({ contextKey: props.contextKey, siteId: () => props.siteId })
const data = state.data

// ---------- 搜索与分页 ----------
const search = ref('')
const page = ref(0)
const pageSize = ref<number>(DEFAULT_DOMAIN_PAGE_SIZE)
const pageSizeModel = computed({
  get: () => String(pageSize.value),
  set: (value: string) => {
    pageSize.value = Number(value) || DEFAULT_DOMAIN_PAGE_SIZE
    page.value = 0
  },
})
watch(search, () => {
  page.value = 0
})
const filtered = computed(() => filterDomains(data.value?.items ?? [], search.value))
const slice = computed(() => paginate(filtered.value, page.value, pageSize.value))
const existing = computed(() => (data.value?.items ?? []).map((item) => item.domain))

// ---------- 添加 ----------
const addOpen = ref(false)
async function submitAdd(domain: string, note: string) {
  try {
    await state.add(domain, note)
    toast.success('已添加自有域名，统计将在重新分析后更新')
  } catch (failure) {
    // 版本冲突：列表已重新读取，弹窗保留输入，提示后可直接再次提交。
    if (isConfigConflict(failure)) toast.error(domainErrorText(failure))
    throw failure
  }
}

// ---------- 备注 ----------
const editing = ref<string | null>(null)
const noteDraft = ref('')
const savingNote = ref(false)
const noteMessage = computed(() => noteError(noteDraft.value))
function startEdit(item: OwnedDomain) {
  editing.value = item.domain
  noteDraft.value = item.note ?? ''
}
function cancelEdit() {
  if (savingNote.value) return
  editing.value = null
  noteDraft.value = ''
}
async function saveNote(item: OwnedDomain) {
  if (savingNote.value || noteMessage.value) return
  if ((item.note ?? '') === noteDraft.value.trim()) {
    cancelEdit()
    return
  }
  savingNote.value = true
  try {
    await state.setNote(item.domain, noteDraft.value)
    editing.value = null
    toast.success('备注已保存')
  } catch (failure) {
    toast.error(domainErrorText(failure))
  } finally {
    savingNote.value = false
  }
}

// ---------- 删除 ----------
const removeTarget = ref<OwnedDomain | null>(null)
const removing = ref(false)
const removeOpen = computed({
  get: () => !!removeTarget.value,
  set: (value) => {
    if (!value && !removing.value) removeTarget.value = null
  },
})
async function confirmRemove() {
  const target = removeTarget.value
  if (!target || removing.value) return
  removing.value = true
  try {
    await state.remove(target.domain)
    toast.success(`已删除 ${target.domain}`)
    removeTarget.value = null
  } catch (failure) {
    toast.error(domainErrorText(failure))
    if (isConfigConflict(failure)) removeTarget.value = null
  } finally {
    removing.value = false
  }
}

const summaryCards = computed(() => {
  const summary = data.value?.summary
  return [
    { key: 'domains', label: '自有域名数量', value: summary?.domainCount, unit: '个', icon: Earth },
    {
      key: 'sources',
      label: '被引文章数量',
      value: summary?.citedSourceCount,
      unit: '篇',
      icon: FileText,
    },
    {
      key: 'citations',
      label: '被引用次数',
      value: summary?.citationCount,
      unit: '次',
      icon: MousePointerClick,
    },
  ]
})
</script>

<template>
  <div class="rounded-xl border bg-card">
    <!-- 标题行 -->
    <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <div class="min-w-60 flex-1 space-y-0.5">
        <h2 class="text-base font-semibold whitespace-nowrap">自有域名</h2>
        <p class="text-xs text-muted-foreground">
          域名命中的引用文章会自动归入信源<template v-if="data?.includeSubdomains"
            >（子域名也计为自有）</template
          >；与品牌设置中的主域名、附加域名是同一份配置。
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="刷新"
          title="刷新"
          :disabled="state.loading.value"
          @click="state.reload"
        >
          <RefreshCw :class="state.loading.value ? 'animate-spin' : ''" />
        </Button>
        <label
          class="flex h-8 w-56 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs focus-within:border-primary/40"
        >
          <Search class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            v-model="search"
            type="search"
            maxlength="100"
            placeholder="搜索域名或备注"
            class="w-full min-w-0 bg-transparent outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            aria-label="搜索域名或备注"
          />
          <button
            v-if="search"
            type="button"
            class="text-muted-foreground hover:text-foreground"
            aria-label="清除搜索"
            @click="search = ''"
          >
            <X class="size-3" />
          </button>
        </label>
        <Button v-if="canWrite" class="rounded-full px-4" :disabled="!data" @click="addOpen = true">
          <Plus />
          添加域名
        </Button>
      </div>
    </div>

    <div v-if="!data && state.loading.value" class="space-y-3 p-4" aria-busy="true">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Skeleton v-for="n in 3" :key="n" class="h-16 rounded-lg" />
      </div>
      <Skeleton v-for="n in 3" :key="`row-${n}`" class="h-14 w-full rounded-lg" />
    </div>

    <div
      v-else-if="!data && state.error.value"
      class="m-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-8 text-center text-sm text-rose-700"
      role="alert"
    >
      <p>自有域名加载失败：{{ state.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="state.reload">重试</Button>
    </div>

    <template v-else-if="data">
      <!-- 刷新失败时保留上次的数据，并提示当前显示的不是最新结果。 -->
      <p
        v-if="state.error.value"
        class="flex flex-wrap items-center gap-2 border-b bg-rose-50 px-4 py-2 text-xs text-rose-700"
        role="alert"
      >
        刷新失败：{{ state.error.value }}（以下为上次加载的数据）
        <Button variant="outline" size="sm" class="ml-auto" @click="state.reload">重试</Button>
      </p>
      <p
        v-if="data.analysisPending"
        class="flex items-center gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-800"
        role="status"
      >
        <Loader2 class="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
        统计更新中：新的域名设置正在重新分析，概览、可见度分析中的「自有引用」统计稍后更新。
      </p>

      <!-- 统计卡 -->
      <div class="grid grid-cols-1 border-b sm:grid-cols-3">
        <div
          v-for="(card, index) in summaryCards"
          :key="card.key"
          class="flex items-center gap-3 px-4 py-4"
          :class="index ? 'border-t sm:border-t-0 sm:border-l' : ''"
        >
          <span
            class="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
            aria-hidden="true"
          >
            <component :is="card.icon" class="size-5" />
          </span>
          <div class="min-w-0">
            <p class="text-xs text-muted-foreground">{{ card.label }}</p>
            <p class="flex items-baseline gap-1">
              <span class="text-xl font-semibold tabular-nums">{{ formatNumber(card.value) }}</span>
              <span class="text-xs text-muted-foreground">{{ card.unit }}</span>
            </p>
          </div>
        </div>
      </div>

      <div
        v-if="!data.items.length"
        class="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground"
      >
        <p>还没有自有域名</p>
        <Button v-if="canWrite" size="sm" class="rounded-full px-4" @click="addOpen = true">
          <Plus />
          添加域名
        </Button>
      </div>
      <div
        v-else-if="!filtered.length"
        class="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground"
      >
        <p>没有匹配「{{ search.trim() }}」的域名</p>
        <Button variant="outline" size="sm" @click="search = ''">清除搜索</Button>
      </div>

      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[760px] text-left text-sm" :aria-busy="state.loading.value">
            <thead class="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th class="h-9 px-4 font-medium">域名</th>
                <th class="h-9 px-3 font-medium">被引文章</th>
                <th class="h-9 px-3 font-medium">被引用次数</th>
                <th class="h-9 px-3 font-medium">首次发现</th>
                <th class="h-9 px-3 font-medium">最近发现</th>
                <th class="h-9 px-4 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody class="divide-y">
              <tr
                v-for="item in slice.rows"
                :key="item.domain"
                class="align-middle hover:bg-muted/30"
              >
                <td class="px-4 py-3">
                  <div class="flex items-center gap-3">
                    <SiteIcon :domain="item.domain" class="size-8 rounded-lg text-xs" />
                    <div class="min-w-0 flex-1 space-y-1">
                      <p class="flex flex-wrap items-center gap-2">
                        <span class="font-medium break-all">{{ item.domain }}</span>
                        <span v-if="item.kind === 'primary'" :class="tagClass('neutral')"
                          >主域名</span
                        >
                      </p>
                      <form
                        v-if="editing === item.domain"
                        class="flex items-center gap-1"
                        @submit.prevent="saveNote(item)"
                      >
                        <input
                          v-model="noteDraft"
                          type="text"
                          :maxlength="NOTE_MAX_LENGTH * 2"
                          placeholder="添加备注"
                          class="h-7 w-56 rounded-lg border bg-card px-2 text-xs outline-none focus:border-primary/40"
                          :aria-invalid="!!noteMessage"
                          aria-label="备注"
                          autofocus
                          @keydown.esc.prevent="cancelEdit"
                        />
                        <Button
                          type="submit"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="保存备注"
                          :disabled="savingNote || !!noteMessage"
                        >
                          <Loader2 v-if="savingNote" class="animate-spin" />
                          <Check v-else />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="取消编辑"
                          :disabled="savingNote"
                          @click="cancelEdit"
                        >
                          <X />
                        </Button>
                        <span v-if="noteMessage" class="text-xs text-rose-700">{{
                          noteMessage
                        }}</span>
                      </form>
                      <p v-else class="flex items-center gap-1 text-xs text-muted-foreground">
                        <span class="min-w-0 break-words">{{
                          item.note || (canWrite ? '' : '—')
                        }}</span>
                        <button
                          v-if="canWrite"
                          type="button"
                          class="inline-flex items-center gap-0.5 rounded hover:text-primary focus-visible:text-primary focus-visible:outline-none"
                          :aria-label="`编辑 ${item.domain} 的备注`"
                          @click="startEdit(item)"
                        >
                          <Pencil class="size-3" aria-hidden="true" />
                          <span v-if="!item.note">添加备注</span>
                        </button>
                      </p>
                    </div>
                  </div>
                </td>
                <td class="px-3 py-3 whitespace-nowrap tabular-nums">
                  {{ formatNumber(item.citedSourceCount) }} 篇
                </td>
                <td
                  class="px-3 py-3 font-medium whitespace-nowrap tabular-nums"
                  :class="Number(item.citationCount) ? '' : 'text-muted-foreground'"
                >
                  {{ formatNumber(item.citationCount) }} 次
                </td>
                <td
                  class="px-3 py-3 whitespace-nowrap tabular-nums"
                  :class="item.firstSeenAt ? '' : 'text-muted-foreground'"
                >
                  {{ formatDay(item.firstSeenAt) }}
                </td>
                <td
                  class="px-3 py-3 whitespace-nowrap tabular-nums"
                  :class="item.lastSeenAt ? '' : 'text-muted-foreground'"
                >
                  {{ formatDay(item.lastSeenAt) }}
                </td>
                <td class="px-4 py-3 text-right">
                  <Button
                    v-if="canWrite && item.kind === 'additional'"
                    variant="ghost"
                    size="icon-sm"
                    :aria-label="`删除 ${item.domain}`"
                    title="删除"
                    @click="removeTarget = item"
                  >
                    <Trash2 />
                  </Button>
                  <RouterLink
                    v-else-if="item.kind === 'primary'"
                    :to="{ name: 'TeamBrandDetail', params: { siteId } }"
                    class="text-xs text-muted-foreground hover:text-primary hover:underline"
                  >
                    在团队管理 · 品牌管理中修改
                  </RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <footer
          class="flex flex-wrap items-center gap-3 border-t px-4 py-3 text-xs text-muted-foreground"
        >
          <span class="tabular-nums">显示 {{ slice.from }}–{{ slice.to }} / {{ slice.total }}</span>
          <div class="ml-auto flex items-center gap-2">
            <Select v-model="pageSizeModel">
              <SelectTrigger size="sm" class="w-24" aria-label="每页条数"
                ><SelectValue
              /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="size in DOMAIN_PAGE_SIZES" :key="size" :value="String(size)">
                  {{ size }} / 页
                </SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              :disabled="slice.page === 0"
              @click="page = slice.page - 1"
            >
              上一页
            </Button>
            <span class="tabular-nums">{{ slice.page + 1 }} / {{ slice.pages }}</span>
            <Button
              variant="outline"
              size="sm"
              :disabled="slice.page >= slice.pages - 1"
              @click="page = slice.page + 1"
            >
              下一页
            </Button>
          </div>
        </footer>
      </template>
    </template>

    <AddDomainDialog
      v-if="canWrite"
      v-model:open="addOpen"
      :existing="existing"
      :submit="submitAdd"
    />
    <ConfirmDialog
      v-model:open="removeOpen"
      :title="`删除附加域名 ${removeTarget?.domain ?? ''}？`"
      description="删除后，该域名下的链接不再计入「自有域名」，概览、可见度分析中的自有引用统计会在重新分析后更新。已登记的信源和文章不会被删除。"
      confirm-text="删除"
      destructive
      :busy="removing"
      @confirm="confirmRemove"
    />
  </div>
</template>
