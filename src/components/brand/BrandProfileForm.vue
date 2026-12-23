<script setup lang="ts">
import { computed } from 'vue'
import { Loader2, Sparkles } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useBrandRecognition } from '@/composables/useBrandRecognition'
import type { BrandDraft } from '@/utils/brandCreation'

const props = defineProps<{
  modelValue: BrandDraft
  contextKey: string
  disabled?: boolean
  canEdit: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: BrandDraft] }>()
const draft = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})
const recognition = useBrandRecognition(
  draft,
  () => props.contextKey,
  () => props.canEdit && !props.disabled,
)
const { busy, error, notice, sources, recognize, cancel } = recognition
const locked = computed(() => props.disabled || !props.canEdit)
const hasSource = computed(
  () =>
    !!(
      draft.value.name.trim() ||
      draft.value.description.trim() ||
      draft.value.primaryDomain.trim()
    ),
)
function sourceHost(url: string) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
function patch(value: Partial<BrandDraft>) {
  draft.value = { ...draft.value, ...value }
}
</script>

<template>
  <div class="space-y-6">
    <section class="space-y-4" aria-labelledby="brand-identity-title">
      <div>
        <h3 id="brand-identity-title" class="text-sm font-semibold">1. 添加品牌</h3>
        <p class="mt-1 text-xs text-muted-foreground">
          填写品牌名称；别名用于识别 AI 回答中的不同叫法。
        </p>
      </div>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div class="space-y-2">
          <Label for="brand-name">品牌名称 <span class="text-destructive">*</span></Label>
          <Input
            id="brand-name"
            :model-value="draft.name"
            :disabled="locked"
            maxlength="200"
            placeholder="例如：优联科技"
            @update:model-value="patch({ name: String($event) })"
          />
        </div>
        <div class="space-y-2">
          <Label for="brand-aliases">品牌别名（可选）</Label>
          <Input
            id="brand-aliases"
            :model-value="draft.aliases"
            :disabled="locked"
            placeholder="多个别名用逗号分隔"
            @update:model-value="patch({ aliases: String($event) })"
          />
        </div>
      </div>
    </section>
    <section class="space-y-4" aria-labelledby="brand-profile-title">
      <div>
        <h3 id="brand-profile-title" class="text-sm font-semibold">2. 品牌简介与网址</h3>
        <p class="mt-1 text-xs text-muted-foreground">简介必填；没有官网可留空。</p>
      </div>
      <div class="space-y-2">
        <Label for="brand-description">品牌简介 <span class="text-destructive">*</span></Label>
        <Textarea
          id="brand-description"
          :model-value="draft.description"
          :disabled="locked"
          rows="4"
          maxlength="2000"
          placeholder="介绍品牌定位、主要产品或服务，至少填写一项有效业务信息"
          @update:model-value="patch({ description: String($event) })"
        />
        <p class="text-right text-xs tabular-nums text-muted-foreground">
          {{ draft.description.length }} / 2000
        </p>
      </div>
      <div class="space-y-2">
        <Label for="brand-website">官网地址（可选）</Label>
        <Input
          id="brand-website"
          :model-value="draft.primaryDomain"
          :disabled="locked"
          inputmode="url"
          maxlength="2000"
          placeholder="https://… 没有官网可留空"
          @update:model-value="patch({ primaryDomain: String($event) })"
        />
      </div>
    </section>
    <section
      class="space-y-3 rounded-xl border bg-muted/30 p-4 sm:p-5"
      aria-labelledby="brand-recognition-title"
    >
      <div>
        <h3 id="brand-recognition-title" class="text-sm font-semibold">3. 智能识别</h3>
        <p class="mt-1 text-xs leading-5 text-muted-foreground">
          按品牌名称和官网联网搜索公司资料，结合简介补全空字段，已填写的内容不会被覆盖。
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          :disabled="locked || busy || !hasSource"
          @click="recognize"
        >
          <Loader2 v-if="busy" class="animate-spin" /><Sparkles v-else />{{
            busy ? '正在识别…' : '智能识别'
          }}
        </Button>
        <Button v-if="busy" type="button" variant="ghost" @click="cancel">取消识别</Button>
        <span v-else class="text-xs text-muted-foreground">可跳过，直接创建品牌</span>
      </div>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <p v-if="notice" role="status" class="text-sm text-muted-foreground">{{ notice }}</p>
      <div v-if="sources.length" class="space-y-1">
        <p class="text-xs font-medium text-muted-foreground">参考来源（请核对识别结果）</p>
        <ul class="space-y-1 text-xs">
          <li v-for="source in sources" :key="source.url" class="truncate">
            <a
              :href="source.url"
              target="_blank"
              rel="noopener noreferrer"
              class="text-primary underline-offset-2 hover:underline"
              >{{ source.title }}</a
            >
            <span class="ml-1 text-muted-foreground">{{ sourceHost(source.url) }}</span>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>
