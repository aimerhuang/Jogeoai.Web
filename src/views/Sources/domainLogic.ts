// 「自有域名」标签页的纯函数：域名输入校验、备注校验、搜索、前端分页、错误文案。
import type { OwnedDomain } from '@/api/sources'
import { ApiError, errorMessage } from '@/utils/request'

/** 备注上限（后端 SourceManagementRules.NoteMaxLength）。 */
export const NOTE_MAX_LENGTH = 100
export const DOMAIN_PAGE_SIZES = [10, 20, 50] as const
export const DEFAULT_DOMAIN_PAGE_SIZE = 10
/** 主机名最长 253 字符。 */
const DOMAIN_MAX_LENGTH = 253

const codePoints = (value: string) => [...value].length

/** 去一个前导 www.，与后端 CitationDomainRules.CanonicalHost 的比较口径一致。 */
export function canonicalHost(domain: string): string {
  const value = domain.trim().toLowerCase().replace(/\.$/, '')
  return value.startsWith('www.') ? value.slice(4) : value
}

/**
 * 添加域名的输入校验：只接受主机名（不含协议、端口、路径、参数、空白或 @），至少有一个点；
 * 已是本品牌的主域名或附加域名（只差一个前导 www. 也算）时报错。规范化（IDN 转 ASCII 等）以服务端为准。
 */
export function domainInputError(value: string, existing: readonly string[] = []): string {
  const domain = value.trim().toLowerCase()
  if (!domain) return '请输入域名'
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(domain) || domain.includes('//'))
    return '只需填写主域名，不要包含 http:// 或 https://'
  if (/[/?#]/.test(domain)) return '域名不能包含路径或参数'
  if (/:\d*$/.test(domain) || domain.includes(':')) return '域名不能包含端口'
  if (/[\s@]/.test(domain)) return '域名格式无效'
  if (domain.length > DOMAIN_MAX_LENGTH) return '域名过长'
  const labels = domain.replace(/\.$/, '').split('.')
  if (labels.length < 2 || labels.some((label) => !label || label.length > 63))
    return '请输入完整的域名，例如 example.com'
  if (labels.some((label) => label.startsWith('-') || label.endsWith('-'))) return '域名格式无效'
  const host = canonicalHost(domain)
  if (existing.some((item) => canonicalHost(item) === host)) return '该域名已是自有域名'
  return ''
}

/** 备注：去首尾空白后最多 100 字（按字符计）。 */
export function noteError(note: string): string {
  return codePoints(note.trim()) > NOTE_MAX_LENGTH ? `备注不能超过 ${NOTE_MAX_LENGTH} 字` : ''
}

/** 备注规范化：空白视为清空（null）。 */
export function normalizeNote(note: string): string | null {
  const value = note.trim()
  return value ? value : null
}

/** 按域名或备注搜索（不区分大小写）。 */
export function filterDomains(items: readonly OwnedDomain[], query: string): OwnedDomain[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...items]
  return items.filter(
    (item) => item.domain.toLowerCase().includes(q) || (item.note ?? '').toLowerCase().includes(q),
  )
}

export interface PageSlice<T> {
  rows: T[]
  /** 0 起的页码（已夹到有效范围）。 */
  page: number
  pages: number
  /** 「显示 from–to / total」，没有数据时 from = to = 0。 */
  from: number
  to: number
  total: number
}

export function paginate<T>(items: readonly T[], page: number, size: number): PageSlice<T> {
  const total = items.length
  const pages = Math.max(1, Math.ceil(total / Math.max(1, size)))
  const current = Math.min(Math.max(0, Math.floor(page) || 0), pages - 1)
  const start = current * size
  const rows = items.slice(start, start + size)
  return {
    rows,
    page: current,
    pages,
    from: rows.length ? start + 1 : 0,
    to: start + rows.length,
    total,
  }
}

/** 品牌配置版本冲突：需要重新读取列表后再操作。 */
export function isConfigConflict(failure: unknown): boolean {
  return failure instanceof ApiError && failure.code === 'CONFIG_VERSION_CONFLICT'
}

/** 自有域名写操作的错误码 → 中文文案；未列出的沿用后端 message。 */
export function domainErrorText(failure: unknown): string {
  if (failure instanceof ApiError) {
    switch (failure.code) {
      case 'CONFIG_VERSION_CONFLICT':
        return '品牌配置已被其他人修改，已刷新为最新数据，请重新操作。'
      case 'CONFIG_VERSION_REQUIRED':
        return '缺少品牌配置版本，请刷新后重试。'
      case 'OWNED_DOMAIN_EXISTS':
        return '该域名已是自有域名。'
      case 'SUBJECT_TERM_CONFLICT':
        return '该域名与竞品或其他品牌配置重复，不能添加为自有域名。'
      case 'INVALID_DOMAIN':
        return '域名格式无效：只需填写主域名，不含协议、端口、路径或参数。'
      case 'PRIMARY_DOMAIN_LOCKED':
        return '主域名不能在这里删除，请在团队管理 · 品牌管理中修改。'
      case 'OWNED_DOMAIN_NOTES_SCHEMA_NOT_MIGRATED':
        return '备注功能尚未启用（服务端未完成升级），请稍后再试。'
      case 'CONTENT_FORBIDDEN':
        return '当前角色不能修改自有域名。'
    }
  }
  return errorMessage(failure)
}
