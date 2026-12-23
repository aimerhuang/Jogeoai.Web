import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { onboardingApi } from '@/api/onboarding'
import { useUserStore } from './user'
import type { Schema } from '@/types'

export const useOnboardingStore = defineStore('onboarding', () => {
  const user = useUserStore()
  const summary = ref<Schema<'OnboardingSummaryView'> | null>(null)
  const required = computed(() => summary.value?.required === true)
  let loadedKey = ''
  let pending: Promise<void> | undefined
  let controller: AbortController | undefined
  function reset() {
    controller?.abort()
    pending = undefined
    loadedKey = ''
    summary.value = null
  }
  watch(() => user.contextKey, reset, { flush: 'sync' })
  async function load(force = false) {
    if (!user.userInfo || !user.tenantId) return
    const key = user.contextKey
    if (!force && loadedKey === key) return
    if (pending) return pending
    controller = new AbortController()
    const signal = controller.signal
    const task = (async () => {
      const value = await onboardingApi.summary(signal)
      if (key !== user.contextKey || signal.aborted) return
      summary.value = value
      loadedKey = key
    })()
    pending = task
    try {
      await task
    } finally {
      if (pending === task) pending = undefined
    }
  }
  return { summary, required, load, reset }
})
