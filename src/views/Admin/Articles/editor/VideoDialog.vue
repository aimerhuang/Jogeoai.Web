<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ImagePlus, Loader2, Upload, X } from 'lucide-vue-next'
import { blogArticlesApi } from '@/api/blogArticles'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { errorMessage } from '@/utils/request'
import {
  IMAGE_ACCEPT,
  VIDEO_ACCEPT,
  VIDEO_MAX_BYTES,
  VIDEO_TITLE_MAX,
  imageSizeError,
  parseVideoInput,
} from '../logic'
import type { VideoAttrs } from './markdown'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; insert: [attrs: VideoAttrs] }>()

type Mode = 'upload' | 'platform' | 'link'
const mode = ref<Mode>('upload')
const platformInput = ref('')
const linkInput = ref('')
const uploadedSrc = ref('')
const uploadedName = ref('')
const title = ref('')
const poster = ref('')
const busy = ref<'' | 'video' | 'poster'>('')
const videoFile = ref<HTMLInputElement>()
const posterFile = ref<HTMLInputElement>()

watch(
  () => props.open,
  (open) => {
    if (!open) return
    mode.value = 'upload'
    platformInput.value = linkInput.value = uploadedSrc.value = uploadedName.value = ''
    title.value = poster.value = ''
  },
)

const platform = computed(() => parseVideoInput(platformInput.value))
const linkError = computed(() => {
  const value = linkInput.value.trim()
  if (!value) return ''
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname && !url.username && !/[\s<>\\"]/.test(value)
      ? ''
      : '需要有效的 HTTPS 地址'
  } catch {
    return '需要有效的 HTTPS 地址'
  }
})

const result = computed<VideoAttrs | null>(() => {
  const base = {
    title: title.value.replace(/["\r\n]/g, '').trim() || null,
    poster: poster.value || null,
    raw: null,
  }
  if (mode.value === 'upload')
    return uploadedSrc.value
      ? { ...base, src: uploadedSrc.value, provider: null, videoId: null }
      : null
  if (mode.value === 'platform')
    return platform.value
      ? { ...base, src: null, provider: platform.value.provider, videoId: platform.value.id }
      : null
  return linkInput.value.trim() && !linkError.value
    ? { ...base, src: linkInput.value.trim(), provider: null, videoId: null }
    : null
})

/** 读取本地视频的宽高和时长；读不到时不传，由后端留空。 */
function readMeta(
  file: File,
): Promise<{ width?: number; height?: number; durationSeconds?: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    const done = (meta: { width?: number; height?: number; durationSeconds?: number }) => {
      URL.revokeObjectURL(url)
      resolve(meta)
    }
    video.preload = 'metadata'
    video.onloadedmetadata = () =>
      done({
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
        durationSeconds:
          Number.isFinite(video.duration) && video.duration >= 1
            ? Math.round(video.duration)
            : undefined,
      })
    video.onerror = () => done({})
    video.src = url
  })
}

async function onVideo(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > VIDEO_MAX_BYTES) {
    toast.error('视频不能超过 100 MB')
    return
  }
  busy.value = 'video'
  try {
    const uploaded = await blogArticlesApi.uploadVideo(file, await readMeta(file))
    uploadedSrc.value = uploaded.url
    uploadedName.value = file.name
    if (!title.value) title.value = file.name.replace(/\.[^.]+$/, '').slice(0, VIDEO_TITLE_MAX)
  } catch (failure) {
    toast.error(errorMessage(failure))
  } finally {
    busy.value = ''
  }
}

async function onPoster(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const sizeError = imageSizeError(file)
  if (sizeError) {
    toast.error(sizeError)
    return
  }
  busy.value = 'poster'
  try {
    poster.value = (await blogArticlesApi.uploadImage(file)).url
  } catch (failure) {
    toast.error(errorMessage(failure))
  } finally {
    busy.value = ''
  }
}

function confirm() {
  if (!result.value || busy.value) return
  emit('insert', result.value)
  emit('update:open', false)
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>插入视频</DialogTitle>
        <DialogDescription
          >视频会生成带结构化数据的播放器；填写说明有助于搜索引擎和 AI
          理解视频内容。</DialogDescription
        >
      </DialogHeader>

      <Tabs v-model="mode" class="gap-4">
        <TabsList class="w-full">
          <TabsTrigger value="upload">上传视频</TabsTrigger>
          <TabsTrigger value="platform">视频平台</TabsTrigger>
          <TabsTrigger value="link">视频直链</TabsTrigger>
        </TabsList>

        <TabsContent value="upload" class="space-y-2">
          <div class="flex items-center gap-3">
            <Button variant="outline" size="sm" :disabled="!!busy" @click="videoFile?.click()">
              <Loader2 v-if="busy === 'video'" class="animate-spin" />
              <Upload v-else />
              {{ uploadedSrc ? '重新上传' : '选择文件' }}
            </Button>
            <span class="min-w-0 truncate text-sm text-muted-foreground">
              {{ busy === 'video' ? '上传中…' : uploadedName || 'MP4 或 WebM，不超过 100 MB' }}
            </span>
          </div>
          <input
            ref="videoFile"
            type="file"
            :accept="VIDEO_ACCEPT"
            class="hidden"
            @change="onVideo"
          />
        </TabsContent>

        <TabsContent value="platform" class="space-y-1.5">
          <Label for="video-platform">视频链接或编号</Label>
          <Input
            id="video-platform"
            v-model="platformInput"
            placeholder="粘贴哔哩哔哩、YouTube 或腾讯视频的链接"
          />
          <p
            class="text-xs"
            :class="platformInput && !platform ? 'text-destructive' : 'text-muted-foreground'"
          >
            <template v-if="platform">已识别：{{ platform.label }} {{ platform.id }}</template>
            <template v-else-if="platformInput"
              >无法识别，支持 BV 号、YouTube 11 位编号和腾讯视频 11 位编号</template
            >
            <template v-else>也可以直接填 BV 号或视频编号</template>
          </p>
        </TabsContent>

        <TabsContent value="link" class="space-y-1.5">
          <Label for="video-link">视频文件地址</Label>
          <Input
            id="video-link"
            v-model="linkInput"
            placeholder="https://…/video.mp4"
            class="font-mono"
          />
          <p class="text-xs" :class="linkError ? 'text-destructive' : 'text-muted-foreground'">
            {{ linkError || '只支持 HTTPS 地址，浏览器直接播放该文件' }}
          </p>
        </TabsContent>
      </Tabs>

      <div class="space-y-1.5">
        <Label for="video-title">视频说明</Label>
        <Input
          id="video-title"
          v-model="title"
          :maxlength="VIDEO_TITLE_MAX"
          placeholder="例如：三分钟了解 GEO"
        />
      </div>

      <div class="space-y-1.5">
        <Label>封面帧（可选）</Label>
        <div class="flex items-center gap-3">
          <img
            v-if="poster"
            :src="poster"
            alt="封面帧预览"
            class="h-12 w-20 rounded-lg border object-cover"
          />
          <Button variant="outline" size="sm" :disabled="!!busy" @click="posterFile?.click()">
            <Loader2 v-if="busy === 'poster'" class="animate-spin" />
            <ImagePlus v-else />
            {{ poster ? '更换' : '上传图片' }}
          </Button>
          <Button v-if="poster" variant="ghost" size="sm" @click="poster = ''">
            <X />
            移除
          </Button>
        </div>
        <input
          ref="posterFile"
          type="file"
          :accept="IMAGE_ACCEPT"
          class="hidden"
          @change="onPoster"
        />
      </div>

      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">取消</Button>
        <Button :disabled="!result || !!busy" @click="confirm">插入</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
