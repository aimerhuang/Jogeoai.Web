<script setup lang="ts">
import { STEPS } from './logic'
const props = defineProps<{ current: number; busy?: boolean }>()
const emit = defineEmits<{ go: [step: number] }>()
/** 只有已经走过的步骤可以点击回退；第 5 步已完成创建，整个导航只作展示。 */
const canGo = (step: number) => !props.busy && props.current < STEPS.length && step < props.current
</script>

<template>
  <ol class="space-y-1" aria-label="引导步骤">
    <li v-for="(item, index) in STEPS" :key="item.label">
      <button
        type="button"
        class="relative flex w-full items-center gap-5 rounded-md py-2.5 pr-3 pl-4 text-left text-sm transition-colors"
        :class="[
          index + 1 === current
            ? 'font-semibold text-foreground'
            : index + 1 < current
              ? canGo(index + 1)
                ? 'text-foreground/70 hover:bg-white/60 hover:text-foreground'
                : 'cursor-default text-foreground/70'
              : 'cursor-default text-muted-foreground/70',
        ]"
        :aria-current="index + 1 === current ? 'step' : undefined"
        :disabled="!canGo(index + 1)"
        @click="emit('go', index + 1)"
      >
        <span
          v-if="index + 1 === current"
          class="absolute top-1.5 bottom-1.5 -left-6 w-0.5 rounded-full bg-primary"
          aria-hidden="true"
        />
        <span
          class="w-6 tabular-nums"
          :class="index + 1 === current ? 'text-foreground' : 'text-muted-foreground'"
        >
          {{ String(index + 1).padStart(2, '0') }}
        </span>
        <span>{{ item.label }}</span>
      </button>
    </li>
  </ol>
</template>
