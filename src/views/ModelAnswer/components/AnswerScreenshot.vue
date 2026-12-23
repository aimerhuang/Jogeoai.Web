<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Camera, ExternalLink, Loader2, Maximize2, Minimize2 } from 'lucide-vue-next'
import { monitoringApi } from '@/api/answer'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  createScreenshotLoader,
  screenshotDimensions,
  screenshotDisplay,
  screenshotImageClass,
  type ScreenshotView,
} from '../screenshot'

/**
 * 回答的长截图：stored 时在模型回答下方直接显示缩略图，点击在弹窗里看完整大图。原图经请求库以 Blob 读取
 * （带租户或只读视角请求头，<img src> 发不了头），缩略图与大图共用同一份；pending 只显示一行说明；none / null 不渲染。
 * 切换回答或卸载时取消在途请求并回收 Blob URL。
 */
const props = defineProps<{
  siteId: string
  checkId: string
  status: string
  screenshot?: ScreenshotView | null
}>()

const display = computed(() =>
  screenshotDisplay({ status: props.status, screenshot: props.screenshot }),
)
const dimensions = computed(() => screenshotDimensions(props.screenshot))

// 读图时取当时的 siteId / checkId；换回答会先 reset()，迟到的响应被丢弃。
const loader = createScreenshotLoader({
  fetch: (signal) => monitoringApi.recordScreenshot(props.siteId, props.checkId, signal),
})
const state = loader.state
const open = ref(false)
// 默认「适应宽度」（只缩小不放大）；「原始尺寸」时按像素宽度显示，容器横向滚动。
// 按钮文字写的是点击后的效果，不另加 aria-pressed（两者同时变化时读屏含义相反）。
const original = ref(false)

function start() {
  loader.reset()
  open.value = false
  original.value = false
  if (display.value === 'stored') void loader.load()
}
onMounted(start)
watch(() => [props.siteId, props.checkId, display.value] as const, start)
</script>

<template>
  <p v-if="display === 'pending'" class="text-xs text-muted-foreground" role="status">
    截图上传中或未上传
  </p>

  <section
    v-else-if="display === 'stored'"
    class="rounded-xl border bg-muted/30 px-4 py-3"
    aria-label="回答截图"
  >
    <h3 class="flex items-center gap-2 text-sm font-medium">
      <Camera class="size-4 shrink-0 text-primary" aria-hidden="true" />
      回答截图
      <span class="text-xs font-normal text-muted-foreground">(1)</span>
    </h3>

    <div
      v-if="state.phase === 'error'"
      class="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
      role="alert"
    >
      <span class="min-w-0 flex-1">{{ state.message }}</span>
      <Button variant="outline" size="sm" @click="loader.load">重试</Button>
    </div>

    <!-- 长截图高宽比常在 7 倍以上，整张缩进卡片会看不清：按宽度铺满并显示顶部，完整内容在弹窗里看。 -->
    <button
      v-else-if="state.phase === 'loaded'"
      type="button"
      class="mt-3 block h-60 w-full max-w-sm cursor-zoom-in overflow-hidden rounded-xl border bg-white transition-shadow outline-none hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50"
      aria-label="查看完整截图"
      @click="open = true"
    >
      <img
        :src="state.url"
        alt="回答截图缩略图"
        decoding="async"
        class="size-full object-cover object-top"
      />
    </button>

    <div
      v-else
      class="mt-3 flex h-60 w-full max-w-sm items-center justify-center gap-2 rounded-xl border bg-white text-xs text-muted-foreground"
      role="status"
    >
      <Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
      正在加载截图…
    </div>

    <Dialog v-if="state.phase === 'loaded'" v-model:open="open">
      <DialogContent :aria-describedby="undefined" class="max-h-[92vh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-3xl">
        <DialogHeader class="pr-8">
          <DialogTitle>回答截图</DialogTitle>
          <div class="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="sm" @click="original = !original">
              <component :is="original ? Minimize2 : Maximize2" />
              {{ original ? '适应宽度' : '原始尺寸' }}
            </Button>
            <Button as-child variant="ghost" size="sm">
              <a :href="state.url" target="_blank" rel="noopener">
                <ExternalLink />
                新标签页打开
              </a>
            </Button>
          </div>
        </DialogHeader>
        <div class="min-h-0 min-w-0 overflow-auto overscroll-contain rounded-lg border bg-muted/30">
          <img
            :src="state.url"
            alt="回答长截图"
            decoding="async"
            :width="dimensions?.width"
            :height="dimensions?.height"
            class="block h-auto"
            :class="screenshotImageClass(original)"
          />
        </div>
      </DialogContent>
    </Dialog>
  </section>
</template>
