<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { RotateCw } from 'lucide-vue-next'
import { brandApi } from '@/api/brand'
import type {
  BrandKnowledgeDimension,
  BrandKnowledgeItem,
  BrandKnowledgeItemWrite,
} from '@/api/knowledgeItems'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { usePageScope } from '@/composables/usePageScope'
import { useBrandStore } from '@/stores/brand'
import { useUserStore } from '@/stores/user'
import BoardHeader from './components/BoardHeader.vue'
import DimensionFilter from './components/DimensionFilter.vue'
import EmptyState from './components/EmptyState.vue'
import ExtractDialog from './components/ExtractDialog.vue'
import KnowledgeItemCard from './components/KnowledgeItemCard.vue'
import KnowledgeItemDialog from './components/KnowledgeItemDialog.vue'
import {
  brandIntroImportForm,
  canManageItem,
  canWriteKnowledge,
  dimensionFromQuery,
  dimensionToQuery,
  emptyItemForm,
  errorCodeOf,
  filterItems,
  itemFormFrom,
  knowledgeItemErrorText,
  type KnowledgeItemForm,
} from './logic'
import { extractEntryChip } from './extractLogic'
import { useExtractJob } from './useExtractJob'
import { useKnowledgeItems } from './useKnowledgeItems'

const route = useRoute()
const router = useRouter()
const user = useUserStore()
const brand = useBrandStore()
const scope = usePageScope()

const role = computed(() => user.currentTenant?.role)
const userId = computed(() => user.userInfo?.userId ?? null)
const canWrite = computed(() => canWriteKnowledge(role.value))

const knowledge = useKnowledgeItems(scope)
const board = knowledge.board

// ---------- 维度筛选 ↔ ?dimension= ----------
// 维度是名称键，品牌切换后保留；非法值在首次进入时从 URL 中去掉。
const dimension = ref<BrandKnowledgeDimension | ''>(dimensionFromQuery(route.query))
if (route.query.dimension !== undefined && !dimension.value)
  void router.replace({ query: dimensionToQuery('', route.query) })
watch(
  () => route.query.dimension,
  () => {
    const next = dimensionFromQuery(route.query)
    if (next !== dimension.value) dimension.value = next
  },
)
function selectDimension(value: BrandKnowledgeDimension | '') {
  if (value === dimension.value) return
  dimension.value = value
  void router.replace({ query: dimensionToQuery(value, route.query) })
}

const visibleItems = computed(() => filterItems(knowledge.items.value, dimension.value))
const brandIntroEmpty = computed(() => !!board.value && board.value.counts.brand_intro === 0)
const showBrandImport = computed(
  () => brandIntroEmpty.value && (dimension.value === '' || dimension.value === 'brand_intro'),
)
const storedDescription = computed(
  () => brand.brandList.find((item) => item.siteId === scope.siteId)?.description?.trim() ?? '',
)

function canManage(item: BrandKnowledgeItem) {
  return canWrite.value && canManageItem(role.value, item.createdBy, userId.value)
}

// ---------- 添加 / 编辑 ----------
const dialogOpen = ref(false)
const dialogMode = ref<'add' | 'edit'>('add')
const dialogInitial = ref<KnowledgeItemForm>(emptyItemForm())
const editing = ref<BrandKnowledgeItem | null>(null)

/** 预设：维度（默认取当前筛选维度）或完整的预填表单（「从品牌资料导入」）。 */
function openAdd(preset?: BrandKnowledgeDimension | '' | KnowledgeItemForm) {
  dialogMode.value = 'add'
  editing.value = null
  dialogInitial.value =
    typeof preset === 'object' ? { ...preset } : emptyItemForm(preset || dimension.value)
  dialogOpen.value = true
}
function openEdit(item: BrandKnowledgeItem) {
  dialogMode.value = 'edit'
  editing.value = item
  dialogInitial.value = itemFormFrom(item)
  dialogOpen.value = true
}

async function submitItem(write: BrandKnowledgeItemWrite) {
  try {
    if (dialogMode.value === 'edit' && editing.value) await knowledge.update(editing.value, write)
    else await knowledge.create(write)
    toast.success('已保存')
  } catch (failure) {
    // 版本冲突或条目已删除：composable 已提示并刷新，弹窗里的旧内容无法再保存，直接关闭。
    const code = errorCodeOf(failure)
    if (code === 'KNOWLEDGE_ITEM_STALE' || code === 'KNOWLEDGE_ITEM_NOT_FOUND')
      dialogOpen.value = false
    throw failure
  }
}

// ---------- 从品牌资料导入（品牌介绍为空时，PRD D11） ----------
const importing = ref(false)
async function importFromBrand() {
  if (importing.value) return
  importing.value = true
  let description = storedDescription.value
  try {
    // 品牌列表可能早于最近一次品牌编辑加载，导入前读一次最新详情。
    const detail = await brandApi.get(scope.siteId)
    description = detail.description?.trim() ?? ''
  } catch {
    // 读取失败时退回品牌列表中的介绍。
  } finally {
    importing.value = false
  }
  if (!description) {
    toast.error('品牌资料中还没有填写品牌介绍。')
    return
  }
  openAdd(brandIntroImportForm(description))
}

// ---------- 从网址识别 ----------
// 进入页面先恢复当前任务（viewer 无写权限，不恢复也不显示入口）；保存成功或因上限失败后刷新列表。
const extract = useExtractJob(scope, {
  resume: canWrite.value,
  onSaved: () => void knowledge.refresh(),
  onBoardStale: () => void knowledge.refresh(),
})
const extractOpen = ref(false)
const extractChip = computed(() =>
  canWrite.value ? extractEntryChip(extract.job.value, extract.now.value) : null,
)
function openExtract() {
  extractOpen.value = true
}

// ---------- 删除 ----------
const pendingDelete = ref<BrandKnowledgeItem | null>(null)
const deleting = ref(false)
const deleteOpen = computed({
  get: () => !!pendingDelete.value,
  set: (value: boolean) => {
    if (!value && !deleting.value) pendingDelete.value = null
  },
})
async function confirmDelete() {
  const item = pendingDelete.value
  if (!item || deleting.value) return
  deleting.value = true
  try {
    await knowledge.remove(item)
  } catch (failure) {
    const code = errorCodeOf(failure)
    // 版本冲突 / 已删除已由 composable 提示并刷新。
    if (code !== 'KNOWLEDGE_ITEM_STALE' && code !== 'KNOWLEDGE_ITEM_NOT_FOUND')
      toast.error(knowledgeItemErrorText(failure))
  } finally {
    deleting.value = false
    pendingDelete.value = null
  }
}
</script>

<template>
  <div class="mx-auto flex max-w-[1400px] flex-col gap-4">
    <p
      v-if="!scope.siteId"
      class="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground"
    >
      请先在左侧选择一个品牌；没有品牌时请先创建品牌，再维护品牌知识。
    </p>

    <section v-else class="rounded-xl border bg-card" aria-label="品牌知识库">
      <BoardHeader
        :total="board ? board.total : null"
        :limit="board ? board.limit : null"
        :can-write="canWrite"
        :full="knowledge.full.value"
        :disabled="!board"
        :extract-chip="extractChip"
        @add="openAdd()"
        @extract="openExtract"
        @resume-extract="openExtract"
      />

      <div class="border-b px-5 pb-4">
        <DimensionFilter
          :model-value="dimension"
          :counts="board ? board.counts : null"
          :total="board ? board.total : null"
          @update:model-value="selectDimension"
        />
      </div>

      <div v-if="knowledge.loading.value && !board" class="divide-y" aria-busy="true">
        <div v-for="index in 3" :key="index" class="space-y-2 px-5 py-4">
          <Skeleton class="h-5 w-64 max-w-full" />
          <Skeleton class="h-4 w-full" />
          <Skeleton class="h-4 w-2/3" />
        </div>
      </div>

      <div
        v-else-if="knowledge.error.value && !board"
        class="flex flex-col items-center gap-3 px-6 py-12 text-center"
        role="alert"
      >
        <p class="text-sm text-destructive">{{ knowledge.error.value }}</p>
        <Button variant="outline" @click="knowledge.reload()">
          <RotateCw />
          重试
        </Button>
      </div>

      <template v-else-if="board">
        <EmptyState
          v-if="!visibleItems.length"
          :dimension="dimension"
          :can-write="canWrite"
          :full="knowledge.full.value"
          :limit="board.limit"
          :show-brand-import="showBrandImport"
          :brand-import-available="!!storedDescription"
          :importing="importing"
          @add="openAdd"
          @extract="openExtract"
          @import-brand="importFromBrand"
        />
        <div v-else class="divide-y">
          <KnowledgeItemCard
            v-for="item in visibleItems"
            :key="item.itemId"
            :item="item"
            :can-manage="canManage(item)"
            @edit="openEdit"
            @remove="pendingDelete = $event"
          />
        </div>
      </template>
    </section>

    <KnowledgeItemDialog
      v-model:open="dialogOpen"
      :mode="dialogMode"
      :initial="dialogInitial"
      :remaining="knowledge.remaining.value"
      :submit="submitItem"
    />

    <ExtractDialog
      v-if="canWrite"
      v-model:open="extractOpen"
      :extract="extract"
      :remaining="knowledge.remaining.value"
      :limit="knowledge.limit.value"
      :board-ready="!!board"
    />

    <ConfirmDialog
      v-model:open="deleteOpen"
      title="删除这条知识？"
      :description="
        pendingDelete
          ? `「${pendingDelete.title}」删除后，写稿和 AI 推荐监测问题将不再参考这条内容。`
          : ''
      "
      confirm-text="删除"
      destructive
      :busy="deleting"
      @confirm="confirmDelete"
    />
  </div>
</template>
