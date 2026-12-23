<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2, Plus, Search, X } from 'lucide-vue-next'
import type { Tag } from '@/api/tags'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TAG_NAME_MAX_LENGTH } from '../../shared'
import { TAG_MAX, type TagMapping } from '../logic'

/**
 * 「添加标签」弹层：搜索/新建品牌标签，当前标签可移除。保存走文章 PATCH（完整正文 + 全部标签 ID），
 * 因此标签目录未加载时不能保存。弹层每次打开重新挂载，选择从当前文章标签初始化。
 */
const props = defineProps<{
  catalog: Tag[] | undefined
  mapping: TagMapping | null
  loading: boolean
  error: string
  saving: boolean
  createTag: (name: string) => Promise<Tag | null>
  saveTags: (tagIds: string[]) => Promise<boolean>
}>()
const emit = defineEmits<{ close: []; retry: [] }>()

const selected = ref<string[]>([])
const initial = ref<string[]>([])
const initialized = ref(false)
const query = ref('')
const creating = ref(false)

watch(
  () => props.mapping,
  (mapping) => {
    if (initialized.value || !mapping) return
    selected.value = [...mapping.ids]
    initial.value = [...mapping.ids]
    initialized.value = true
  },
  { immediate: true },
)

const byId = computed(() => new Map((props.catalog ?? []).map((tag) => [tag.tagId, tag])))
const selectedTags = computed(() =>
  selected.value.map((id) => byId.value.get(id)).filter((tag): tag is Tag => !!tag),
)
const removed = computed(() => [...(props.mapping?.archived ?? []), ...(props.mapping?.missing ?? [])])
const full = computed(() => selected.value.length >= TAG_MAX)
const keyword = computed(() => query.value.trim())
const suggestions = computed(() => {
  const text = keyword.value.toLowerCase()
  return (props.catalog ?? [])
    .filter((tag) => tag.status === 'active' && !selected.value.includes(tag.tagId))
    .filter((tag) => !text || tag.name.toLowerCase().includes(text))
    .slice(0, 8)
})
const canCreate = computed(
  () =>
    !!keyword.value &&
    keyword.value.length <= TAG_NAME_MAX_LENGTH &&
    !(props.catalog ?? []).some((tag) => tag.name.trim().toLowerCase() === keyword.value.toLowerCase()),
)
const changed = computed(
  () =>
    removed.value.length > 0 ||
    selected.value.length !== initial.value.length ||
    selected.value.some((id, index) => id !== initial.value[index]),
)

function add(tag: Tag) {
  if (full.value || selected.value.includes(tag.tagId)) return
  selected.value = [...selected.value, tag.tagId]
  query.value = ''
}
function remove(tagId: string) {
  selected.value = selected.value.filter((id) => id !== tagId)
}
async function create() {
  if (!canCreate.value || full.value || creating.value) return
  creating.value = true
  try {
    const tag = await props.createTag(keyword.value)
    if (tag) add(tag)
  } finally {
    creating.value = false
  }
}
function onEnter() {
  const exact = suggestions.value.find(
    (tag) => tag.name.trim().toLowerCase() === keyword.value.toLowerCase(),
  )
  if (exact) add(exact)
  else if (canCreate.value) void create()
  else if (suggestions.value[0] && keyword.value) add(suggestions.value[0])
}
async function save() {
  if (await props.saveTags([...selected.value])) emit('close')
}
</script>

<template>
  <div class="w-[300px] space-y-3 text-sm">
    <div class="flex items-center justify-between">
      <p class="font-medium">文章标签</p>
      <span class="text-xs text-muted-foreground tabular-nums">{{ selected.length }}/{{ TAG_MAX }}</span>
    </div>

    <div v-if="loading && !catalog" class="flex items-center gap-2 py-4 text-xs text-muted-foreground">
      <Loader2 class="size-3.5 animate-spin" />正在加载标签…
    </div>
    <div
      v-else-if="error && !catalog"
      class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
    >
      <p>{{ error }}</p>
      <p class="mt-1">标签目录未加载时不能保存，否则会覆盖文章标签。</p>
      <button type="button" class="mt-1 font-medium text-primary hover:underline" @click="emit('retry')">
        重试
      </button>
    </div>

    <template v-else>
      <div class="flex min-h-7 flex-wrap gap-1.5">
        <span
          v-for="tag in selectedTags"
          :key="tag.tagId"
          class="inline-flex items-center gap-1 rounded-sm bg-primary-soft px-2 py-0.5 text-xs text-primary"
        >
          {{ tag.name }}
          <button
            type="button"
            class="rounded-full text-primary/60 hover:text-primary"
            :aria-label="`移除标签 ${tag.name}`"
            @click="remove(tag.tagId)"
          >
            <X class="size-3" />
          </button>
        </span>
        <span v-if="!selectedTags.length" class="text-xs text-muted-foreground">暂无标签</span>
      </div>

      <p
        v-if="removed.length"
        class="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800"
        role="status"
      >
        标签「{{ removed.join('、') }}」已归档或不存在，保存后将从文章移除。
      </p>

      <div class="relative">
        <Search
          class="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          v-model="query"
          class="h-8 pl-7 text-xs"
          placeholder="搜索或输入新标签，回车添加"
          :maxlength="TAG_NAME_MAX_LENGTH"
          :disabled="full"
          aria-label="搜索或新建标签"
          @keydown.enter.prevent="onEnter"
        />
      </div>
      <p v-if="full" class="text-xs text-muted-foreground">最多 {{ TAG_MAX }} 个标签</p>

      <ul v-else class="max-h-44 space-y-0.5 overflow-y-auto">
        <li v-for="tag in suggestions" :key="tag.tagId">
          <button
            type="button"
            class="w-full truncate rounded-md px-2 py-1 text-left text-xs hover:bg-muted"
            @click="add(tag)"
          >
            {{ tag.name }}
          </button>
        </li>
        <li v-if="canCreate">
          <button
            type="button"
            class="flex w-full items-center gap-1 rounded-md px-2 py-1 text-left text-xs text-primary hover:bg-muted"
            :disabled="creating"
            @click="create"
          >
            <Loader2 v-if="creating" class="size-3 animate-spin" />
            <Plus v-else class="size-3" />
            创建标签「{{ keyword }}」
          </button>
        </li>
        <li
          v-if="!suggestions.length && !canCreate"
          class="px-2 py-1 text-xs text-muted-foreground"
        >
          {{ keyword ? '没有匹配的标签' : '暂无可选标签，输入名称即可创建' }}
        </li>
      </ul>
    </template>

    <div class="flex justify-end gap-2 border-t pt-3">
      <Button variant="outline" size="sm" :disabled="saving" @click="emit('close')">取消</Button>
      <Button size="sm" :disabled="saving || !catalog || !initialized || !changed" @click="save">
        <Loader2 v-if="saving" class="animate-spin" />
        保存
      </Button>
    </div>
  </div>
</template>
