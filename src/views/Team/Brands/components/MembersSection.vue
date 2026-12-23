<script setup lang="ts">
import { Users } from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'

/** 品牌成员：后端无品牌级成员，只显示团队成员数角标与「即将上线」占位，不列成员。 */
defineProps<{ memberCount: number | null }>()
</script>

<template>
  <section
    id="members"
    class="scroll-mt-20 rounded-xl border bg-card"
    aria-labelledby="members-title"
    aria-disabled="true"
  >
    <header class="flex items-center justify-between gap-3 border-b px-5 py-3">
      <h3 id="members-title" class="flex items-center gap-2 text-sm font-semibold">
        <Users class="size-4 text-primary" aria-hidden="true" />
        品牌成员
      </h3>
      <Badge variant="secondary" class="tabular-nums" title="团队成员数">
        {{ memberCount === null ? '—' : `${memberCount} 人` }}
      </Badge>
    </header>
    <div class="px-5 py-6 text-center text-sm text-muted-foreground" title="即将上线">
      品牌级成员权限即将上线
    </div>
  </section>
</template>
