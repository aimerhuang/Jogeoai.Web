<script setup lang="ts">
/** 第 1 步的表单行：左列是名称和一句用途，右列是控件；必填项在名称后带星号，没有星号即选填。 */
withDefaults(defineProps<{ title: string; hint?: string; required?: boolean }>(), {
  hint: '',
  required: false,
})
</script>

<template>
  <section
    class="grid grid-cols-1 gap-x-8 gap-y-2 px-4 py-5 sm:px-6 md:grid-cols-[168px_minmax(0,1fr)]"
    :aria-label="title || undefined"
  >
    <div v-if="title" class="md:pt-2">
      <h3 class="text-sm font-medium">
        {{ title }}
        <span v-if="required" class="text-destructive" title="必填">
          <span aria-hidden="true">*</span><span class="sr-only">（必填）</span>
        </span>
      </h3>
      <p v-if="hint" class="mt-1 text-xs text-muted-foreground">{{ hint }}</p>
    </div>
    <div class="max-w-2xl min-w-0 md:col-start-2">
      <slot />
    </div>
  </section>
</template>
