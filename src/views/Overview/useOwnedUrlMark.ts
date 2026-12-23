import { onScopeDispose, ref } from 'vue'
import { toast } from 'vue-sonner'
import type { CitationUrl } from '@/api/citationDomains'
import { contentApi, type OwnedUrlMarkResult } from '@/api/content'
import { errorMessage } from '@/utils/request'
import { ownedUrlToast } from './domainDetail'

export interface OwnedUrlMarkDependencies {
  siteId: () => string
  /** 写入成功后刷新（文章排行原位重拉当前页）；完成前该行保持忙碌。 */
  onChanged: (result: OwnedUrlMarkResult) => void | Promise<void>
  api?: Pick<typeof contentApi, 'markOwnedUrl' | 'unmarkOwnedUrl'>
  notify?: (message: string) => void
  notifyError?: (message: string) => void
}

/** 标记请求体：url 原样，title 去空白后为空则不传（服务端回退 URL）。 */
export function ownedUrlMarkBody(row: Pick<CitationUrl, 'url' | 'title'>): {
  url: string
  title?: string
} {
  const title = row.title?.trim()
  return title ? { url: row.url, title } : { url: row.url }
}

/**
 * 文章排行「标记 / 移除」自有：非自有 → POST content/owned-urls，自有 → DELETE …/{urlHash}。
 * 同一行进行中再次点击忽略；成功提示并等刷新完成后才解除忙碌，失败提示错误、行状态不变。
 * 组件卸载后仍提示结果（写入已生效），但不再刷新。
 */
export function useOwnedUrlMark(deps: OwnedUrlMarkDependencies) {
  const api = deps.api ?? contentApi
  const notify = deps.notify ?? ((message: string) => toast.success(message))
  const notifyError = deps.notifyError ?? ((message: string) => toast.error(message))
  /** 进行中的 urlHash。 */
  const pending = ref<ReadonlySet<string>>(new Set())
  let disposed = false
  onScopeDispose(() => {
    disposed = true
  })

  async function toggle(row: Pick<CitationUrl, 'url' | 'urlHash' | 'title' | 'isMine'>) {
    const key = row.urlHash
    if (!key || pending.value.has(key)) return
    pending.value = new Set([...pending.value, key])
    try {
      const siteId = deps.siteId()
      const result = row.isMine
        ? await api.unmarkOwnedUrl(siteId, key)
        : await api.markOwnedUrl(siteId, ownedUrlMarkBody(row))
      notify(ownedUrlToast(result.isMine))
      if (!disposed) await deps.onChanged(result)
    } catch (failure) {
      notifyError(errorMessage(failure))
    } finally {
      const next = new Set(pending.value)
      next.delete(key)
      pending.value = next
    }
  }

  return { pending, toggle }
}
