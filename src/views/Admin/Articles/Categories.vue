<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ExternalLink, Loader2, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'
import { blogCategoriesApi, type BlogCategory } from '@/api/blogArticles'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useUserStore } from '@/stores/user'
import { formatDate, formatNumber } from '@/utils/format'
import { ApiError, errorMessage } from '@/utils/request'
import {
  CATEGORY_DESCRIPTION_MAX,
  CATEGORY_NAME_MAX,
  CATEGORY_SEO_TITLE_MAX,
  categoryFieldForError,
  categoryFormFrom,
  emptyCategoryForm,
  publicState,
  toCategoryRequest,
  validateCategory,
  visibilityRequest,
  type CategoryErrors,
  type CategoryForm,
} from './categoryLogic'

const COLUMNS = 7
const user = useUserStore()

// ---------- 列表 ----------
const categories = ref<BlogCategory[]>([])
const loaded = ref(false)
const loading = ref(false)
const loadError = ref('')
let controller: AbortController | undefined

async function load() {
  controller?.abort()
  const current = new AbortController()
  controller = current
  loading.value = true
  loadError.value = ''
  try {
    categories.value = await blogCategoriesApi.list(current.signal)
    loaded.value = true
  } catch (failure) {
    if (!current.signal.aborted) loadError.value = errorMessage(failure)
  } finally {
    if (controller === current) loading.value = false
  }
}
watch(
  () => user.contextKey,
  () => {
    categories.value = []
    loaded.value = false
    void load()
  },
  { immediate: true },
)
onBeforeUnmount(() => controller?.abort())

function replace(saved: BlogCategory) {
  const index = categories.value.findIndex((item) => item.id === saved.id)
  const next = [...categories.value]
  if (index === -1) next.push(saved)
  else next[index] = saved
  categories.value = next.sort(
    (a, b) => Number(a.sortOrder) - Number(b.sortOrder) || a.name.localeCompare(b.name, 'zh-CN'),
  )
}

const totals = computed(() => ({
  visible: categories.value.filter((item) => item.isVisible).length,
  hidden: categories.value.filter((item) => !item.isVisible).length,
}))

// ---------- 显示开关 ----------
const toggling = ref<string>('')
async function setVisible(category: BlogCategory, isVisible: boolean) {
  if (toggling.value) return
  toggling.value = category.id
  try {
    replace(await blogCategoriesApi.update(category.id, visibilityRequest(category, isVisible)))
    toast.success(isVisible ? `已显示「${category.name}」` : `已隐藏「${category.name}」`)
  } catch (failure) {
    toast.error(errorMessage(failure))
    if (failure instanceof ApiError && failure.code === 'BLOG_CATEGORY_CONFLICT') void load()
  } finally {
    toggling.value = ''
  }
}

// ---------- 新建与编辑 ----------
const editing = ref<BlogCategory | null>(null)
const dialogOpen = ref(false)
const form = ref<CategoryForm>(emptyCategoryForm())
const errors = ref<CategoryErrors>({})
const saving = ref(false)

function openCreate() {
  editing.value = null
  form.value = emptyCategoryForm(categories.value)
  errors.value = {}
  dialogOpen.value = true
}
function openEdit(category: BlogCategory) {
  editing.value = category
  form.value = categoryFormFrom(category)
  errors.value = {}
  dialogOpen.value = true
}
function update<K extends keyof CategoryForm>(key: K, value: CategoryForm[K]) {
  form.value = { ...form.value, [key]: value }
  if (errors.value[key]) errors.value = { ...errors.value, [key]: undefined }
}

async function submit() {
  if (saving.value) return
  errors.value = validateCategory(form.value)
  if (Object.keys(errors.value).length) return
  saving.value = true
  const current = editing.value
  try {
    const saved = current
      ? await blogCategoriesApi.update(current.id, toCategoryRequest(form.value, current.updatedAt))
      : await blogCategoriesApi.create(toCategoryRequest(form.value))
    replace(saved)
    dialogOpen.value = false
    toast.success(current ? '已保存分类' : `已新建分类「${saved.name}」`)
  } catch (failure) {
    if (failure instanceof ApiError) {
      const field = categoryFieldForError(failure.code, failure.message)
      if (field) errors.value = { ...errors.value, [field]: failure.message }
      if (failure.code === 'BLOG_CATEGORY_CONFLICT') void load()
    }
    toast.error(errorMessage(failure))
  } finally {
    saving.value = false
  }
}

// ---------- 删除 ----------
const deleting = ref<BlogCategory | null>(null)
const removing = ref(false)
async function confirmDelete() {
  const target = deleting.value
  if (!target || removing.value) return
  removing.value = true
  try {
    await blogCategoriesApi.remove(target.id)
    categories.value = categories.value.filter((item) => item.id !== target.id)
    deleting.value = null
    toast.success(`已删除「${target.name}」`)
  } catch (failure) {
    toast.error(errorMessage(failure))
    if (failure instanceof ApiError && failure.code === 'BLOG_CATEGORY_IN_USE') void load()
  } finally {
    removing.value = false
  }
}

const count = (value: string) => value.trim().length
</script>

<template>
  <div class="mx-auto max-w-[1400px] space-y-5">
    <div class="flex flex-wrap items-start gap-4">
      <div class="min-w-0">
        <h2 class="text-xl font-semibold tracking-tight">文章分类</h2>
        <p class="mt-1 text-sm text-muted-foreground">
          分类决定文章所在的分类页 /blog/category/…、面包屑和 /blog
          的分类导航；分类导航只列出「显示」且有已发布文章的分类。
        </p>
      </div>
      <div class="ml-auto flex items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="刷新" :disabled="loading" @click="load">
          <RefreshCw :class="{ 'animate-spin': loading }" />
        </Button>
        <Button :disabled="!loaded" @click="openCreate">
          <Plus />
          新建分类
        </Button>
      </div>
    </div>

    <p v-if="loaded && categories.length" class="text-xs text-muted-foreground tabular-nums">
      共 {{ categories.length }} 个分类：{{ totals.visible }} 个显示，{{ totals.hidden }} 个隐藏
    </p>

    <div class="overflow-x-auto rounded-xl border bg-card">
      <table class="w-full min-w-[880px] text-sm">
        <thead class="bg-muted/40 text-xs font-medium text-muted-foreground">
          <tr>
            <th scope="col" class="px-4 py-3 text-left font-medium">名称</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">地址</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">官网状态</th>
            <th scope="col" class="px-3 py-3 text-left font-medium">显示</th>
            <th scope="col" class="px-3 py-3 text-right font-medium">排序</th>
            <th scope="col" class="px-3 py-3 text-right font-medium">已发布 / 全部文章</th>
            <th scope="col" class="px-4 py-3 text-right font-medium">操作</th>
          </tr>
        </thead>
        <tbody v-if="!loaded && !loadError">
          <tr v-for="n in 4" :key="n">
            <td :colspan="COLUMNS" class="px-4 py-2.5"><Skeleton class="h-7 w-full" /></td>
          </tr>
        </tbody>
        <tbody v-else-if="!categories.length">
          <tr>
            <td :colspan="COLUMNS" class="px-4 py-14 text-center text-sm text-muted-foreground">
              <template v-if="loadError">
                加载失败：{{ loadError }}
                <button type="button" class="ml-2 text-primary hover:underline" @click="load">
                  重试
                </button>
              </template>
              <template v-else>还没有分类，点击「新建分类」添加第一个。</template>
            </td>
          </tr>
        </tbody>
        <tbody v-else class="divide-y">
          <tr v-for="category in categories" :key="category.id" class="hover:bg-muted/30">
            <td class="max-w-[320px] px-4 py-2.5">
              <p class="font-medium">{{ category.name }}</p>
              <p
                v-if="category.description"
                class="line-clamp-1 text-xs text-muted-foreground"
                :title="category.description"
              >
                {{ category.description }}
              </p>
            </td>
            <td class="px-3 py-2.5 font-mono text-xs text-muted-foreground">
              <a
                v-if="category.isVisible && Number(category.publishedCount) > 0"
                :href="`/blog/category/${category.slug}`"
                target="_blank"
                rel="noopener"
                class="inline-flex items-center gap-1 hover:text-foreground"
              >
                {{ category.slug }}
                <ExternalLink class="size-3.5" aria-hidden="true" />
              </a>
              <template v-else>{{ category.slug }}</template>
            </td>
            <td class="px-3 py-2.5">
              <span :class="tagClass(publicState(category).tone)">{{
                publicState(category).label
              }}</span>
            </td>
            <td class="px-3 py-2.5">
              <div class="flex items-center gap-2">
                <Switch
                  :model-value="category.isVisible"
                  :disabled="!!toggling"
                  size="sm"
                  :aria-label="`在官网显示「${category.name}」`"
                  @update:model-value="setVisible(category, $event)"
                />
                <Loader2
                  v-if="toggling === category.id"
                  class="size-3.5 animate-spin text-muted-foreground"
                />
              </div>
            </td>
            <td class="px-3 py-2.5 text-right tabular-nums">{{ category.sortOrder }}</td>
            <td class="px-3 py-2.5 text-right tabular-nums">
              {{ formatNumber(Number(category.publishedCount)) }} /
              {{ formatNumber(Number(category.articleCount)) }}
            </td>
            <td class="px-4 py-2.5 text-right whitespace-nowrap">
              <span class="mr-2 text-xs text-muted-foreground tabular-nums"
                >更新于 {{ formatDate(category.updatedAt) }}</span
              >
              <Button
                variant="ghost"
                size="icon-sm"
                :aria-label="`编辑「${category.name}」`"
                @click="openEdit(category)"
              >
                <Pencil />
              </Button>
              <Tooltip v-if="Number(category.articleCount) > 0">
                <TooltipTrigger as-child>
                  <span tabindex="0" class="inline-flex">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled
                      :aria-label="`删除「${category.name}」`"
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent
                  >还有
                  {{
                    category.articleCount
                  }}
                  篇文章使用此分类，不能删除；可以关闭「显示」</TooltipContent
                >
              </Tooltip>
              <Button
                v-else
                variant="ghost"
                size="icon-sm"
                :aria-label="`删除「${category.name}」`"
                @click="deleting = category"
              >
                <Trash2 />
              </Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <Dialog v-model:open="dialogOpen">
      <DialogContent class="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{{ editing ? '编辑分类' : '新建分类' }}</DialogTitle>
          <DialogDescription>
            名称和简介显示在分类页顶部；SEO 标题留空时使用名称。
          </DialogDescription>
        </DialogHeader>

        <form id="category-form" class="space-y-4" @submit.prevent="submit">
          <div class="space-y-1.5">
            <Label for="category-name">名称</Label>
            <Input
              id="category-name"
              :model-value="form.name"
              :aria-invalid="!!errors.name"
              placeholder="例如：GEO 入门"
              @update:model-value="update('name', String($event))"
            />
            <p class="flex justify-between gap-3 text-xs">
              <span class="text-destructive">{{ errors.name }}</span>
              <span class="text-muted-foreground tabular-nums"
                >{{ count(form.name) }} / {{ CATEGORY_NAME_MAX }}</span
              >
            </p>
          </div>

          <div class="space-y-1.5">
            <Label for="category-slug">地址</Label>
            <div class="flex items-center gap-1.5">
              <span class="shrink-0 font-mono text-xs text-muted-foreground">/blog/category/</span>
              <Input
                id="category-slug"
                :model-value="form.slug"
                :readonly="editing?.slugLocked"
                :aria-invalid="!!errors.slug"
                class="font-mono"
                placeholder="geo-basics"
                @update:model-value="update('slug', String($event).toLowerCase())"
              />
            </div>
            <p class="text-xs" :class="errors.slug ? 'text-destructive' : 'text-muted-foreground'">
              {{
                errors.slug ||
                (editing?.slugLocked
                  ? '分类里已有已发布文章，地址不能修改'
                  : '小写字母、数字和连字符；有已发布文章后不能修改')
              }}
            </p>
          </div>

          <div class="space-y-1.5">
            <Label for="category-description">简介</Label>
            <Textarea
              id="category-description"
              :model-value="form.description"
              :aria-invalid="!!errors.description"
              rows="3"
              placeholder="一两句话说明这个分类收录什么内容；也作为分类页的搜索结果描述"
              @update:model-value="update('description', String($event))"
            />
            <p class="flex justify-between gap-3 text-xs">
              <span class="text-destructive">{{ errors.description }}</span>
              <span class="text-muted-foreground tabular-nums">
                {{ count(form.description) }} / {{ CATEGORY_DESCRIPTION_MAX }}
              </span>
            </p>
          </div>

          <div class="space-y-1.5">
            <Label for="category-seo-title">SEO 标题</Label>
            <Input
              id="category-seo-title"
              :model-value="form.seoTitle"
              :aria-invalid="!!errors.seoTitle"
              :placeholder="form.name || '留空时使用名称'"
              @update:model-value="update('seoTitle', String($event))"
            />
            <p class="flex justify-between gap-3 text-xs">
              <span class="text-destructive">{{ errors.seoTitle }}</span>
              <span class="text-muted-foreground tabular-nums">
                {{ count(form.seoTitle) }} / {{ CATEGORY_SEO_TITLE_MAX }}
              </span>
            </p>
          </div>

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div class="space-y-1.5">
              <Label for="category-sort">排序</Label>
              <Input
                id="category-sort"
                :model-value="form.sortOrder"
                :aria-invalid="!!errors.sortOrder"
                inputmode="numeric"
                class="tabular-nums"
                @update:model-value="update('sortOrder', String($event))"
              />
              <p
                class="text-xs"
                :class="errors.sortOrder ? 'text-destructive' : 'text-muted-foreground'"
              >
                {{ errors.sortOrder || '数字小的排在分类导航前面' }}
              </p>
            </div>
            <div class="space-y-1.5">
              <Label for="category-visible">在官网显示</Label>
              <div class="flex h-9 items-center">
                <Switch
                  id="category-visible"
                  :model-value="form.isVisible"
                  @update:model-value="update('isVisible', $event)"
                />
              </div>
              <p class="text-xs text-muted-foreground">
                隐藏后分类页返回 404，文章页不再显示此分类，文章本身不受影响
              </p>
            </div>
          </div>
        </form>

        <DialogFooter>
          <Button variant="outline" :disabled="saving" @click="dialogOpen = false">取消</Button>
          <Button type="submit" form="category-form" :disabled="saving">
            <Loader2 v-if="saving" class="animate-spin" />
            {{ editing ? '保存' : '新建' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <ConfirmDialog
      :open="!!deleting"
      title="删除分类"
      :description="`删除「${deleting?.name ?? ''}」后无法恢复。`"
      confirm-text="删除"
      destructive
      :busy="removing"
      @update:open="(value) => !value && (deleting = null)"
      @confirm="confirmDelete"
    />
  </div>
</template>
