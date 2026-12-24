import { getCurrentScope, onScopeDispose, shallowRef } from 'vue'
import type { Schema } from '@/types'
import { ApiError, errorMessage } from '@/utils/request'

/** 回答详情里的长截图存证（迁移 086；这条回答没有存证能力或未迁移时为 null，页面不显示截图入口）。 */
export type ScreenshotView = Schema<'AppScreenshotView'>

/**
 * 详情区要显示的截图状态：只看采集成功的回答。stored 显示「回答截图」区块，pending 显示一行说明；
 * none、null、缺失与其他未知值都不渲染。
 */
export function screenshotDisplay(detail: {
  status: string
  screenshot?: ScreenshotView | null
}): 'stored' | 'pending' | null {
  if (detail.status !== 'succeeded') return null
  const status = detail.screenshot?.status
  return status === 'stored' || status === 'pending' ? status : null
}

function positiveInteger(value: unknown): number | null {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

/** 像素宽高；任一缺失或不是正整数时为 null（不给 <img> 写尺寸属性）。 */
export function screenshotDimensions(
  view: ScreenshotView | null | undefined,
): { width: number; height: number } | null {
  const width = positiveInteger(view?.width)
  const height = positiveInteger(view?.height)
  return width && height ? { width, height } : null
}

/**
 * 图片的显示方式：「适应宽度」只缩小不放大（窄长图按原宽居中，不会被拉宽成几万像素高）；
 * 「原始尺寸」按像素宽度显示，超出时由外层容器横向滚动。
 */
export function screenshotImageClass(original: boolean): string {
  return original ? 'max-w-none' : 'mx-auto max-w-full'
}

/** 读图失败文案：404 与 503 用固定文案，其余用请求库给出的文案。 */
export function screenshotErrorText(failure: unknown): string {
  if (failure instanceof ApiError) {
    if (failure.status === 404) return '截图不存在或无权访问'
    if (failure.status === 503) return '截图服务暂不可用'
  }
  return errorMessage(failure)
}

/** 响应声明了类型却不是图片（如网关错页）时不显示。 */
export const SCREENSHOT_NOT_IMAGE_MESSAGE = '截图格式无法识别'

export type ScreenshotLoadState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'loaded'; url: string }
  | { phase: 'error'; message: string }

/**
 * 加载原图：只有调用 load() 才请求（stored 的回答在组件挂载后调用）。成功后用 Blob URL 显示；
 * reset() 取消在途请求、回收 Blob URL 并回到 idle，迟到的响应被丢弃。
 * 在组件 setup 中创建时，组件卸载自动 reset()；切换回答时由调用方 reset()。
 */
export function createScreenshotLoader(options: {
  fetch: (signal: AbortSignal) => Promise<Blob>
  createUrl?: (blob: Blob) => string
  revokeUrl?: (url: string) => void
}) {
  const createUrl = options.createUrl ?? ((blob: Blob) => URL.createObjectURL(blob))
  const revokeUrl = options.revokeUrl ?? ((url: string) => URL.revokeObjectURL(url))
  const state = shallowRef<ScreenshotLoadState>({ phase: 'idle' })
  let generation = 0
  let controller: AbortController | null = null
  let objectUrl: string | null = null

  function reset() {
    generation += 1
    controller?.abort()
    controller = null
    if (objectUrl) revokeUrl(objectUrl)
    objectUrl = null
    state.value = { phase: 'idle' }
  }

  async function load() {
    if (state.value.phase === 'loading' || state.value.phase === 'loaded') return
    reset()
    const current = generation
    const request = new AbortController()
    controller = request
    state.value = { phase: 'loading' }
    try {
      const blob = await options.fetch(request.signal)
      if (current !== generation) return
      if (blob.type && !blob.type.toLowerCase().startsWith('image/'))
        throw new Error(SCREENSHOT_NOT_IMAGE_MESSAGE)
      objectUrl = createUrl(blob)
      state.value = { phase: 'loaded', url: objectUrl }
    } catch (failure) {
      // 已取消或已换成别的回答：丢弃，不覆盖当前状态。
      if (current !== generation) return
      state.value = { phase: 'error', message: screenshotErrorText(failure) }
    } finally {
      if (controller === request) controller = null
    }
  }

  if (getCurrentScope()) onScopeDispose(reset)
  return { state, load, reset }
}
