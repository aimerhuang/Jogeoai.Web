import { onScopeDispose, ref, shallowRef } from 'vue'
import { sourcesApi, type OwnedDomainList } from '@/api/sources'
import { errorMessage } from '@/utils/request'
import { isConfigConflict, normalizeNote } from './domainLogic'

export interface OwnedDomainsOptions {
  /** 空串表示没有可用上下文（不请求）。 */
  contextKey: () => string
  siteId: () => string
  api?: Pick<
    typeof sourcesApi,
    'ownedDomains' | 'addOwnedDomain' | 'setOwnedDomainNote' | 'removeOwnedDomain'
  >
}

/**
 * 自有域名列表与写操作。增删成功的响应就是刷新后的列表，先直接替换（拿到新的 configVersion），再按 GET 的
 * 统计口径（collectionScope=all）重读一次：写接口返回的统计不带采集范围，与 GET 可能不同。版本冲突（409 CONFIG_VERSION_CONFLICT）
 * 时重新读取列表并把错误抛给调用方提示。刷新时保留旧数据（不闪空），失败只在没有数据时显示错误页。
 * 卸载（含换品牌整页重建）后迟到的响应一律忽略。
 */
export function useOwnedDomains(options: OwnedDomainsOptions) {
  const api = options.api ?? sourcesApi
  const data = shallowRef<OwnedDomainList | null>(null)
  const loading = ref(false)
  const error = ref('')
  let generation = 0
  let controller: AbortController | undefined
  let disposed = false

  async function reload(): Promise<void> {
    controller?.abort()
    const id = ++generation
    error.value = ''
    if (!options.contextKey()) {
      loading.value = false
      return
    }
    const current = new AbortController()
    controller = current
    loading.value = true
    try {
      const result = await api.ownedDomains(options.siteId(), current.signal)
      if (id === generation) data.value = result
    } catch (failure) {
      if (id === generation && !current.signal.aborted) error.value = errorMessage(failure)
    } finally {
      if (id === generation) loading.value = false
    }
  }

  /** 写操作完成：用响应替换列表，并让进行中的读取作废（它读到的是写入前的数据）。 */
  function apply(result: OwnedDomainList) {
    if (disposed) return
    controller?.abort()
    generation++
    loading.value = false
    error.value = ''
    data.value = result
    void reload()
  }

  async function guard<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task()
    } catch (failure) {
      if (isConfigConflict(failure) && !disposed) await reload()
      throw failure
    }
  }

  async function add(domain: string, note: string): Promise<void> {
    const version = data.value?.configVersion
    if (version == null) throw new Error('自有域名尚未加载完成，请稍后重试。')
    const result = await guard(() =>
      api.addOwnedDomain(options.siteId(), {
        domain: domain.trim().toLowerCase(),
        note: normalizeNote(note),
        expectedVersion: version,
      }),
    )
    apply(result)
  }

  async function remove(domain: string): Promise<void> {
    const version = data.value?.configVersion
    if (version == null) throw new Error('自有域名尚未加载完成，请稍后重试。')
    const result = await guard(() => api.removeOwnedDomain(options.siteId(), domain, version))
    apply(result)
  }

  /** 修改备注：只替换该域名的 note，不改版本与统计。 */
  async function setNote(domain: string, note: string): Promise<void> {
    const result = await api.setOwnedDomainNote(options.siteId(), domain, normalizeNote(note))
    const current = data.value
    if (disposed || !current) return
    data.value = {
      ...current,
      items: current.items.map((item) =>
        item.domain === domain ? { ...item, note: result.note ?? null } : item,
      ),
    }
    // 进行中的读取可能在保存前发出，返回旧备注会覆盖刚保存的值：作废它并重读。
    if (loading.value) void reload()
  }

  onScopeDispose(() => {
    disposed = true
    generation++
    controller?.abort()
  })

  void reload()

  return { data, loading, error, reload, add, remove, setNote }
}
