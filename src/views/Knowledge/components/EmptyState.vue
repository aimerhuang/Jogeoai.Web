<script setup lang="ts">
import { computed } from 'vue'
import { FileInput, Layers, Link2, Loader2, Plus } from 'lucide-vue-next'
import type { BrandKnowledgeDimension } from '@/api/knowledgeItems'
import { Button } from '@/components/ui/button'
import { dimensionMeta } from '../dimensions'
import { quotaHint } from '../logic'

/**
 * 空状态：
 * - `dimension` 为空：整个知识库为空，引导「添加知识」或「从网址识别」；
 * - 指定维度：「该维度还没有知识」+ 该维度的快捷添加（弹窗预选此维度）。
 * 品牌介绍为空时额外提供「从品牌资料导入」（PRD D11），预填后仍需用户确认保存。
 */
const props = defineProps<{
  dimension: BrandKnowledgeDimension | ''
  canWrite: boolean
  full: boolean
  limit: number
  /** 品牌介绍维度为空时才显示导入入口。 */
  showBrandImport: boolean
  /** 品牌资料里有介绍可导入。 */
  brandImportAvailable: boolean
  importing: boolean
}>()
const emit = defineEmits<{
  add: [dimension: BrandKnowledgeDimension | '']
  extract: []
  importBrand: []
}>()

const meta = computed(() => (props.dimension ? dimensionMeta(props.dimension) : null))
</script>

<template>
  <div class="flex flex-col items-center px-6 py-14 text-center">
    <span
      :class="[
        'inline-flex size-11 items-center justify-center rounded-full',
        meta ? meta.badgeClass : 'bg-primary-soft text-primary',
      ]"
    >
      <component :is="meta ? meta.icon : Layers" class="size-5" aria-hidden="true" />
    </span>
    <p class="mt-3 text-sm font-medium">
      {{ meta ? '该维度还没有知识' : '还没有品牌知识' }}
    </p>
    <p class="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
      <template v-if="meta">「{{ meta.label }}」建议填写：{{ meta.hint }}。</template>
      <template v-else>
        按维度添加品牌介绍、核心卖点、目标人群等事实，或贴一个官网 / 产品页网址让 AI
        拆成多条候选，确认后保存。
      </template>
    </p>

    <template v-if="canWrite">
      <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
        <Button
          v-if="showBrandImport"
          variant="outline"
          :disabled="full || !brandImportAvailable || importing"
          @click="emit('importBrand')"
        >
          <Loader2 v-if="importing" class="animate-spin" />
          <FileInput v-else />
          从品牌资料导入
        </Button>
        <Button v-if="!meta" variant="outline" :disabled="full" @click="emit('extract')">
          <Link2 />
          从网址识别
        </Button>
        <Button :disabled="full" @click="emit('add', dimension)">
          <Plus />
          {{ meta ? `添加${meta.label}` : '添加知识' }}
        </Button>
      </div>
      <p v-if="full" class="mt-2 text-xs text-muted-foreground">{{ quotaHint(limit) }}</p>
      <p
        v-else-if="showBrandImport && !brandImportAvailable"
        class="mt-2 text-xs text-muted-foreground"
      >
        品牌资料中还没有填写品牌介绍，可在「团队管理 → 品牌管理」中补充后再导入。
      </p>
    </template>
    <p v-else class="mt-3 text-xs text-muted-foreground">当前角色只能查看品牌知识库。</p>
  </div>
</template>
