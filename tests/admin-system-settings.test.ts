import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  DEFAULT_ROUND_TIMES,
  monitoringRoundTimesApi,
  type MonitoringRoundTimesSettings,
} from '@/api/monitoringRoundTimes'
import {
  loadMonitoringRoundTimes,
  resetMonitoringRoundTimes,
  setMonitoringRoundTimes,
} from '@/composables/useMonitoringRoundTimes'
import request, { ApiError } from '@/utils/request'
import { routes } from '@/router/routes'
import { actionLabel } from '@/views/Admin/AuditLogs/logic'
import { variantLabel } from '@/views/Admin/Monitoring/logic'
import {
  CONFLICT_CODE,
  NOT_MIGRATED_MESSAGE,
  buildUpdateRequest,
  changedRounds,
  describeSaveFailure,
  formFromSettings,
  hasErrors,
  impactLines,
  isDefault,
  isDirty,
  parseLocalTime,
  ruleLines,
  sameSettings,
  saveSuccessMessage,
  validateForm,
  type RoundTimesForm,
  ROUNDS,
} from '@/views/Admin/SystemSettings/logic'

const settings: MonitoringRoundTimesSettings = {
  mainLocalTime: '12:01',
  updatedAt: '2026-12-16T02:00:00.123456Z',
  updatedBy: '11111111-1111-1111-1111-111111111111',
  updatedByName: '运营管理员',
  defaults: { ...DEFAULT_ROUND_TIMES },
}
const form = (patch: Partial<RoundTimesForm> = {}): RoundTimesForm => ({
  ...formFromSettings(settings),
  ...patch,
})

describe('时刻与本地校验（与后端 MonitoringRoundTimes.Validate 同一组规则）', () => {
  it('只接受两位小时、两位分钟的 HH:mm', () => {
    expect(parseLocalTime('00:05')).toBe(5)
    expect(parseLocalTime(' 23:59 ')).toBe(23 * 60 + 59)
    for (const bad of ['', '9:05', '24:00', '12:60', '12:01:00', 'ab:cd', null, undefined])
      expect(parseLocalTime(bad)).toBeNull()
  })
  it('默认值 12:01；任何合法的整分钟时刻都通过（不再有轮次先后、间隔与最晚时刻规则）', () => {
    expect(DEFAULT_ROUND_TIMES).toEqual({ mainLocalTime: '12:01' })
    expect(hasErrors(validateForm(form()))).toBe(false)
    for (const time of ['00:00', '00:01', '23:59', ' 08:30 '])
      expect(hasErrors(validateForm(form({ mainLocalTime: time })))).toBe(false)
  })
  it('格式与原因错误落到对应字段', () => {
    expect(validateForm(form({ mainLocalTime: '' })).mainLocalTime).toBe(
      '请按 HH:mm 填写每日监控时刻（例如 12:01）。',
    )
    expect(validateForm(form({ mainLocalTime: '9:05' })).mainLocalTime).toContain('HH:mm')
    expect(validateForm(form({ reason: 'x'.repeat(501) })).reason).toBe('原因最多 500 个字符。')
  })
  it('规则说明只讲整分钟与单轮', () => {
    expect(ruleLines().join()).not.toMatch(/凌晨|晚间|相隔|23:00/)
    expect(ruleLines().join()).toContain('每天只有这一轮监控')
  })
})

describe('表单 → PUT 请求体', () => {
  it('带读取时的 updatedAt；原因可选，空白不发送', () => {
    expect(buildUpdateRequest(form({ mainLocalTime: ' 10:30 ' }), settings)).toEqual({
      mainLocalTime: '10:30',
      expectedUpdatedAt: '2026-12-16T02:00:00.123456Z',
    })
    expect(buildUpdateRequest(form({ reason: ' 错开高峰 ' }), settings).reason).toBe('错开高峰')
    expect(buildUpdateRequest(form(), { ...settings, updatedAt: null })).not.toHaveProperty(
      'expectedUpdatedAt',
    )
  })
  it('改了哪个时刻；只改原因不算修改', () => {
    expect(isDirty(form(), settings)).toBe(false)
    expect(isDirty(form({ reason: '只写原因' }), settings)).toBe(false)
    expect(isDirty(form(), null)).toBe(false)
    expect(changedRounds(form({ mainLocalTime: '10:30' }), settings)).toEqual([
      { key: 'mainLocalTime', label: '每日监控时刻', from: '12:01', to: '10:30' },
    ])
    expect(isDefault(form(), settings.defaults)).toBe(true)
    expect(isDefault(form({ mainLocalTime: '00:01' }), settings.defaults)).toBe(false)
  })
  it('确认框说明影响：国内与国外同一时刻，总是提示国内平台在途截止随之调整；不提采集渠道', () => {
    const lines = impactLines()
    expect(lines).toContain('国内平台在途任务的截止时间会随新时刻同步调整（改早不会丢掉一轮）。')
    expect(lines.join()).toContain('从下一个时隙起')
    expect(lines.join()).not.toMatch(/凌晨|晚间|App|官方接口|渠道/)
    expect(ROUNDS[0]!.scope).not.toMatch(/App|官方接口|渠道/)
  })
  it('保存成功提示对齐的计划数与任务数', () => {
    expect(saveSuccessMessage({ settings, alignedPlanCount: 12, adjustedTaskCount: '3' })).toBe(
      '已保存：对齐了 12 个系统监控计划，3 个国内平台任务的截止时间随之调整。',
    )
  })
  it('409 后判断是否被他人修改：时刻或最后修改时间不同即为已修改', () => {
    expect(sameSettings(settings, { ...settings })).toBe(true)
    expect(sameSettings(settings, { ...settings, updatedAt: '2026-12-16T03:00:00Z' })).toBe(false)
    expect(sameSettings(settings, { ...settings, mainLocalTime: '10:30' })).toBe(false)
    expect(sameSettings(null, settings)).toBe(false)
  })
})

describe('错误映射', () => {
  const error = (status: number, code: string, message = '后端原文') =>
    new ApiError(message, status, code)
  it('400 规则错误显示后端说明；原因超长落到原因字段', () => {
    expect(
      describeSaveFailure(
        error(400, 'MONITORING_ROUND_TIMES_INVALID', '时刻须为整分钟（HH:mm）。'),
      ),
    ).toEqual({ kind: 'invalid', message: '时刻须为整分钟（HH:mm）。' })
    expect(describeSaveFailure(error(400, 'INVALID_REASON'))).toEqual({
      kind: 'field',
      field: 'reason',
      message: '后端原文',
    })
  })
  it('409 归为冲突（重新读取）；503 视为未迁移 087；其他错误沿用请求层文案', () => {
    expect(describeSaveFailure(error(409, CONFLICT_CODE))).toEqual({ kind: 'conflict' })
    expect(describeSaveFailure(error(503, 'MONITORING_ROUND_TIMES_SCHEMA_NOT_MIGRATED'))).toEqual({
      kind: 'notMigrated',
      message: NOT_MIGRATED_MESSAGE,
    })
    expect(NOT_MIGRATED_MESSAGE).toContain('数据库未迁移 087')
    expect(NOT_MIGRATED_MESSAGE).toContain('默认时刻 12:01 运行')
    expect(NOT_MIGRATED_MESSAGE).not.toMatch(/00:05|21:11/)
    expect(describeSaveFailure(error(403, 'ADMIN_REQUIRED'))).toEqual({
      kind: 'alert',
      message: '后端原文',
    })
  })
})

describe('接口、共享时刻与路由', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    resetMonitoringRoundTimes()
  })
  it('后台 GET / PUT 与租户只读 GET 的路径', async () => {
    const get = vi.spyOn(request, 'get').mockResolvedValue(settings)
    const put = vi.spyOn(request, 'put').mockResolvedValue({
      settings,
      alignedPlanCount: 0,
      adjustedTaskCount: 0,
    })
    await monitoringRoundTimesApi.getSettings()
    expect(get).toHaveBeenCalledWith('/admin/system-settings/monitoring-round-times', {
      signal: undefined,
    })
    const body = buildUpdateRequest(form(), settings)
    await monitoringRoundTimesApi.saveSettings(body)
    expect(put).toHaveBeenCalledWith('/admin/system-settings/monitoring-round-times', body)
    await monitoringRoundTimesApi.get()
    expect(get).toHaveBeenLastCalledWith('/monitoring/round-times', { signal: undefined })
  })
  it('租户侧读取：成功后会话内缓存；失败时退回默认值且不抛错', async () => {
    const custom = { mainLocalTime: '10:30' }
    const failing = vi
      .spyOn(request, 'get')
      .mockRejectedValue(new ApiError('网络错误', 0, 'NETWORK_ERROR'))
    await expect(loadMonitoringRoundTimes()).resolves.toEqual(DEFAULT_ROUND_TIMES)
    failing.mockResolvedValue(custom)
    await expect(loadMonitoringRoundTimes()).resolves.toEqual(custom)
    await expect(loadMonitoringRoundTimes()).resolves.toEqual(custom)
    expect(failing).toHaveBeenCalledTimes(2)
    // 后台保存成功后直接写入共享值。
    setMonitoringRoundTimes({ mainLocalTime: '11:00' })
    await expect(loadMonitoringRoundTimes()).resolves.toEqual({ mainLocalTime: '11:00' })
    expect(failing).toHaveBeenCalledTimes(2)
  })
  it('任务监控的计划种类：现役系统计划附当前时刻；已停用的计划只取时隙键里的时刻', () => {
    const custom = { mainLocalTime: '10:30' }
    expect(variantLabel('main', custom)).toBe('主计划 10:30')
    expect(variantLabel('domestic', custom)).toBe('国内平台计划 10:30')
    expect(variantLabel('app', custom)).toBe('App 计划（已停用）')
    expect(variantLabel('night', custom)).toBe('凌晨计划（已停用）')
    expect(variantLabel('app_evening', custom)).toBe('App 晚间计划（已停用）')
    expect(variantLabel('night', custom, '20261215T0005')).toBe('凌晨计划（已停用） 00:05')
    expect(variantLabel('app_evening', null, '20261215T2111')).toBe('App 晚间计划（已停用） 21:11')
    expect(variantLabel('main', null, '20261215T1201')).toBe('主计划')
    expect(variantLabel('custom', custom)).toBe('自定义')
    expect(variantLabel('main')).toBe('主计划')
    expect(variantLabel('unknown')).toBe('unknown')
  })
  it('/admin/system-settings 挂在后台下，要求系统管理员；审计动作有中文名', () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    const route = router.resolve('/admin/system-settings')
    expect(route.name).toBe('AdminSystemSettings')
    expect(route.meta).toMatchObject({
      title: '系统设置',
      sidebar: 'admin',
      requiresSystemAdmin: true,
    })
    expect(actionLabel('monitoring_round_times.update')).toBe('每日监控时刻')
  })
})
