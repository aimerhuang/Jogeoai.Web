import { onScopeDispose, readonly, ref, shallowRef, watch } from 'vue'
import type { CursorPage, CursorParams } from '@/types'
import { errorMessage } from '@/utils/request'
export interface PageParams extends CursorParams {
  snapshotToken?: string
}
type Page<T> = CursorPage<T> & { meta?: { snapshotToken?: string } }

export function useCursorList<T>(
  key: () => string,
  fetcher: (params: PageParams, signal: AbortSignal) => Promise<Page<T>>,
) {
  const items = shallowRef<T[]>([])
  const nextCursor = ref<string | null>(null)
  const loading = ref(false)
  const error = ref('')
  const failure = shallowRef<unknown>()
  const snapshotToken = ref<string>()
  let generation = 0
  let controller: AbortController | undefined
  async function fetchPage(reset = false) {
    if (!reset && (loading.value || !nextCursor.value)) return
    if (reset) {
      controller?.abort()
      generation++
      items.value = []
      nextCursor.value = null
      snapshotToken.value = undefined
      loading.value = false
    }
    error.value = ''
    failure.value = undefined
    if (!key()) return
    const id = generation
    controller = new AbortController()
    const signal = controller.signal
    loading.value = true
    try {
      const page = await fetcher(
        {
          limit: 20,
          cursor: nextCursor.value ?? undefined,
          snapshotToken: snapshotToken.value,
        },
        signal,
      )
      if (id !== generation) return
      items.value = reset ? page.items : [...items.value, ...page.items]
      nextCursor.value = page.nextCursor
      snapshotToken.value = page.meta?.snapshotToken
    } catch (reason) {
      if (id === generation && !signal.aborted) {
        error.value = errorMessage(reason)
        failure.value = reason
      }
    } finally {
      if (id === generation) loading.value = false
    }
  }
  const reload = () => fetchPage(true)
  const loadMore = () => fetchPage(false)
  watch(
    key,
    () => {
      void reload()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    generation++
    controller?.abort()
  })
  return {
    items,
    nextCursor,
    loading,
    error,
    failure,
    snapshotToken: readonly(snapshotToken),
    reload,
    loadMore,
  }
}
