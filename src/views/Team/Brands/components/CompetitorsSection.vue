<script setup lang="ts">
import { computed } from 'vue'
import { Ban, Loader2, Pencil, Plus, Swords } from 'lucide-vue-next'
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
import { Skeleton } from '@/components/ui/skeleton'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import {
  COMPETITOR_NAME_LIMIT,
  limitText,
  type Competitor,
  type CompetitorForm,
  type CompetitorFormErrors,
  type LimitState,
} from '../logic'

/** 竞品：标题带 a / b 与达上限红点；编辑态可新增、修改、停用（归档）。 */
const props = defineProps<{
  competitors: Competitor[]
  loading: boolean
  error: string
  limit: LimitState
  editing: boolean
  canEdit: boolean
  dialogOpen: boolean
  dialogTarget: Competitor | null
  form: CompetitorForm
  errors: CompetitorFormErrors
  saving: boolean
  archiveTarget: Competitor | null
  archiving: boolean
}>()
const emit = defineEmits<{
  'update:editing': [value: boolean]
  'update:dialogOpen': [value: boolean]
  'update:form': [value: CompetitorForm]
  'update:archiveTarget': [value: Competitor | null]
  open: [target: Competitor | null]
  save: []
  archive: []
  retry: []
}>()

const addHint = computed(() =>
  props.limit.reached
    ? `已达 ${limitText(props.limit)} 个竞品上限，升级套餐后可继续添加`
    : '新增竞品',
)
function patch(value: Partial<CompetitorForm>) {
  emit('update:form', { ...props.form, ...value })
}
</script>

<template>
  <section
    id="competitors"
    class="scroll-mt-20 rounded-xl border bg-card"
    aria-labelledby="competitors-title"
  >
    <header class="flex items-center justify-between gap-3 border-b px-5 py-3">
      <h3 id="competitors-title" class="flex items-center gap-2 text-sm font-semibold">
        <Swords class="size-4 text-primary" aria-hidden="true" />
        竞品
        <span
          v-if="limit.reached"
          class="inline-block size-2 rounded-full bg-rose-500"
          role="img"
          aria-label="已达竞品上限"
        />
        <span
          class="text-xs font-normal tabular-nums"
          :class="limit.reached ? 'text-rose-700' : 'text-muted-foreground'"
        >
          {{ limitText(limit) }}
        </span>
      </h3>
      <div v-if="editing" class="flex items-center gap-2">
        <Button size="sm" :disabled="limit.reached" :title="addHint" @click="emit('open', null)">
          <Plus />
          新增竞品
        </Button>
        <Button variant="outline" size="sm" @click="emit('update:editing', false)">完成</Button>
      </div>
      <Button
        v-else-if="canEdit"
        variant="ghost"
        size="sm"
        class="text-muted-foreground"
        :disabled="loading || !!error"
        @click="emit('update:editing', true)"
      >
        <Pencil />
        编辑
      </Button>
    </header>
    <div class="px-5 py-4">
      <p v-if="editing && limit.reached" class="mb-3 text-xs text-rose-700">
        {{ addHint }}，<RouterLink to="/subscription" class="underline">升级套餐</RouterLink>
      </p>
      <div v-if="loading" class="space-y-2">
        <Skeleton v-for="n in 2" :key="n" class="h-9 w-full rounded-lg" />
      </div>
      <div
        v-else-if="error"
        class="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        role="alert"
      >
        <span>{{ error }}</span>
        <Button variant="outline" size="xs" @click="emit('retry')">重试</Button>
      </div>
      <p v-else-if="!competitors.length" class="text-sm text-muted-foreground">
        尚未配置竞品{{ canEdit ? '，点击「编辑」添加' : '' }}。
      </p>
      <ul v-else class="divide-y rounded-lg border">
        <li
          v-for="item in competitors"
          :key="item.competitorId"
          class="flex items-center gap-3 px-3 py-2 text-sm"
        >
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium">{{ item.name }}</p>
            <p
              v-if="item.aliases.length || item.domains.length"
              class="truncate text-xs text-muted-foreground"
              :title="[...item.aliases, ...item.domains].join('、')"
            >
              {{ [...item.aliases, ...item.domains].join('、') }}
            </p>
          </div>
          <div v-if="editing" class="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="修改竞品"
              @click="emit('open', item)"
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              class="text-rose-700 hover:text-rose-700"
              aria-label="停用竞品"
              @click="emit('update:archiveTarget', item)"
            >
              <Ban />
            </Button>
          </div>
        </li>
      </ul>
    </div>

    <Dialog :open="dialogOpen" @update:open="emit('update:dialogOpen', $event)">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{{ dialogTarget ? '修改竞品' : '新增竞品' }}</DialogTitle>
          <DialogDescription
            >竞品名称与别名用于识别回答中的竞品提及；域名用于引用来源归属。</DialogDescription
          >
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="emit('save')">
          <div class="space-y-1.5">
            <Label for="competitor-name">竞品名称 <span class="text-destructive">*</span></Label>
            <Input
              id="competitor-name"
              :model-value="form.name"
              :maxlength="COMPETITOR_NAME_LIMIT"
              :aria-invalid="!!errors.name"
              @update:model-value="patch({ name: String($event) })"
            />
            <p v-if="errors.name" class="text-xs text-destructive">{{ errors.name }}</p>
          </div>
          <div class="space-y-1.5">
            <Label for="competitor-aliases">别名</Label>
            <Input
              id="competitor-aliases"
              :model-value="form.aliases"
              placeholder="多个别名用逗号分隔"
              @update:model-value="patch({ aliases: String($event) })"
            />
          </div>
          <div class="space-y-1.5">
            <Label for="competitor-domains">域名</Label>
            <Input
              id="competitor-domains"
              :model-value="form.domains"
              placeholder="example.com，多个用逗号分隔"
              :aria-invalid="!!errors.domains"
              @update:model-value="patch({ domains: String($event) })"
            />
            <p v-if="errors.domains" class="text-xs text-destructive">{{ errors.domains }}</p>
          </div>
          <button type="submit" class="sr-only">保存</button>
        </form>
        <DialogFooter>
          <Button variant="outline" :disabled="saving" @click="emit('update:dialogOpen', false)">
            取消
          </Button>
          <Button :disabled="saving" @click="emit('save')">
            <Loader2 v-if="saving" class="animate-spin" />
            {{ dialogTarget ? '保存' : '添加' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <ConfirmDialog
      :open="!!archiveTarget"
      title="停用竞品"
      :description="`停用「${archiveTarget?.name ?? ''}」后，新的采集轮次不再识别该竞品；历史数据保留。`"
      confirm-text="停用"
      destructive
      :busy="archiving"
      @update:open="(open) => !open && emit('update:archiveTarget', null)"
      @confirm="emit('archive')"
    />
  </section>
</template>
