import { readonly, ref } from 'vue'

const revision = ref(0)

/** 每次可能改变积分余额的操作之后加一；侧边栏据此重新读取余额。 */
export const creditsRevision = readonly(revision)

/** 预占、退回或入账积分的操作有结果后调用（包括结果未知的失败）。余额以服务端为准，前端不自行加减。 */
export function creditsChanged() {
  revision.value++
}
