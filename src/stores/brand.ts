import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { brandApi } from '@/api/brand'
import { useUserStore } from './user'
import { preferences } from '@/utils/storage'
import { errorMessage } from '@/utils/request'
import type { Brand } from '@/types'

export const useBrandStore = defineStore('brand', () => {
  const user = useUserStore()
  const brandList = ref<Brand[]>([])
  const currentBrandId = ref('')
  const currentBrand = computed(
    () => brandList.value.find((item) => item.siteId === currentBrandId.value) ?? null,
  )
  const loading = ref(false)
  const error = ref('')
  let generation = 0
  let controller: AbortController | undefined
  const preferenceKey = () => `brand:${user.userInfo?.userId}:${user.tenantId}`
  function reset() {
    generation++
    controller?.abort()
    brandList.value = []
    currentBrandId.value = ''
    loading.value = false
    error.value = ''
  }
  watch(() => user.contextKey, reset, { flush: 'sync' })
  function setCurrentBrand(siteId: string) {
    if (!brandList.value.some((item) => item.siteId === siteId)) return
    currentBrandId.value = siteId
    // 只读视角：品牌选择只写本标签页的只读状态，不把别人租户的 ID 写进 localStorage。
    if (user.adminView) user.setAdminViewSite(siteId)
    else preferences.set(preferenceKey(), siteId)
  }
  async function loadBrandList() {
    controller?.abort()
    const id = ++generation
    if (!user.tenantId) {
      reset()
      return
    }
    controller = new AbortController()
    const signal = controller.signal
    loading.value = true
    error.value = ''
    try {
      const items: Brand[] = []
      const visited = new Set<string>()
      let cursor: string | undefined
      do {
        const page = await brandApi.list({ limit: 100, cursor }, signal)
        if (id !== generation) return
        items.push(...page.items.filter((item) => item.status === 'active'))
        cursor = page.nextCursor ?? undefined
        if (cursor && visited.has(cursor)) throw new Error('品牌分页异常，请刷新后重试。')
        if (cursor) visited.add(cursor)
      } while (cursor)
      brandList.value = items
      const preferred =
        currentBrandId.value ||
        (user.adminView ? user.adminView.siteId : preferences.get(preferenceKey()))
      const selected = items.find((item) => item.siteId === preferred) ?? items[0]
      currentBrandId.value = ''
      if (selected) setCurrentBrand(selected.siteId)
    } catch (failure) {
      if (id === generation && !signal.aborted) error.value = errorMessage(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }
  function addBrand(brand: Brand) {
    brandList.value = [...brandList.value.filter((item) => item.siteId !== brand.siteId), brand]
    setCurrentBrand(brand.siteId)
  }
  function updateBrand(brand: Brand) {
    brandList.value = brandList.value.map((item) => (item.siteId === brand.siteId ? brand : item))
  }
  return {
    brandList,
    currentBrandId,
    currentBrand,
    loading,
    error,
    loadBrandList,
    setCurrentBrand,
    addBrand,
    updateBrand,
    reset,
  }
})
