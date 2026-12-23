<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { refDebounced } from '@vueuse/core'
import { toast } from 'vue-sonner'
import {
  ArrowLeft,
  ExternalLink,
  ImagePlus,
  Loader2,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-vue-next'
import {
  blogArticlesApi,
  blogCategoriesApi,
  type BlogArticle,
  type BlogCategory,
} from '@/api/blogArticles'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { formatDate } from '@/utils/format'
import { ApiError, errorMessage } from '@/utils/request'
import ArticleEditor from './editor/ArticleEditor.vue'
import { markdownToDoc, normalizeMarkdown } from './editor/markdown'
import SeoPanel from './editor/SeoPanel.vue'
import { analyzeArticle, DESCRIPTION_WIDTH, displayWidth, TITLE_WIDTH } from './editor/seo'
import {
  AUTHOR_MAX,
  COVER_ALT_MAX,
  EMPTY_FORM,
  IMAGE_ACCEPT,
  KEYWORDS_MAX,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  SUMMARY_MAX,
  TITLE_MAX,
  addKeywords,
  fieldForError,
  formFromArticle,
  imageSizeError,
  sameForm,
  statusLabel,
  statusTone,
  toRequest,
  validateForm,
  type ArticleForm,
  type FormErrors,
} from './logic'

type Busy = '' | 'save' | 'publish' | 'unpublish' | 'delete'
type Panel = 'settings' | 'seo' | 'check' | 'outline'

/** 与后端 Blog:SiteName 默认值一致，仅用于搜索结果预览。 */
const SITE_NAME = 'Jogeo AI'
const NO_CATEGORY = 'none'
const PANEL_OF: Partial<Record<keyof ArticleForm, Panel>> = {
  slug: 'settings',
  summary: 'settings',
  categoryId: 'settings',
  authorName: 'settings',
  coverImageUrl: 'settings',
  coverAlt: 'settings',
  seoTitle: 'seo',
  seoDescription: 'seo',
  keywords: 'seo',
}

const route = useRoute()
const router = useRouter()
const articleId = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))

const article = ref<BlogArticle | null>(null)
const form = ref<ArticleForm>(emptyForm())
const baseline = ref<ArticleForm>(emptyForm())
const errors = ref<FormErrors>({})
const loading = ref(false)
const loadError = ref('')
const notFound = ref(false)
const busy = ref<Busy>('')
const coverUploading = ref(false)
const editorBusy = ref(false)
const panel = ref<Panel>('settings')
const confirm = ref<'' | 'unpublish' | 'delete'>('')
const keywordInput = ref('')
const coverFile = ref<HTMLInputElement>()
const editorRef = ref<InstanceType<typeof ArticleEditor>>()

const dirty = computed(() => !sameForm(form.value, baseline.value))
const status = computed(() => article.value?.status ?? 'draft')
const isNew = computed(() => !article.value)
const slugLocked = computed(() => article.value?.slugLocked ?? false)
const working = computed(() => busy.value !== '' || coverUploading.value || editorBusy.value)

function emptyForm(): ArticleForm {
  return { ...EMPTY_FORM, keywords: [] }
}

// ---------- 分类 ----------
const categories = ref<BlogCategory[]>([])
const categoriesState = ref<'loading' | 'ready' | 'error'>('loading')
async function loadCategories() {
  categoriesState.value = 'loading'
  try {
    categories.value = await blogCategoriesApi.list()
    categoriesState.value = 'ready'
  } catch {
    categoriesState.value = 'error'
  }
}
onMounted(loadCategories)
const categoryValue = computed({
  get: () => form.value.categoryId || NO_CATEGORY,
  set: (value: string) => update('categoryId', value === NO_CATEGORY ? '' : value),
})

// ---------- 加载与保存 ----------
let controller: AbortController | undefined
async function load(id: string) {
  controller?.abort()
  errors.value = {}
  loadError.value = ''
  notFound.value = false
  if (!id) {
    article.value = null
    form.value = emptyForm()
    baseline.value = emptyForm()
    return
  }
  // 新建后跳到编辑地址时，已有的文章即为最新数据，不再重新加载。
  if (article.value?.id === id) return
  article.value = null
  const current = new AbortController()
  controller = current
  loading.value = true
  try {
    apply(await blogArticlesApi.get(id, current.signal))
  } catch (failure) {
    if (current.signal.aborted) return
    if (failure instanceof ApiError && failure.status === 404) notFound.value = true
    else loadError.value = errorMessage(failure)
  } finally {
    if (controller === current) loading.value = false
  }
}
watch(articleId, (id) => void load(id), { immediate: true })
onBeforeUnmount(() => controller?.abort())

/** 正文按编辑器的写法规范化后作为基准，避免刚打开就显示「有未保存的修改」。 */
function apply(saved: BlogArticle) {
  article.value = saved
  const next = formFromArticle(saved)
  next.bodyMarkdown = normalizeMarkdown(next.bodyMarkdown)
  form.value = next
  baseline.value = { ...next, keywords: [...next.keywords] }
  errors.value = {}
}

function update<K extends keyof ArticleForm>(key: K, value: ArticleForm[K]) {
  form.value = { ...form.value, [key]: value }
  if (errors.value[key]) errors.value = { ...errors.value, [key]: undefined }
}

function reveal(keys: (keyof ArticleForm)[]) {
  const target = keys.map((key) => PANEL_OF[key]).find(Boolean)
  if (target) panel.value = target
}

function showError(failure: unknown) {
  if (failure instanceof ApiError) {
    const field = fieldForError(failure.code, failure.message)
    if (field) {
      errors.value = { ...errors.value, [field]: failure.message }
      reveal([field])
    }
  }
  toast.error(errorMessage(failure))
}

function check(publishing: boolean): boolean {
  errors.value = validateForm(form.value, publishing)
  const keys = Object.keys(errors.value) as (keyof ArticleForm)[]
  reveal(keys)
  if (keys.length) toast.error('请先修正标出的字段')
  return keys.length === 0
}

/** 保存当前表单；新建时创建草稿并切到编辑地址。成功返回保存后的文章。 */
async function persist(): Promise<BlogArticle | null> {
  const current = article.value
  try {
    const saved = current
      ? await blogArticlesApi.update(current.id, toRequest(form.value, current.updatedAt))
      : await blogArticlesApi.create(toRequest(form.value))
    apply(saved)
    if (!current) await router.replace({ name: 'AdminArticleEdit', params: { id: saved.id } })
    return saved
  } catch (failure) {
    showError(failure)
    return null
  }
}

async function save() {
  if (working.value || !check(status.value === 'published')) return
  busy.value = 'save'
  try {
    if (await persist())
      toast.success(
        status.value === 'published' ? '已保存，线上页面最多 5 分钟后更新' : '已保存草稿',
      )
  } finally {
    busy.value = ''
  }
}

async function publish() {
  if (working.value || !check(true)) return
  busy.value = 'publish'
  try {
    const saved = dirty.value || !article.value ? await persist() : article.value
    if (!saved) return
    apply(await blogArticlesApi.publish(saved.id, saved.updatedAt))
    toast.success('已发布')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = ''
  }
}

async function confirmAction() {
  const current = article.value
  const action = confirm.value
  if (!current || !action || working.value) return
  busy.value = action
  try {
    if (action === 'unpublish') {
      apply(await blogArticlesApi.unpublish(current.id, current.updatedAt))
      toast.success('已下线，线上页面最多 5 分钟后返回 404')
    } else {
      await blogArticlesApi.remove(current.id)
      baseline.value = { ...form.value }
      toast.success('已删除草稿')
      await router.push({ name: 'AdminArticles' })
    }
    confirm.value = ''
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = ''
  }
}

// ---------- 封面 ----------
async function onCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const sizeError = imageSizeError(file)
  if (sizeError) {
    toast.error(sizeError)
    return
  }
  coverUploading.value = true
  try {
    update('coverImageUrl', (await blogArticlesApi.uploadImage(file)).url)
  } catch (failure) {
    toast.error(errorMessage(failure))
  } finally {
    coverUploading.value = false
  }
}

// ---------- 关键词 ----------
function commitKeywords() {
  if (!keywordInput.value.trim()) return
  const next = addKeywords(form.value.keywords, keywordInput.value)
  if (next.length === form.value.keywords.length)
    toast.error(`关键词已存在或已达到 ${KEYWORDS_MAX} 个`)
  update('keywords', next)
  keywordInput.value = ''
}
function onKeywordKey(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
    event.preventDefault()
    commitKeywords()
  } else if (event.key === 'Backspace' && !keywordInput.value && form.value.keywords.length) {
    update('keywords', form.value.keywords.slice(0, -1))
  }
}
function removeKeyword(index: number) {
  update(
    'keywords',
    form.value.keywords.filter((_, position) => position !== index),
  )
}

// ---------- 分析 ----------
const body = computed(() => form.value.bodyMarkdown)
const debouncedBody = refDebounced(body, 300)
const doc = computed(() => markdownToDoc(debouncedBody.value))
const analysis = computed(() => analyzeArticle(form.value, doc.value, window.location.origin))
const outlineIssues = computed(() => analysis.value.outline.filter((item) => item.issue).length)
const scoreTone = computed(() =>
  analysis.value.score >= 80 ? 'good' : analysis.value.score >= 50 ? 'warn' : 'bad',
)

function clip(text: string, width: number): string {
  if (displayWidth(text) <= width) return text
  let result = ''
  for (const char of text) {
    if (displayWidth(result + char) > width - 1) break
    result += char
  }
  return result + '…'
}
const serp = computed(() => {
  const title = (form.value.seoTitle || form.value.title).trim() || '（未填写标题）'
  const description =
    (form.value.seoDescription || form.value.summary).trim() || '（未填写摘要或 SEO 描述）'
  return {
    host: window.location.host,
    slug: form.value.slug.trim() || 'slug',
    title: clip(`${title} - ${SITE_NAME}`, TITLE_WIDTH.max + 10),
    description: clip(description, DESCRIPTION_WIDTH.max),
  }
})
const widthHint = (text: string, max: number) =>
  `约 ${Math.ceil(displayWidth(text.trim()) / 2)} / ${max / 2} 个汉字宽`

// ---------- 离开确认 ----------
onBeforeRouteLeave(() => {
  if (dirty.value && !window.confirm('有未保存的修改，确定离开吗？')) return false
  return true
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value) return
  event.preventDefault()
  event.returnValue = ''
}
window.addEventListener('beforeunload', beforeUnload)
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

function onSaveShortcut(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void save()
  }
}
window.addEventListener('keydown', onSaveShortcut)
onBeforeUnmount(() => window.removeEventListener('keydown', onSaveShortcut))

const count = (value: string) => value.trim().length
const fieldHint = 'text-xs text-muted-foreground'
</script>

<template>
  <div class="mx-auto max-w-[1440px] space-y-5">
    <RouterLink
      :to="{ name: 'AdminArticles' }"
      class="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft class="size-4" aria-hidden="true" />
      文章管理
    </RouterLink>

    <div v-if="loading" class="space-y-4" aria-busy="true">
      <Skeleton class="h-10 w-72" />
      <div class="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton class="h-[640px] w-full rounded-xl" />
        <Skeleton class="h-[640px] w-full rounded-xl" />
      </div>
    </div>

    <div
      v-else-if="notFound || loadError"
      class="rounded-xl border bg-card px-6 py-14 text-center text-sm text-muted-foreground"
    >
      <template v-if="notFound">文章不存在或已被删除。</template>
      <template v-else>
        加载失败：{{ loadError }}
        <button type="button" class="ml-2 text-primary hover:underline" @click="load(articleId)">
          重试
        </button>
      </template>
    </div>

    <template v-else>
      <div class="flex flex-wrap items-center gap-3">
        <h2 class="text-xl font-semibold tracking-tight">{{ isNew ? '新建文章' : '编辑文章' }}</h2>
        <span v-if="!isNew" :class="tagClass(statusTone(status))">{{ statusLabel(status) }}</span>
        <span v-if="dirty" class="text-xs text-muted-foreground">有未保存的修改</span>
        <span v-else-if="article" class="text-xs text-muted-foreground tabular-nums">
          更新于 {{ formatDate(article.updatedAt) }}
        </span>

        <div class="ml-auto flex flex-wrap items-center gap-2">
          <Button v-if="status === 'published' && article" variant="ghost" as-child>
            <a :href="`/blog/${article.slug}`" target="_blank" rel="noopener">
              查看线上页面
              <ExternalLink />
            </a>
          </Button>
          <Button
            v-if="article && status === 'draft'"
            variant="ghost"
            :disabled="working"
            @click="confirm = 'delete'"
          >
            <Trash2 />
            删除
          </Button>
          <Button
            v-if="status === 'published'"
            variant="outline"
            :disabled="working"
            @click="confirm = 'unpublish'"
          >
            下线
          </Button>
          <Button
            variant="outline"
            :disabled="working || (!dirty && !isNew)"
            title="Ctrl / ⌘ + S"
            @click="save"
          >
            <Loader2 v-if="busy === 'save'" class="animate-spin" />
            {{ status === 'draft' ? '保存草稿' : '保存' }}
          </Button>
          <Button v-if="status !== 'published'" :disabled="working" @click="publish">
            <Loader2 v-if="busy === 'publish'" class="animate-spin" />
            {{ status === 'unpublished' ? '重新发布' : '发布' }}
          </Button>
        </div>
      </div>

      <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div class="min-w-0 space-y-2">
          <ArticleEditor
            ref="editorRef"
            :model-value="form.bodyMarkdown"
            :invalid="!!errors.bodyMarkdown"
            @update:model-value="update('bodyMarkdown', $event)"
            @busy="editorBusy = $event"
          >
            <template #header>
              <div class="relative mb-6 border-b pb-4">
                <span class="article-heading-label is-h1" aria-hidden="true">H1</span>
                <label for="article-title" class="sr-only">标题（页面 H1）</label>
                <textarea
                  id="article-title"
                  :value="form.title"
                  :aria-invalid="!!errors.title"
                  rows="1"
                  :maxlength="TITLE_MAX + 20"
                  placeholder="文章标题"
                  class="w-full resize-none bg-transparent text-figure leading-tight font-bold tracking-tight outline-none [field-sizing:content] placeholder:text-muted-foreground/50"
                  @input="
                    update('title', ($event.target as HTMLTextAreaElement).value.replace(/\n/g, ''))
                  "
                  @keydown.enter.prevent
                />
                <p class="mt-1 flex justify-between gap-3 text-xs">
                  <span :class="errors.title ? 'text-destructive' : 'text-muted-foreground'">
                    {{ errors.title || '标题即页面的 H1，正文里的小标题从 H2 开始' }}
                  </span>
                  <span class="text-muted-foreground tabular-nums"
                    >{{ count(form.title) }} / {{ TITLE_MAX }}</span
                  >
                </p>
              </div>
            </template>
          </ArticleEditor>
          <p
            class="px-1 text-xs"
            :class="errors.bodyMarkdown ? 'text-destructive' : 'text-muted-foreground'"
          >
            {{
              errors.bodyMarkdown ||
              '支持 Markdown 快捷输入：## 加空格变 H2、- 加空格变列表、> 加空格变引用。图片可直接粘贴或拖入。'
            }}
          </p>
        </div>

        <aside class="rounded-xl border bg-card lg:sticky lg:top-[72px]">
          <Tabs v-model="panel" class="gap-0">
            <div class="border-b p-2">
              <TabsList class="w-full">
                <TabsTrigger value="settings">设置</TabsTrigger>
                <TabsTrigger value="seo">SEO</TabsTrigger>
                <TabsTrigger value="check">
                  检查
                  <span :class="tagClass(scoreTone, 'tabular-nums')">{{ analysis.score }}</span>
                </TabsTrigger>
                <TabsTrigger value="outline">
                  大纲
                  <TriangleAlert
                    v-if="outlineIssues"
                    class="size-3.5 text-amber-600"
                    aria-label="有层级问题"
                  />
                </TabsTrigger>
              </TabsList>
            </div>

            <div class="max-h-[calc(100dvh-180px)] overflow-y-auto p-4">
              <!-- 设置 -->
              <TabsContent value="settings" class="space-y-5">
                <div class="space-y-1.5">
                  <Label for="article-slug">文章地址</Label>
                  <div class="flex items-center gap-1.5">
                    <span class="shrink-0 font-mono text-xs text-muted-foreground">/blog/</span>
                    <Input
                      id="article-slug"
                      :model-value="form.slug"
                      :readonly="slugLocked"
                      :aria-invalid="!!errors.slug"
                      class="font-mono"
                      placeholder="what-is-geo"
                      @update:model-value="update('slug', String($event).toLowerCase())"
                    />
                  </div>
                  <p
                    class="text-xs"
                    :class="errors.slug ? 'text-destructive' : 'text-muted-foreground'"
                  >
                    {{
                      errors.slug ||
                      (slugLocked
                        ? '发布过的文章不能修改地址；需要新地址请下线后新建文章'
                        : '小写字母、数字和连字符，用 2–5 个核心英文词或拼音。发布后不能修改')
                    }}
                  </p>
                </div>

                <div class="space-y-1.5">
                  <Label for="article-summary">摘要</Label>
                  <Textarea
                    id="article-summary"
                    :model-value="form.summary"
                    :aria-invalid="!!errors.summary"
                    rows="3"
                    placeholder="一两句话说明文章能解决什么问题；用于文章列表、默认的搜索结果描述。发布前必填"
                    @update:model-value="update('summary', String($event))"
                  />
                  <p class="flex justify-between gap-3 text-xs">
                    <span class="text-destructive">{{ errors.summary }}</span>
                    <span class="text-muted-foreground tabular-nums"
                      >{{ count(form.summary) }} / {{ SUMMARY_MAX }}</span
                    >
                  </p>
                </div>

                <div class="space-y-1.5">
                  <Label for="article-category">分类</Label>
                  <Select v-model="categoryValue" :disabled="categoriesState !== 'ready'">
                    <SelectTrigger
                      id="article-category"
                      class="w-full"
                      :aria-invalid="!!errors.categoryId"
                    >
                      <SelectValue
                        :placeholder="categoriesState === 'loading' ? '加载中…' : '未分类'"
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem :value="NO_CATEGORY">未分类</SelectItem>
                      <SelectItem
                        v-for="category in categories"
                        :key="category.id"
                        :value="category.id"
                      >
                        {{ category.name }}{{ category.isVisible ? '' : '（隐藏）' }}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <p
                    class="text-xs"
                    :class="errors.categoryId ? 'text-destructive' : 'text-muted-foreground'"
                  >
                    <template v-if="errors.categoryId">{{ errors.categoryId }}</template>
                    <template v-else-if="categoriesState === 'error'">
                      分类加载失败
                      <button
                        type="button"
                        class="ml-1 text-primary hover:underline"
                        @click="loadCategories"
                      >
                        重试
                      </button>
                    </template>
                    <template v-else-if="categoriesState === 'ready' && !categories.length">
                      还没有分类，
                      <RouterLink
                        :to="{ name: 'AdminArticleCategories' }"
                        class="text-primary hover:underline"
                        >去新建</RouterLink
                      >
                    </template>
                    <template v-else>决定文章出现在哪个分类页和面包屑</template>
                  </p>
                </div>

                <div class="space-y-1.5">
                  <Label for="article-author">作者署名</Label>
                  <Input
                    id="article-author"
                    :model-value="form.authorName"
                    :aria-invalid="!!errors.authorName"
                    :maxlength="AUTHOR_MAX"
                    placeholder="留空时显示为站点组织"
                    @update:model-value="update('authorName', String($event))"
                  />
                  <p :class="errors.authorName ? 'text-xs text-destructive' : fieldHint">
                    {{ errors.authorName || '写入页面和结构化数据，有助于建立内容可信度' }}
                  </p>
                </div>

                <div class="space-y-1.5">
                  <Label>封面</Label>
                  <div
                    v-if="form.coverImageUrl"
                    class="group/cover relative overflow-hidden rounded-lg border"
                  >
                    <img
                      :src="form.coverImageUrl"
                      :alt="form.coverAlt"
                      class="aspect-[16/9] w-full object-cover"
                    />
                    <button
                      type="button"
                      class="absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-lg border bg-card text-muted-foreground hover:text-destructive"
                      aria-label="移除封面"
                      :disabled="working"
                      @click="update('coverImageUrl', '')"
                    >
                      <X class="size-4" />
                    </button>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    :disabled="working"
                    @click="coverFile?.click()"
                  >
                    <Loader2 v-if="coverUploading" class="animate-spin" />
                    <ImagePlus v-else />
                    {{ form.coverImageUrl ? '更换封面' : '上传封面' }}
                  </Button>
                  <input
                    ref="coverFile"
                    type="file"
                    :accept="IMAGE_ACCEPT"
                    class="hidden"
                    @change="onCover"
                  />
                  <p :class="errors.coverImageUrl ? 'text-xs text-destructive' : fieldHint">
                    {{
                      errors.coverImageUrl ||
                      '建议 1200×675（16:9）。PNG、JPEG、WebP ≤ 5 MB，GIF ≤ 10 MB'
                    }}
                  </p>
                  <template v-if="form.coverImageUrl">
                    <Label for="article-cover-alt" class="pt-2">封面替代文字 alt</Label>
                    <Input
                      id="article-cover-alt"
                      :model-value="form.coverAlt"
                      :aria-invalid="!!errors.coverAlt"
                      :maxlength="COVER_ALT_MAX"
                      placeholder="描述封面内容"
                      @update:model-value="update('coverAlt', String($event))"
                    />
                    <p class="flex justify-between gap-3 text-xs">
                      <span :class="errors.coverAlt ? 'text-destructive' : 'text-muted-foreground'">
                        {{
                          errors.coverAlt ||
                          (form.coverAlt.trim() ? '' : '未填写：图片搜索和读屏无法理解封面')
                        }}
                      </span>
                      <span class="text-muted-foreground tabular-nums"
                        >{{ count(form.coverAlt) }} / {{ COVER_ALT_MAX }}</span
                      >
                    </p>
                  </template>
                </div>
              </TabsContent>

              <!-- SEO -->
              <TabsContent value="seo" class="space-y-5">
                <div class="space-y-1.5">
                  <span class="text-sm font-medium">搜索结果预览</span>
                  <div class="rounded-lg border bg-background p-3">
                    <p class="truncate text-xs text-muted-foreground">
                      {{ serp.host }} › blog › {{ serp.slug }}
                    </p>
                    <p class="mt-1 text-base leading-snug font-medium break-words text-primary">
                      {{ serp.title }}
                    </p>
                    <p class="mt-1 text-sm break-words text-muted-foreground">
                      {{ serp.description }}
                    </p>
                  </div>
                </div>

                <div class="space-y-1.5">
                  <Label for="article-seo-title">SEO 标题</Label>
                  <Input
                    id="article-seo-title"
                    :model-value="form.seoTitle"
                    :aria-invalid="!!errors.seoTitle"
                    :placeholder="form.title || '留空时使用文章标题'"
                    @update:model-value="update('seoTitle', String($event))"
                  />
                  <p class="flex justify-between gap-3 text-xs">
                    <span :class="errors.seoTitle ? 'text-destructive' : 'text-muted-foreground'">
                      {{
                        errors.seoTitle || widthHint(form.seoTitle || form.title, TITLE_WIDTH.max)
                      }}
                    </span>
                    <span class="text-muted-foreground tabular-nums"
                      >{{ count(form.seoTitle) }} / {{ SEO_TITLE_MAX }}</span
                    >
                  </p>
                </div>

                <div class="space-y-1.5">
                  <Label for="article-seo-description">SEO 描述</Label>
                  <Textarea
                    id="article-seo-description"
                    :model-value="form.seoDescription"
                    :aria-invalid="!!errors.seoDescription"
                    rows="3"
                    :placeholder="form.summary || '留空时使用摘要'"
                    @update:model-value="update('seoDescription', String($event))"
                  />
                  <p class="flex justify-between gap-3 text-xs">
                    <span
                      :class="errors.seoDescription ? 'text-destructive' : 'text-muted-foreground'"
                    >
                      {{
                        errors.seoDescription ||
                        widthHint(form.seoDescription || form.summary, DESCRIPTION_WIDTH.max)
                      }}
                    </span>
                    <span class="text-muted-foreground tabular-nums">
                      {{ count(form.seoDescription) }} / {{ SEO_DESCRIPTION_MAX }}
                    </span>
                  </p>
                </div>

                <div class="space-y-1.5">
                  <Label for="article-keywords">关键词</Label>
                  <div
                    :class="
                      cn(
                        'flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border bg-background px-2 py-1.5 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30',
                        errors.keywords && 'border-destructive',
                      )
                    "
                  >
                    <span
                      v-for="(word, index) in form.keywords"
                      :key="word"
                      :class="tagClass(index === 0 ? 'primary' : 'neutral', 'pr-0.5')"
                    >
                      <span v-if="index === 0" class="opacity-70">主</span>
                      {{ word }}
                      <button
                        type="button"
                        class="inline-flex size-4 items-center justify-center rounded-sm hover:bg-foreground/10"
                        :aria-label="`移除关键词 ${word}`"
                        @click="removeKeyword(index)"
                      >
                        <X class="size-3" />
                      </button>
                    </span>
                    <input
                      id="article-keywords"
                      v-model="keywordInput"
                      :disabled="form.keywords.length >= KEYWORDS_MAX"
                      :placeholder="form.keywords.length ? '' : '输入后按回车，第一个为主关键词'"
                      class="h-6 min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                      @keydown="onKeywordKey"
                      @blur="commitKeywords"
                    />
                  </div>
                  <p class="flex justify-between gap-3 text-xs">
                    <span :class="errors.keywords ? 'text-destructive' : 'text-muted-foreground'">
                      {{
                        errors.keywords ||
                        '写入 meta keywords 和结构化数据；检查项用主关键词评估标题、首段和小标题'
                      }}
                    </span>
                    <span class="shrink-0 text-muted-foreground tabular-nums"
                      >{{ form.keywords.length }} / {{ KEYWORDS_MAX }}</span
                    >
                  </p>
                </div>

                <div class="space-y-1 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
                  <p class="font-medium text-foreground">发布后自动生成</p>
                  <p>
                    canonical、Open Graph 分享卡片、文章与面包屑结构化数据、sitemap、RSS，以及供 AI
                    读取的 /blog/{{ serp.slug }}.md 与 /llms.txt。
                  </p>
                </div>
              </TabsContent>

              <!-- 检查 -->
              <TabsContent value="check">
                <SeoPanel :analysis="analysis" />
              </TabsContent>

              <!-- 大纲 -->
              <TabsContent value="outline" class="space-y-3">
                <p class="text-xs text-muted-foreground">
                  搜索引擎和 AI 依靠标题层级理解文章结构：H1 只有文章标题一个，章节用 H2，小节用
                  H3，不要跳级。点击可跳到对应位置。
                </p>
                <ol class="space-y-0.5">
                  <li class="flex items-start gap-2 rounded-lg px-2 py-1.5">
                    <span :class="tagClass('primary', 'font-mono')">H1</span>
                    <span class="min-w-0 text-sm font-semibold break-words">{{
                      form.title || '（未填写标题）'
                    }}</span>
                  </li>
                  <li v-for="(item, index) in analysis.outline" :key="index">
                    <button
                      type="button"
                      class="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted"
                      :style="{ paddingLeft: `${(item.level - 1) * 14 + 8}px` }"
                      @click="editorRef?.focusHeading(index)"
                    >
                      <span :class="tagClass(item.issue ? 'warn' : 'neutral', 'font-mono')"
                        >H{{ item.level }}</span
                      >
                      <span class="min-w-0 flex-1">
                        <span
                          class="block text-sm break-words"
                          :class="item.text ? '' : 'text-muted-foreground'"
                        >
                          {{ item.text || '（空标题）' }}
                        </span>
                        <span v-if="item.issue" class="block text-xs text-amber-700">{{
                          item.issue
                        }}</span>
                      </span>
                    </button>
                  </li>
                </ol>
                <p
                  v-if="!analysis.outline.length"
                  class="rounded-lg bg-muted/60 px-3 py-6 text-center text-xs text-muted-foreground"
                >
                  正文还没有小标题。用工具栏的 H2 / H3 或输入「## 」划分章节。
                </p>
              </TabsContent>
            </div>
          </Tabs>
        </aside>
      </div>
    </template>

    <ConfirmDialog
      :open="confirm === 'unpublish'"
      title="下线文章"
      :description="`下线后 /blog/${article?.slug ?? ''} 返回 404，并从文章列表、sitemap 和首页移除（缓存最长 5 分钟）。可以再次发布，地址不变。`"
      confirm-text="下线"
      :busy="busy === 'unpublish'"
      @update:open="(value) => !value && (confirm = '')"
      @confirm="confirmAction"
    />
    <ConfirmDialog
      :open="confirm === 'delete'"
      title="删除草稿"
      description="删除后无法恢复。"
      confirm-text="删除"
      destructive
      :busy="busy === 'delete'"
      @update:open="(value) => !value && (confirm = '')"
      @confirm="confirmAction"
    />
  </div>
</template>
