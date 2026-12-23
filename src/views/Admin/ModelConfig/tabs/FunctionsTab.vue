<script setup lang="ts">
import { computed } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { formatDate } from '@/utils/format'
import ConnectionForm from '../components/ConnectionForm.vue'
import { useModelConfig } from '../context'
import { maskedHint, researchDescriptions, researchDraft, researchNames } from '../logic'

const { page, functions } = useModelConfig()
const { research, busy, feedback } = page

const cards = computed(() =>
  functions.value.map((row) => ({
    ...row,
    name: researchNames[row.id],
    draft: researchDraft(row.id, row.settings),
    hint: maskedHint(row.settings?.credentialHint),
  })),
)
</script>

<template>
  <p v-if="research.error" role="alert" class="rounded-xl border bg-card p-4 text-sm">
    {{ research.error }}
    <Button variant="link" size="sm" @click="research.reload()">重试</Button>
  </p>
  <p
    v-else-if="!research.data"
    role="status"
    class="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground"
  >
    <Loader2 class="size-4 animate-spin" />正在读取功能模型…
  </p>
  <div v-else class="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
    <ConnectionForm
      v-for="card in cards"
      :id="card.id"
      :key="card.id"
      :draft="card.draft"
      :hint="card.hint"
      :busy="busy(card.id) || research.loading"
      :feedback="feedback(card.id)"
      :save="(form) => page.saveResearch(card.id, form)"
      :title="card.name"
      :description="researchDescriptions[card.id]"
    >
      <template #meta>
        <p class="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span :class="tagClass(card.status.tone)">{{ card.status.label }}</span>
          <span v-if="card.status.reason" class="text-muted-foreground">{{
            card.status.reason
          }}</span>
          <span class="text-muted-foreground tabular-nums">{{
            card.settings ? `更新于 ${formatDate(card.settings.updatedAt)}` : '首次保存后创建配置'
          }}</span>
        </p>
      </template>
    </ConnectionForm>
  </div>
</template>
