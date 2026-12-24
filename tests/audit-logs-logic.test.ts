import { describe, expect, it } from 'vitest'
import { ApiError } from '@/utils/request'
import type { AuditLog } from '@/api/auditLogs'
import {
  actionLabel,
  actorDisplay,
  auditErrorMessage,
  buildQuery,
  diffFields,
  EMPTY_FILTERS,
  filterTags,
  filtersFromQuery,
  filtersKey,
  filtersToQuery,
  formatAuditTime,
  formatValue,
  hasFilters,
  normalizeFilters,
  rangeToQuery,
  removeFilter,
  shortId,
  targetTypeLabel,
  tenantDisplay,
  withActor,
  withTenant,
  ACTION_OPTIONS,
  TARGET_TYPE_OPTIONS,
} from '@/views/Admin/AuditLogs/logic'

const U1 = '3f2b9c1e-0000-4000-8000-000000000001'
const U2 = '3f2b9c1e-0000-4000-8000-000000000002'
const T1 = '7a1b9c1e-0000-4000-8000-0000000000aa'
const NOW = new Date('2026-12-10T04:00:00Z') // 北京时间 12:00
const row = (overrides: Partial<AuditLog> = {}): AuditLog => ({
  id: 'e1',
  occurredAt: '2026-12-10T03:00:00Z',
  actor: { userId: U1, displayName: '王芳', email: 'wf@example.com' },
  action: 'plan_code.revoke',
  targetType: 'plan_code',
  targetId: 'c1',
  tenantId: null,
  tenantName: null,
  reason: null,
  clientIp: null,
  userAgent: null,
  before: null,
  after: null,
  ...overrides,
})

describe('中文名', () => {
  it('20 个动作与 12 种目标类型有中文名，未知值显示原文', () => {
    expect(ACTION_OPTIONS).toHaveLength(20)
    // 国内平台主备渠道与切换时刻（迁移 093）；历史动作名不变，目标类型未知时显示原文。
    expect(actionLabel('collection_route.set')).toBe('主备渠道修改')
    expect(actionLabel('collection_route_settings.set')).toBe('切换时刻修改')
    expect(actionLabel('feature_flag.collection_channel.set')).toBe('采集渠道开关')
    expect(targetTypeLabel('collection_route')).toBe('collection_route')
    // 任务监控「全局补采」（2026-12-17）：目标沿用 feature_flag。
    expect(actionLabel('collection.global_backfill_today')).toBe('全局补采')
    // 后台「系统设置」的每日监控时刻（迁移 087）：目标沿用 feature_flag。
    expect(actionLabel('monitoring_round_times.update')).toBe('每日监控时刻')
    // 后台「登录方式」（迁移 085）：目标沿用 feature_flag。
    expect(actionLabel('auth_provider.google.update')).toBe('谷歌登录配置')
    // 模型配置「补采今日」：目标沿用 feature_flag。
    expect(actionLabel('collection.model_backfill_today')).toBe('模型补采今日')
    expect(ACTION_OPTIONS).toContainEqual({
      value: 'collection.model_backfill_today',
      label: '模型补采今日',
    })
    expect(TARGET_TYPE_OPTIONS).toHaveLength(12)
    // 后台「系统告警」（迁移 095）。
    expect(actionLabel('system_alert.resolve')).toBe('处理系统告警')
    expect(actionLabel('system_alert.reopen')).toBe('重新打开系统告警')
    expect(targetTypeLabel('system_alert')).toBe('系统告警')
    // 跨租户只读视角：目标类型 impersonation 显示「只读视角」，进入（含续期）与退出各一个动作。
    expect(targetTypeLabel('impersonation')).toBe('只读视角')
    expect(actionLabel('impersonation.view_start')).toBe('进入只读视角')
    expect(actionLabel('impersonation.view_end')).toBe('退出只读视角')
    expect(ACTION_OPTIONS.map((item) => item.value)).toEqual(
      expect.arrayContaining(['impersonation.view_start', 'impersonation.view_end']),
    )
    expect(TARGET_TYPE_OPTIONS).toContainEqual({ value: 'impersonation', label: '只读视角' })
    expect(targetTypeLabel('collector')).toBe('采集')
    expect(targetTypeLabel('citation_domain')).toBe('来源域名')
    expect(actionLabel('citation_domain.approve')).toBe('通过来源域名')
    // 安卓网页采集下线后，网页绑定与网页平台的动作不再有写入方，也不再有中文名。
    expect(actionLabel('web_binding.batch_approve')).toBe('web_binding.batch_approve')
    expect(actionLabel('web_platform.pause')).toBe('web_platform.pause')
    expect(actionLabel('plan_code.revoke')).toBe('作废卡密')
    expect(actionLabel('user.disable')).toBe('user.disable')
    expect(targetTypeLabel('plan_code')).toBe('卡密')
    expect(targetTypeLabel('widget')).toBe('widget')
  })
  it('操作人：名称 → 邮箱 → 已删除用户；租户：名称 → 缩短 ID → 无', () => {
    expect(actorDisplay({ userId: U1, displayName: '王芳', email: 'a@b.c' })).toEqual({
      label: '王芳',
      deleted: false,
    })
    expect(actorDisplay({ userId: U1, displayName: ' ', email: 'a@b.c' }).label).toBe('a@b.c')
    expect(actorDisplay({ userId: U1, displayName: null, email: null })).toEqual({
      label: '已删除用户',
      deleted: true,
    })
    expect(tenantDisplay({ tenantId: T1, tenantName: '示例团队' })).toBe('示例团队')
    expect(tenantDisplay({ tenantId: T1, tenantName: null })).toBe(shortId(T1))
    expect(tenantDisplay({ tenantId: null, tenantName: null })).toBeNull()
  })
})

describe('筛选与 URL', () => {
  it('往返转换保持一致，默认值不写入 URL', () => {
    expect(filtersToQuery(EMPTY_FILTERS)).toEqual({})
    const filters = normalizeFilters({
      ...EMPTY_FILTERS,
      action: 'credit.grant',
      targetType: 'tenant',
      targetId: 'abc',
      actorUserId: U1,
      tenantId: T1,
      range: { from: '2026-12-01', to: '2026-12-05' },
    })
    const query = filtersToQuery(filters)
    expect(query).toEqual({
      action: 'credit.grant',
      targetType: 'tenant',
      targetId: 'abc',
      actor: U1,
      tenant: T1,
      from: '2026-12-01',
      to: '2026-12-05',
    })
    expect(filtersFromQuery(query)).toEqual(filters)
    expect(filtersToQuery({ ...EMPTY_FILTERS, range: { preset: '30d' } })).toEqual({
      preset: '30d',
    })
    expect(filtersFromQuery({ preset: '30d' }).range).toEqual({ preset: '30d' })
  })
  it('非法值被丢弃：坏 GUID、未知 preset、非法日期、大写或带空格的动作码', () => {
    const parsed = filtersFromQuery({
      actor: 'not-a-guid',
      tenant: '123',
      preset: 'forever',
      from: '2026-13-40',
      to: '2026-12-01',
      action: 'Bad Action',
      targetType: ['a'],
    })
    expect(parsed).toEqual(EMPTY_FILTERS)
    expect(filtersFromQuery({ from: '2026-12-05', to: '2026-12-01' }).range).toBeNull()
    // 未知但格式合法的动作码保留（后端以后可能新增）
    expect(filtersFromQuery({ action: 'user.disable' }).action).toBe('user.disable')
  })
  it('只看我的与点选操作人互斥', () => {
    const both = normalizeFilters({
      ...EMPTY_FILTERS,
      mine: true,
      actorUserId: U1,
      actorLabel: 'x',
    })
    expect(both.actorUserId).toBeNull()
    expect(both.actorLabel).toBeNull()
    expect(filtersToQuery(both)).toEqual({ mine: '1' })
    expect(filtersFromQuery({ mine: '1', actor: U1 }).actorUserId).toBeNull()
    const mineRow = row({ actor: { userId: U2, displayName: '我', email: null } })
    expect(withActor({ ...EMPTY_FILTERS }, mineRow.actor, U2)).toMatchObject({
      mine: true,
      actorUserId: null,
    })
    expect(withActor({ ...EMPTY_FILTERS, mine: true }, row().actor, U2)).toMatchObject({
      mine: false,
      actorUserId: U1,
      actorLabel: '王芳',
    })
    expect(
      withActor(EMPTY_FILTERS, { userId: U1, displayName: null, email: null }, U2).actorLabel,
    ).toBeNull()
  })
  it('targetType 为空时清空 targetId；移除目标标签同时清掉两者', () => {
    expect(normalizeFilters({ ...EMPTY_FILTERS, targetId: 'abc' }).targetId).toBe('')
    expect(filtersFromQuery({ targetId: 'abc' }).targetId).toBe('')
    expect(filtersToQuery({ ...EMPTY_FILTERS, targetType: 'plan_code', targetId: ' c1 ' })).toEqual(
      {
        targetType: 'plan_code',
        targetId: 'c1',
      },
    )
    const removed = removeFilter(
      { ...EMPTY_FILTERS, targetType: 'plan_code', targetId: 'c1' },
      'target',
    )
    expect(removed.targetType).toBeNull()
    expect(removed.targetId).toBe('')
  })
  it('列表 key 随筛选变化，名称标签不参与；hasFilters 反映是否有筛选', () => {
    const a = { ...EMPTY_FILTERS, actorUserId: U1, actorLabel: '甲' }
    expect(filtersKey(a)).toBe(filtersKey({ ...a, actorLabel: '乙' }))
    expect(filtersKey(a)).not.toBe(filtersKey(EMPTY_FILTERS))
    expect(hasFilters(EMPTY_FILTERS)).toBe(false)
    expect(hasFilters({ ...EMPTY_FILTERS, mine: true })).toBe(true)
  })
  it('点选租户记下名称；无租户的行不改变筛选', () => {
    expect(withTenant(EMPTY_FILTERS, row())).toBe(EMPTY_FILTERS)
    expect(withTenant(EMPTY_FILTERS, row({ tenantId: T1, tenantName: '示例团队' }))).toMatchObject({
      tenantId: T1,
      tenantLabel: '示例团队',
    })
  })
  it('标签：名称优先，其次已加载行，最后缩短 ID；未知动作显示原文', () => {
    const items = [row({ tenantId: T1, tenantName: '示例团队' })]
    const filters = normalizeFilters({
      ...EMPTY_FILTERS,
      action: 'user.disable',
      mine: false,
      actorUserId: U1,
      tenantId: T1,
      range: { preset: '7d' },
    })
    const labels = filterTags(filters, items, '12/04–12/10').map((tag) => tag.label)
    expect(labels).toEqual([
      '动作：user.disable',
      '操作人：王芳',
      '团队：示例团队',
      '时间：12/04–12/10',
    ])
    expect(filterTags(filters, []).map((tag) => tag.label)).toEqual([
      '动作：user.disable',
      `操作人：${shortId(U1)}`,
      `团队：${shortId(T1)}`,
    ])
    expect(filterTags({ ...EMPTY_FILTERS, mine: true }).map((tag) => tag.key)).toEqual(['mine'])
  })
})

describe('查询参数与时间', () => {
  it('每种筛选单独与组合都生成正确参数，空条件不发送', () => {
    expect(buildQuery(EMPTY_FILTERS, U2, NOW)).toEqual({})
    expect(buildQuery({ ...EMPTY_FILTERS, action: 'plan.update' }, U2, NOW)).toEqual({
      action: 'plan.update',
    })
    expect(buildQuery({ ...EMPTY_FILTERS, mine: true }, U2, NOW)).toEqual({ actorUserId: U2 })
    expect(buildQuery({ ...EMPTY_FILTERS, mine: true }, null, NOW)).toEqual({})
    expect(buildQuery({ ...EMPTY_FILTERS, actorUserId: U1, tenantId: T1 }, U2, NOW)).toEqual({
      actorUserId: U1,
      tenantId: T1,
    })
    expect(buildQuery({ ...EMPTY_FILTERS, targetId: 'c1' }, U2, NOW)).toEqual({})
    expect(
      buildQuery(
        {
          ...EMPTY_FILTERS,
          action: 'plan_code.revoke',
          targetType: 'plan_code',
          targetId: 'c1',
          range: { from: '2026-12-01', to: '2026-12-05' },
        },
        U2,
        NOW,
      ),
    ).toEqual({
      action: 'plan_code.revoke',
      targetType: 'plan_code',
      targetId: 'c1',
      from: '2026-12-01T00:00:00+08:00',
      to: '2026-12-06T00:00:00+08:00',
    })
  })
  it('区间按北京时间自然日：起始日含、结束日取次日零点（跨月、跨年）', () => {
    expect(rangeToQuery(null)).toEqual({})
    expect(rangeToQuery({ from: '2026-12-31', to: '2026-12-31' })).toEqual({
      from: '2026-12-31T00:00:00+08:00',
      to: '2027-01-01T00:00:00+08:00',
    })
    expect(rangeToQuery({ from: '2026-02-27', to: '2026-02-28' }).to).toBe(
      '2026-03-01T00:00:00+08:00',
    )
  })
  it('快捷项按北京时间当天计算，不受 UTC 日期影响', () => {
    // 2026-12-10T20:00Z = 北京时间 12-11 04:00
    const late = new Date('2026-12-10T20:00:00Z')
    const { from, to } = rangeToQuery({ preset: '7d' }, late)
    expect(to).toBe('2026-12-12T00:00:00+08:00')
    expect(from).toMatch(/^2026-12-0\dT00:00:00\+08:00$/)
  })
  it('请求序列化把 + 编码成 %2B，后端不会把它当空格', async () => {
    const axios = (await import('axios')).default
    // 与 src/utils/request.ts 相同的序列化配置（paramsSerializer: { indexes: null }）。
    const instance = axios.create({ paramsSerializer: { indexes: null } })
    const seen = instance.getUri({
      url: '/admin/audit-logs',
      params: buildQuery(
        { ...EMPTY_FILTERS, range: { from: '2026-12-01', to: '2026-12-01' } },
        null,
      ),
    })
    expect(seen).toContain('from=2026-12-01T00:00:00%2B08:00')
    expect(seen).toContain('to=2026-12-02T00:00:00%2B08:00')
    expect(seen).not.toContain('+08')
  })
  it('时间显示为北京时间，精确到秒；无法解析时原样返回', () => {
    const text = formatAuditTime('2026-12-10T16:30:05Z') // 北京 12-11 00:30:05
    expect(text).toContain('12')
    expect(text).toMatch(/00:30:05/)
    expect(text).toContain('11')
    expect(formatAuditTime('oops')).toBe('oops')
  })
})

describe('before / after 对比', () => {
  it('两边都有：changed / unchanged / afterOnly / beforeOnly，after 的 key 在前', () => {
    const diff = diffFields(
      { enabled: false, same: 1, gone: 'x', nested: { a: 1 } },
      { enabled: true, same: 1, fresh: 2, nested: { a: 2 } },
    )
    expect(diff.mode).toBe('fields')
    if (diff.mode !== 'fields') return
    expect(diff.rows.map((item) => [item.key, item.kind])).toEqual([
      ['enabled', 'changed'],
      ['same', 'unchanged'],
      ['fresh', 'afterOnly'],
      ['nested', 'changed'],
      ['gone', 'beforeOnly'],
    ])
  })
  it('作废卡密：before 多记的批次与套餐不标为移除', () => {
    const diff = diffFields(
      { status: 'unused', planCode: 'basic', batchId: 'b' },
      { status: 'revoked' },
    )
    expect(diff.mode === 'fields' && diff.rows.map((item) => [item.key, item.kind])).toEqual([
      ['status', 'changed'],
      ['planCode', 'beforeOnly'],
      ['batchId', 'beforeOnly'],
    ])
  })
  it('只有 after 整体新增，只有 before 整体移除，都没有则 empty', () => {
    const added = diffFields(null, { planCode: 'pro', quantity: 3 })
    expect(added.mode === 'fields' && added.rows.map((item) => item.kind)).toEqual([
      'added',
      'added',
    ])
    const removed = diffFields({ a: 1 }, undefined)
    expect(removed.mode === 'fields' && removed.rows.map((item) => item.kind)).toEqual(['removed'])
    expect(diffFields(null, null)).toEqual({ mode: 'empty' })
  })
  it('值为 null 的字段仍是已存在的字段；非对象时退化为原始 JSON 并排', () => {
    const diff = diffFields({ a: null }, { a: 1 })
    expect(diff.mode === 'fields' && diff.rows[0]).toMatchObject({ kind: 'changed', before: null })
    expect(diffFields([1, 2], { a: 1 })).toEqual({ mode: 'raw', before: [1, 2], after: { a: 1 } })
    expect(diffFields('text', null)).toEqual({ mode: 'raw', before: 'text', after: null })
  })
  it('值展示：标量原样，null 为 null，嵌套按 JSON 缩进', () => {
    expect(formatValue('a')).toBe('a')
    expect(formatValue(3)).toBe('3')
    expect(formatValue(false)).toBe('false')
    expect(formatValue(null)).toBe('null')
    expect(formatValue(undefined)).toBe('')
    expect(formatValue({ a: [1] })).toBe('{\n  "a": [\n    1\n  ]\n}')
  })
})

describe('错误提示', () => {
  const apiError = (status: number, code: string) => new ApiError('后端原文', status, code)
  it('503 与 4 个 400 错误码使用中文提示，其余沿用后端消息', () => {
    expect(auditErrorMessage(apiError(503, 'ADMIN_AUDIT_SCHEMA_NOT_MIGRATED'))).toContain(
      '迁移 072',
    )
    expect(auditErrorMessage(apiError(400, 'INVALID_TIME_RANGE'))).toContain('时间区间无效')
    expect(auditErrorMessage(apiError(400, 'INVALID_TARGET_TYPE'))).toContain('目标类型')
    expect(auditErrorMessage(apiError(400, 'INVALID_CURSOR'))).toContain('翻页位置已失效')
    expect(auditErrorMessage(apiError(400, 'INVALID_LIMIT'))).toBe('后端原文')
    expect(auditErrorMessage(new Error('boom'))).toBe('boom')
  })
})
