<script setup lang="ts">
import { computed } from 'vue'
import { resolveModelName } from '@/utils/modelName'

/** 模型圆形标识：本地打包的 logo（不请求外部图标）；未知模型取名称首字、灰底。 */
const props = withDefaults(defineProps<{ engine: string; size?: 'sm' | 'md' | 'lg' | 'xl' }>(), {
  size: 'md',
})

// 文件名（去扩展名）即引擎代码，来源与改动见 src/assets/model-logos/README.md。
const logoFiles = import.meta.glob<string>('../../assets/model-logos/*.{svg,png}', {
  eager: true,
  query: '?url',
  import: 'default',
})
const logos: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(logoFiles).map(([file, url]) => [
    file.slice(file.lastIndexOf('/') + 1, file.lastIndexOf('.')),
    url,
  ]),
)
const logoAliases: Readonly<Record<string, string>> = {
  'google-ai-mode': 'google',
  'google-ai-overview': 'google',
}
// 自带圆形底色的位图 logo，铺满整个圆，不再套白底描边圆框。
const fullBleedLogos: ReadonlySet<string> = new Set(['doubao'])

const name = computed(() => resolveModelName(props.engine))
const logoCode = computed(() => {
  const code = props.engine.trim().toLowerCase()
  return logoAliases[code] ?? code
})
const logo = computed(() => logos[logoCode.value])
const fullBleed = computed(() => Boolean(logo.value) && fullBleedLogos.has(logoCode.value))
</script>

<template>
  <span
    class="inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none"
    :class="[
      logo
        ? fullBleed
          ? 'overflow-hidden'
          : 'border border-border bg-white'
        : 'bg-foreground/10 text-foreground/70',
      {
        'size-4 text-[9px]': size === 'sm',
        'size-5 text-xs': size === 'md',
        'size-7 text-sm': size === 'lg',
        'size-9 text-base sm:size-11': size === 'xl',
      },
    ]"
    :title="name"
    aria-hidden="true"
  >
    <img
      v-if="logo"
      :src="logo"
      alt=""
      :class="fullBleed ? 'size-full rounded-full object-cover' : 'size-[65%]'"
      draggable="false"
    />
    <template v-else>{{ name.slice(0, 1).toUpperCase() }}</template>
  </span>
</template>
