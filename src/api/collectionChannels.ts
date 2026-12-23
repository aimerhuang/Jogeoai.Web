import type { Schema } from '@/types'
import request from '@/utils/request'

/**
 * 采集渠道代码：api = 国内官方接口，app = 国内原生 App，web = 国内大模型网页端（网页节点，迁移 091，默认关闭）。
 * 后端仍可能返回 cloro_android（遗留开关），页面只展示 api、app 与 web，见 ModelConfig 的 channelRows。
 */
export type CollectionChannelCode = Schema<'CollectionChannelView'>['channel']
/** 一个采集渠道的全局开关（系统管理员视图）。 */
export type CollectionChannel = Schema<'CollectionChannelView'>
export type CollectionChannelList = Schema<'CollectionChannelListView'>
export type CollectionChannelUpdate = Schema<'CollectionChannelUpdateRequest'>

const basePath = '/admin/collection-channels'

/**
 * 采集渠道全局开关（系统管理员）；非管理员 401 / 403（ADMIN_REQUIRED），未迁移 060 时 503
 * COLLECTION_CHANNEL_SCHEMA_NOT_MIGRATED（此时后端视同两个渠道都开启）。与 057 模型显示开关叠加生效。
 */
export const collectionChannelsApi = {
  list: (signal?: AbortSignal) => request.get<CollectionChannelList>(basePath, { signal }),
  /**
   * 未知渠道 404 CHANNEL_NOT_FOUND；expectedUpdatedAt 过期时 409 COLLECTION_CHANNEL_CONFLICT；
   * 未执行 091 时写入 web 503 WEB_CHANNEL_SCHEMA_NOT_MIGRATED。打开 web 后立即对全部租户生效。
   */
  update: (channel: CollectionChannelCode, body: CollectionChannelUpdate, signal?: AbortSignal) =>
    request.put<CollectionChannel>(`${basePath}/${encodeURIComponent(channel)}`, body, { signal }),
}
