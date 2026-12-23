import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { tagsApi, type Tag } from '@/api/tags'
import { errorMessage } from '@/utils/request'

export type ArticleTagsApi = Pick<typeof tagsApi, 'list'>

export interface ArticleTagsOptions {
  contextKey: () => string
  siteId: () => string
  api?: ArticleTagsApi
}

/**
 * 品牌标签（与提问共用 /tags）：读取全部页，供列表标签筛选显示名称；
 * 「编辑标签」弹框新建标签后经 upsert 原位同步，不整表重取。
 */
export function useArticleTags(options: ArticleTagsOptions) {
  const api = options.api ?? tagsApi
  const all = shallowRef<Tag[]>([])
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref('')
  let generation = 0
  let controller: AbortController | undefined

  async function reload() {
    controller?.abort()
    const id = ++generation
    all.value = []
    error.value = ''
    loaded.value = false
    loading.value = false
    if (!options.contextKey()) return
    const current = new AbortController()
    controller = current
    loading.value = true
    try {
      const items: Tag[] = []
      let cursor: string | undefined
      do {
        const page = await api.list(options.siteId(), { limit: 100, cursor }, current.signal)
        if (id !== generation) return
        items.push(...page.items)
        cursor = page.nextCursor ?? undefined
      } while (cursor)
      all.value = items
      loaded.value = true
    } catch (failure) {
      if (id === generation && !current.signal.aborted) error.value = errorMessage(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  function upsert(tag: Tag) {
    const exists = all.value.some((item) => item.tagId === tag.tagId)
    all.value = exists
      ? all.value.map((item) => (item.tagId === tag.tagId ? tag : item))
      : [...all.value, tag]
  }

  watch(options.contextKey, () => void reload(), { immediate: true, flush: 'sync' })
  onScopeDispose(() => {
    generation++
    controller?.abort()
  })

  const tags = computed(() => all.value.filter((tag) => tag.status !== 'archived'))
  function tagName(tagId: string): string | null {
    return all.value.find((tag) => tag.tagId === tagId)?.name ?? null
  }

  return { tags, loading, loaded, error, reload, tagName, upsert }
}

export type ArticleTagsState = ReturnType<typeof useArticleTags>
