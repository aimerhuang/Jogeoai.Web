<script setup lang="ts">
import { computed, ref, watch, type HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'
import { citationFaviconUrl, siteInitial, siteInitialColor } from '@/utils/citationDomains'

/**
 * 站点图标：请求本站 `/site-icons/{domain}`（后端抓取并缓存）。
 * 图片加载完成前先显示按域名稳定配色的首字母，加载成功后切换为图片；
 * 404 / 加载失败或域名不可拼接时一直显示首字母。默认 size-5 圆形，可用 class 覆盖尺寸与形状。
 */
const props = defineProps<{ domain: string; class?: HTMLAttributes['class'] }>()

const status = ref<'pending' | 'loaded' | 'failed'>('pending')
const iconUrl = computed(() => citationFaviconUrl(props.domain))
// 按图标地址（而非原始 domain）重置：仅大小写不同的域名地址相同，<img> 不会重新触发 load。
watch(iconUrl, () => {
  status.value = 'pending'
})
const src = computed(() => (status.value === 'failed' ? null : iconUrl.value))
const loaded = computed(() => status.value === 'loaded')
</script>

<template>
  <span
    :class="
      cn(
        'relative inline-flex size-5 shrink-0 select-none items-center justify-center overflow-hidden rounded-full text-xs font-semibold leading-none',
        loaded ? 'bg-white' : siteInitialColor(domain),
        props.class,
      )
    "
    aria-hidden="true"
  >
    <template v-if="!loaded">{{ siteInitial(domain) }}</template>
    <img
      v-if="src"
      :key="src"
      :src="src"
      alt=""
      class="absolute inset-0 size-full object-contain"
      :class="loaded ? 'opacity-100' : 'opacity-0'"
      loading="lazy"
      draggable="false"
      @load="status = 'loaded'"
      @error="status = 'failed'"
    />
  </span>
</template>
