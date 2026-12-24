import request from '@/utils/request'
import type { Schema } from '@/types'

/** 终端；兼容字段 reportedWebProbeSeconds（网页探测间隔）前端不读，类型里去掉。 */
export type Terminal = Omit<Schema<'AppNodeView'>, 'reportedWebProbeSeconds'>
export type Device = Schema<'AppDeviceView'>
export type Binding = Schema<'AppBindingAdminView'>
export type EnrollmentCode = Schema<'AppEnrollmentCodeView'>
export type EnrollmentReveal = Schema<'AppEnrollmentReveal'>
/**
 * 采集参数：全局的心跳间隔，含范围、默认值与最后修改人。响应里的网页探测间隔
 * （webProbeIntervalSeconds / webProbeIntervalRange）是兼容字段，前端不读，类型里去掉。
 */
export type RuntimeSettings = Omit<
  Schema<'CollectorRuntimeSettingsResponse'>,
  'webProbeIntervalSeconds' | 'webProbeIntervalRange'
>
/** 保存时只提交心跳间隔；兼容字段 webProbeIntervalSeconds 省略时后端保留库内原值。 */
export type RuntimeSettingsUpdate = Omit<
  Schema<'CollectorRuntimeSettingsUpdateRequest'>,
  'webProbeIntervalSeconds'
>

const root = '/admin/collector-app'
const runtimeSettingsPath = '/admin/collector-runtime-settings'
const nodePath = (id: string) => `${root}/nodes/${encodeURIComponent(id)}`

export const collectorDevicesApi = {
  nodes: (signal?: AbortSignal) => request.get<Terminal[]>(`${root}/nodes`, { signal }),
  devices: (signal?: AbortSignal) => request.get<Device[]>(`${root}/devices`, { signal }),
  /** 省略 nodeId 时返回全部终端的绑定。 */
  bindings: (nodeId?: string, signal?: AbortSignal) =>
    request.get<Binding[]>(`${root}/bindings`, { params: nodeId ? { nodeId } : {}, signal }),
  setBindingEnabled: (id: string, enabled: boolean) =>
    request.post<Schema<'AppBindingChange'>>(
      `${root}/bindings/${encodeURIComponent(id)}/${enabled ? 'resume' : 'disable'}`,
    ),
  codes: (signal?: AbortSignal) =>
    request.get<EnrollmentCode[]>(`${root}/enrollment-codes`, { signal, params: { limit: 200 } }),
  createCode: (body: Schema<'AppEnrollRequest'>) =>
    request.post<EnrollmentReveal>(`${root}/enrollment-codes`, body),
  reauthorize: (id: string, body: Schema<'AppReauthorizeRequest'>) =>
    request.post<EnrollmentReveal>(`${nodePath(id)}/enrollment-codes`, body),
  revokeCode: (id: string) =>
    request.post<Schema<'AppEnrollmentMutation'>>(
      `${root}/enrollment-codes/${encodeURIComponent(id)}/revoke`,
    ),
  rename: (id: string, name: string) =>
    request.put<Schema<'AppNodeChange'>>(`${nodePath(id)}/name`, {
      name,
    } satisfies Schema<'AppRenameRequest'>),
  setQuota: (id: string, maxDevices: number) =>
    request.put<Schema<'AppNodeChange'>>(`${nodePath(id)}/max-devices`, {
      maxDevices,
    } satisfies Schema<'AppNodeMaxDevicesRequest'>),
  setNodeEnabled: (id: string, enabled: boolean) =>
    request.post<Schema<'AppNodeChange'>>(`${nodePath(id)}/${enabled ? 'resume' : 'disable'}`),
  revokeCredential: (id: string) =>
    request.post<Schema<'AppNodeChange'>>(`${nodePath(id)}/revoke-credential`),
  /**
   * 采集参数（系统管理员）；非管理员 403 ADMIN_REQUIRED，后端未执行迁移 068 时 503
   * COLLECTOR_RUNTIME_SCHEMA_NOT_MIGRATED（此时采集端按默认值运行）。
   */
  runtimeSettings: (signal?: AbortSignal) =>
    request.get<RuntimeSettings>(runtimeSettingsPath, { signal }),
  /**
   * 心跳间隔必填且须为范围内的整数，否则 400 INVALID_RUNTIME_SETTINGS；expectedUpdatedAt 与当前最后修改时间
   * 不一致时 409 COLLECTOR_RUNTIME_SETTINGS_CONFLICT。
   */
  saveRuntimeSettings: (body: RuntimeSettingsUpdate) =>
    request.put<RuntimeSettings>(runtimeSettingsPath, body),
}
