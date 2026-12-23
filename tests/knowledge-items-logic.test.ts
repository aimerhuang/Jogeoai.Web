import { describe, expect, it } from 'vitest'
import type { BrandKnowledgeItem, BrandKnowledgeItemList } from '@/api/knowledgeItems'
import { ApiError } from '@/utils/request'
import {
  DIMENSION_KEYS,
  DIMENSIONS,
  dimensionMeta,
  isDimension,
} from '@/views/Knowledge/dimensions'
import {
  BRAND_INTRO_IMPORT_TITLE,
  brandIntroImportForm,
  canManageItem,
  canWriteKnowledge,
  characterCount,
  dimensionFromQuery,
  dimensionToQuery,
  emptyItemForm,
  filterItems,
  itemFormFrom,
  itemFormValid,
  itemSourceMarker,
  itemSyncFailed,
  KNOWLEDGE_ITEM_ERROR_TEXT,
  knowledgeItemErrorText,
  needsBoardRefresh,
  normalizeBoard,
  quotaReached,
  remainingQuota,
  removeItem,
  sameItemForm,
  SYNC_FAILED_TEXT,
  toInt,
  toItemWrite,
  upsertItem,
  validateItemForm,
} from '@/views/Knowledge/logic'

function item(overrides: Partial<BrandKnowledgeItem> = {}): BrandKnowledgeItem {
  return {
    itemId: 'item-1',
    siteId: 'site-1',
    dimension: 'brand_intro',
    title: '标题',
    content: '内容',
    sourceKind: 'manual',
    sourceUrl: null,
    sourceExcerpt: null,
    syncStatus: 'synced',
    version: 1,
    createdBy: 'user-1',
    updatedBy: 'user-1',
    createdAt: '2026-11-03T01:00:00Z',
    updatedAt: '2026-11-03T01:00:00Z',
    ...overrides,
  }
}

describe('dimension metadata', () => {
  it('lists the 6 backend dimensions in fixed order with Chinese labels', () => {
    expect(DIMENSION_KEYS).toEqual([
      'brand_intro',
      'selling_point',
      'audience',
      'differentiator',
      'product_service',
      'faq',
    ])
    expect(DIMENSIONS.map((meta) => meta.label)).toEqual([
      '品牌介绍',
      '核心卖点',
      '目标人群',
      '差异化优势',
      '产品/服务',
      '常见问题',
    ])
    expect(DIMENSIONS.map((meta) => meta.order)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('carries the PRD §4.2 hints, an icon and a full badge class for every dimension', () => {
    expect(dimensionMeta('faq').hint).toBe('标题写问题，内容写回答')
    expect(dimensionMeta('selling_point').hint).toBe('用户最该记住的 1 个卖点，一条写一个')
    for (const meta of DIMENSIONS) {
      expect(meta.hint.length).toBeGreaterThan(0)
      expect(meta.icon).toBeTruthy()
      expect(meta.badgeClass).toMatch(/^bg-\S+ text-\S+ ring-1 ring-\S+$/)
    }
    // 六个维度共用中性徽标，靠图标区分。
    expect(new Set(DIMENSIONS.map((meta) => meta.badgeClass)).size).toBe(1)
    expect(new Set(DIMENSIONS.map((meta) => meta.icon)).size).toBe(6)
  })

  it('falls back to a neutral badge for unknown keys', () => {
    expect(isDimension('brand_intro')).toBe(true)
    expect(isDimension('BrandIntro')).toBe(false)
    expect(dimensionMeta('custom').label).toBe('custom')
    expect(dimensionMeta(null).label).toBe('—')
    expect(dimensionMeta('custom').order).toBe(6)
  })
})

describe('board list', () => {
  const list: BrandKnowledgeItemList = {
    items: [
      item({ itemId: 'f', dimension: 'faq', createdAt: '2026-11-01T00:00:00Z' }),
      item({ itemId: 'p2', dimension: 'product_service', createdAt: '2026-11-02T00:00:00Z' }),
      item({ itemId: 'p1', dimension: 'product_service', createdAt: '2026-11-01T00:00:00Z' }),
      item({ itemId: 'b', dimension: 'brand_intro', createdAt: '2026-11-03T00:00:00Z' }),
    ],
    counts: { brand_intro: 1, product_service: '2', faq: 1 },
    total: '4',
    limit: 50,
  }

  it('normalizes counts to all 6 keys, numeric strings to numbers and sorts by dimension then createdAt', () => {
    const board = normalizeBoard(list)
    expect(board.items.map((entry) => entry.itemId)).toEqual(['b', 'p1', 'p2', 'f'])
    expect(board.counts).toEqual({
      brand_intro: 1,
      selling_point: 0,
      audience: 0,
      differentiator: 0,
      product_service: 2,
      faq: 1,
    })
    expect(board.total).toBe(4)
    expect(board.limit).toBe(50)
    expect(normalizeBoard({ items: [], counts: {}, total: 0, limit: '' as never }).limit).toBe(50)
  })

  it('recomputes counts after local upsert / remove and filters by dimension', () => {
    const board = normalizeBoard(list)
    const added = upsertItem(board, item({ itemId: 'a', dimension: 'audience' }))
    expect(added.total).toBe(5)
    expect(added.counts.audience).toBe(1)
    expect(added.items.map((entry) => entry.itemId)).toEqual(['b', 'a', 'p1', 'p2', 'f'])

    const moved = upsertItem(added, item({ itemId: 'a', dimension: 'faq' }))
    expect(moved.counts.audience).toBe(0)
    expect(moved.counts.faq).toBe(2)
    expect(moved.total).toBe(5)

    const removed = removeItem(moved, 'p1')
    expect(removed.counts.product_service).toBe(1)
    expect(removed.total).toBe(4)
    expect(removed.limit).toBe(50)

    expect(filterItems(board.items, 'product_service').map((entry) => entry.itemId)).toEqual([
      'p1',
      'p2',
    ])
    expect(filterItems(board.items, '')).toHaveLength(4)
  })

  it('parses int32 values that arrive as strings', () => {
    expect(toInt('12')).toBe(12)
    expect(toInt(3)).toBe(3)
    expect(toInt('abc')).toBe(0)
    expect(toInt(undefined, 50)).toBe(50)
  })
})

describe('?dimension= query', () => {
  it('accepts only known dimensions', () => {
    expect(dimensionFromQuery({ dimension: 'faq' })).toBe('faq')
    expect(dimensionFromQuery({ dimension: ['audience', 'faq'] })).toBe('audience')
    expect(dimensionFromQuery({ dimension: ' faq ' })).toBe('faq')
    expect(dimensionFromQuery({ dimension: 'products' })).toBe('')
    expect(dimensionFromQuery({})).toBe('')
  })

  it('writes the dimension and keeps unrelated keys; 全部 removes the key', () => {
    expect(dimensionToQuery('faq', { other: '1' })).toEqual({ other: '1', dimension: 'faq' })
    expect(dimensionToQuery('', { other: '1', dimension: 'faq' })).toEqual({ other: '1' })
  })
})

describe('quota', () => {
  it('computes the remaining quota and the full state', () => {
    expect(remainingQuota(6, 50)).toBe(44)
    expect(remainingQuota(50, 50)).toBe(0)
    expect(remainingQuota(52, 50)).toBe(0)
    expect(quotaReached(49, 50)).toBe(false)
    expect(quotaReached(50, 50)).toBe(true)
  })
})

describe('form', () => {
  it('requires dimension, title 1–100 and content 1–2000 characters (code points)', () => {
    expect(validateItemForm(emptyItemForm())).toEqual({
      dimension: '请选择维度',
      title: '请填写标题',
      content: '请填写内容',
    })
    const ok = { dimension: 'faq' as const, title: 'a'.repeat(100), content: 'b'.repeat(2000) }
    expect(itemFormValid(ok)).toBe(true)
    expect(validateItemForm({ ...ok, title: 'a'.repeat(101) }).title).toBe('标题最多 100 字')
    expect(validateItemForm({ ...ok, content: 'b'.repeat(2001) }).content).toBe('内容最多 2000 字')
    expect(validateItemForm({ ...ok, title: '   ' }).title).toBe('请填写标题')
    // emoji 记 1 字，与后端 EnumerateRunes 一致
    expect(characterCount('😀'.repeat(3))).toBe(3)
    expect(itemFormValid({ ...ok, content: '😀'.repeat(2000) })).toBe(true)
  })

  it('normalizes the write like the backend and ignores whitespace-only edits in dirty checks', () => {
    expect(
      toItemWrite({ dimension: 'audience', title: '  学生   党 ', content: '\r\n第一行\r\n' }),
    ).toEqual({ dimension: 'audience', title: '学生 党', content: '第一行' })
    const base = itemFormFrom(item({ title: '标题', content: '内容' }))
    expect(sameItemForm(base, { ...base, title: ' 标题 ' })).toBe(true)
    expect(sameItemForm(base, { ...base, dimension: 'faq' })).toBe(false)
    expect(sameItemForm(base, { ...base, content: '内容2' })).toBe(false)
  })

  it('prefills the brand intro import with the fixed title and truncated description', () => {
    const form = brandIntroImportForm(`  ${'介'.repeat(2100)}  `)
    expect(form.dimension).toBe('brand_intro')
    expect(form.title).toBe(BRAND_INTRO_IMPORT_TITLE)
    expect(form.title).toBe('品牌定位与介绍')
    expect(characterCount(form.content)).toBe(2000)
    expect(brandIntroImportForm(null).content).toBe('')
  })
})

describe('permissions', () => {
  it('lets owner/admin/member write and keeps viewer read-only', () => {
    expect(canWriteKnowledge('owner')).toBe(true)
    expect(canWriteKnowledge('admin')).toBe(true)
    expect(canWriteKnowledge('member')).toBe(true)
    expect(canWriteKnowledge('viewer')).toBe(false)
    expect(canWriteKnowledge(undefined)).toBe(false)
  })

  it('lets members manage only their own items', () => {
    expect(canManageItem('owner', 'someone', 'me')).toBe(true)
    expect(canManageItem('admin', 'someone', 'me')).toBe(true)
    expect(canManageItem('member', 'me', 'me')).toBe(true)
    expect(canManageItem('member', 'someone', 'me')).toBe(false)
    expect(canManageItem('member', 'me', null)).toBe(false)
    expect(canManageItem('member', '', '')).toBe(false)
    expect(canManageItem('viewer', 'me', 'me')).toBe(false)
  })
})

describe('source and sync markers', () => {
  it('marks url and migrated sources with a safe URL; manual has no marker', () => {
    expect(itemSourceMarker(item())).toBeNull()
    expect(
      itemSourceMarker(item({ sourceKind: 'url', sourceUrl: 'https://example.com/p' })),
    ).toEqual({ label: '网址识别', url: 'https://example.com/p' })
    expect(itemSourceMarker(item({ sourceKind: 'url', sourceUrl: 'javascript:alert(1)' }))).toEqual(
      { label: '网址识别', url: null },
    )
    expect(itemSourceMarker(item({ sourceKind: 'migrated', sourceUrl: null }))).toEqual({
      label: '由产品信息迁移',
      url: null,
    })
  })

  it('flags failed sync with the retry hint', () => {
    expect(itemSyncFailed(item({ syncStatus: 'failed' }))).toBe(true)
    expect(itemSyncFailed(item({ syncStatus: 'pending' }))).toBe(false)
    expect(SYNC_FAILED_TEXT).toBe('未能进入知识库，编辑后会重试')
  })
})

describe('error messages', () => {
  const codes = [
    'KNOWLEDGE_ITEM_NOT_FOUND',
    'KNOWLEDGE_ITEM_VALIDATION',
    'KNOWLEDGE_ITEM_TITLE_CONFLICT',
    'KNOWLEDGE_ITEM_LIMIT',
    'KNOWLEDGE_ITEM_STALE',
    'KNOWLEDGE_ITEM_SYNC_FAILED',
    'KNOWLEDGE_EXTRACT_NOT_FOUND',
    'KNOWLEDGE_EXTRACT_IN_PROGRESS',
    'KNOWLEDGE_EXTRACT_NOT_READY',
    'KNOWLEDGE_EXTRACT_EXPIRED',
    'KNOWLEDGE_EXTRACT_STATE_CONFLICT',
    'KNOWLEDGE_EXTRACT_RATE_LIMITED',
    'KNOWLEDGE_EXTRACT_NOT_CONFIGURED',
    'KNOWLEDGE_LINK_UNREADABLE',
    'KNOWLEDGE_EXTRACT_SOURCE_TOO_SHORT',
    'KNOWLEDGE_EXTRACT_INVALID_OUTPUT',
    'KNOWLEDGE_EXTRACT_RETRYABLE',
    'KNOWLEDGE_EXTRACT_TIMEOUT',
    'KNOWLEDGE_EXTRACT_FAILED',
  ]

  it('maps every backend KNOWLEDGE_ITEM_* / KNOWLEDGE_EXTRACT_* code to Chinese', () => {
    for (const code of codes) {
      expect(KNOWLEDGE_ITEM_ERROR_TEXT[code], code).toMatch(/[一-鿿]/)
      expect(knowledgeItemErrorText(code)).toBe(KNOWLEDGE_ITEM_ERROR_TEXT[code])
    }
  })

  it('maps ApiError codes, prefers specific backend messages for conflicts and falls back to the message', () => {
    expect(knowledgeItemErrorText(new ApiError('x', 409, 'KNOWLEDGE_ITEM_LIMIT'))).toBe(
      KNOWLEDGE_ITEM_ERROR_TEXT.KNOWLEDGE_ITEM_LIMIT,
    )
    expect(
      knowledgeItemErrorText(
        new ApiError(
          '「常见问题」维度下已存在标题为「保修」的知识。',
          409,
          'KNOWLEDGE_ITEM_TITLE_CONFLICT',
        ),
      ),
    ).toBe('「常见问题」维度下已存在标题为「保修」的知识。')
    expect(knowledgeItemErrorText(new ApiError('', 409, 'KNOWLEDGE_ITEM_TITLE_CONFLICT'))).toBe(
      KNOWLEDGE_ITEM_ERROR_TEXT.KNOWLEDGE_ITEM_TITLE_CONFLICT,
    )
    expect(knowledgeItemErrorText(new ApiError('后端消息', 500, 'HTTP_500'))).toBe('后端消息')
    expect(knowledgeItemErrorText('UNKNOWN_CODE')).toBe('UNKNOWN_CODE')
  })

  it('refreshes the board only for stale / missing / limit errors', () => {
    expect(needsBoardRefresh(new ApiError('', 409, 'KNOWLEDGE_ITEM_STALE'))).toBe(true)
    expect(needsBoardRefresh(new ApiError('', 404, 'KNOWLEDGE_ITEM_NOT_FOUND'))).toBe(true)
    expect(needsBoardRefresh(new ApiError('', 409, 'KNOWLEDGE_ITEM_LIMIT'))).toBe(true)
    expect(needsBoardRefresh(new ApiError('', 409, 'KNOWLEDGE_ITEM_TITLE_CONFLICT'))).toBe(false)
    expect(needsBoardRefresh(new Error('network'))).toBe(false)
  })
})
