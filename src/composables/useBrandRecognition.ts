import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { brandApi } from '@/api/brand'
import { ApiError, errorMessage } from '@/utils/request'
import type { Schema } from '@/types'
import {
  brandRecognitionSource,
  brandSourceError,
  mergeRecognizedBrand,
  type BrandDraft,
} from '@/utils/brandCreation'

/** 有空字段却什么都没补上时的唯一提示。 */
export const BRAND_NOT_FOUND_NOTICE = '未找到可补全的品牌资料，请手动填写。'

/**
 * 以草稿联网搜索识别并只补全空字段；人工修改、租户和生命周期变化会丢弃迟到响应。
 * 服务端的 warnings 不展示（2026-12-15 用户决定）：补上就直接填入、不额外提示，补不上只显示「未找到」。
 */
export function useBrandRecognition(
  draft: Ref<BrandDraft>,
  contextKey: () => string,
  canEdit: () => boolean,
) {
  const busy = ref(false),
    error = ref(''),
    notice = ref('')
  const sources = ref<Schema<'BrandRecognitionSource'>[]>([])
  let revision = 0,
    applying = false,
    disposed = false
  let controller: AbortController | undefined
  function cancel() {
    revision++
    controller?.abort()
    busy.value = false
  }
  watch(
    draft,
    () => {
      if (applying) return
      if (busy.value) notice.value = '内容已修改，本次识别已取消。'
      cancel()
    },
    { deep: true, flush: 'sync' },
  )
  watch(
    contextKey,
    () => {
      cancel()
      error.value = ''
      notice.value = ''
      sources.value = []
    },
    { flush: 'sync' },
  )
  watch(
    canEdit,
    (allowed) => {
      if (!allowed) cancel()
    },
    { flush: 'sync' },
  )
  async function recognize() {
    if (disposed || busy.value || !canEdit()) return
    const source = brandRecognitionSource(draft.value)
    error.value = brandSourceError(source)
    if (error.value) return
    cancel()
    const expected = revision,
      context = contextKey()
    controller = new AbortController()
    const signal = controller.signal
    busy.value = true
    notice.value = ''
    sources.value = []
    const hadEmptyField = Object.values(draft.value).some((value) => !value.trim())
    try {
      const result = await brandApi.recognize(
        {
          name: source.name || null,
          aliases: source.aliases.length ? source.aliases : null,
          description: source.description || null,
          url: source.url || null,
        },
        signal,
      )
      if (
        disposed ||
        signal.aborted ||
        expected !== revision ||
        contextKey() !== context ||
        !canEdit()
      )
        return
      const merged = mergeRecognizedBrand(draft.value, result)
      applying = true
      draft.value = merged.draft
      applying = false
      sources.value = merged.filled ? result.sources : []
      notice.value = !merged.filled && hadEmptyField ? BRAND_NOT_FOUND_NOTICE : ''
    } catch (failure) {
      if (!disposed && !signal.aborted && expected === revision && contextKey() === context) {
        // 服务端没有任何可用资料（422）与「补不上」是同一件事，显示同一句；其他失败仍提示原因并可重试。
        if (failure instanceof ApiError && failure.code === 'BRAND_SOURCE_UNAVAILABLE')
          notice.value = BRAND_NOT_FOUND_NOTICE
        else error.value = `${errorMessage(failure)} 已填内容已保留，可以重试或直接创建品牌。`
      }
    } finally {
      applying = false
      if (expected === revision) busy.value = false
    }
  }
  function cancelByUser() {
    cancel()
    notice.value = '识别已取消，已填内容已保留。'
  }
  onScopeDispose(() => {
    disposed = true
    cancel()
  })
  return {
    busy,
    error,
    notice,
    sources,
    recognize,
    cancel: cancelByUser,
  }
}
