import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { errorMessage } from '@/utils/request'

export function useResource<T>(key: () => string, fetcher: (signal: AbortSignal) => Promise<T>) {
  const data = shallowRef<T>()
  const loading = ref(false)
  const error = ref('')
  let generation = 0
  let controller: AbortController | undefined
  async function reload() {
    controller?.abort()
    const id = ++generation
    data.value = undefined
    error.value = ''
    loading.value = false
    if (!key()) return
    controller = new AbortController()
    const signal = controller.signal
    loading.value = true
    try {
      const result = await fetcher(signal)
      if (id === generation) data.value = result
    } catch (failure) {
      if (id === generation && !signal.aborted) error.value = errorMessage(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }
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
  return { data, loading, error, reload }
}
