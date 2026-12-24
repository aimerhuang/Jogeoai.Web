import { describe, expect, it } from 'vitest'
import { LEGACY_QUERY_KEYS, withoutLegacyQuery } from '@/utils/legacyQuery'

describe('旧链接的采集渠道参数', () => {
  it('六个旧参数都被清掉，其余筛选、快照与重复参数原样保留', () => {
    const kept = {
      engine: ['kimi', 'doubao'],
      from: '2026-12-01',
      to: '2026-12-07',
      promptId: 'p1',
      parentSnapshotToken: 'parent',
      tag: '品牌词',
    }
    const legacy = Object.fromEntries(LEGACY_QUERY_KEYS.map((key) => [key, 'app']))
    expect(Object.keys(legacy).sort()).toEqual([
      'captureMode',
      'channel',
      'collectionScope',
      'device',
      'evidenceClass',
      'provider',
    ])
    expect(withoutLegacyQuery({ ...kept, ...legacy })).toEqual(kept)
  })
  it('collectionScope=all 同样清掉；只有旧参数时返回空 query', () => {
    expect(withoutLegacyQuery({ collectionScope: 'all', engine: 'kimi' })).toEqual({
      engine: 'kimi',
    })
    expect(withoutLegacyQuery({ collectionScope: 'all' })).toEqual({})
  })
  it('没有旧参数返回 null（不改写地址）；页面可追加自己的旧键；不修改传入对象', () => {
    expect(withoutLegacyQuery({ engine: 'kimi' })).toBeNull()
    expect(withoutLegacyQuery({})).toBeNull()
    const query = { status: 'pending', device: 'android', q: 'x' }
    expect(withoutLegacyQuery(query, ['status'])).toEqual({ q: 'x' })
    expect(query).toEqual({ status: 'pending', device: 'android', q: 'x' })
  })
})
