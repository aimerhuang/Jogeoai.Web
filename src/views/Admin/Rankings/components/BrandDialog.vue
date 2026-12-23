<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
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
import { Textarea } from '@/components/ui/textarea'
import type { RankingBrand } from '@/api/adminRankings'
import { brandChange, LIMITS, parseTerms, validateBrand } from '../logic'

const props = defineProps<{
  /** true 时打开；brand 为空表示新增。 */
  open: boolean
  brand: RankingBrand | null
  busy: boolean
  /** 提交：返回 null 表示成功（关闭），否则为中文错误。 */
  save: (displayName: string, aliases: string[]) => Promise<string | null>
}>()
const emit = defineEmits<{ close: [] }>()

const name = ref('')
const aliasText = ref('')
const error = ref('')
watch(
  () => [props.open, props.brand?.id] as const,
  ([open]) => {
    if (!open) return
    name.value = props.brand?.displayName ?? ''
    aliasText.value = props.brand?.aliases.join('\n') ?? ''
    error.value = ''
  },
  { immediate: true },
)
const aliases = computed(() => parseTerms(aliasText.value))

async function submit() {
  const invalid = validateBrand(name.value, aliases.value)
  if (invalid) {
    error.value = invalid
    return
  }
  if (props.brand && !brandChange(props.brand, name.value, aliases.value)) {
    emit('close')
    return
  }
  error.value = ''
  const failure = await props.save(name.value.trim(), aliases.value)
  if (failure) error.value = failure
  else emit('close')
}
</script>

<template>
  <Dialog :open="open" @update:open="(value) => !value && !busy && emit('close')">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ brand ? '编辑品牌' : '新增品牌' }}</DialogTitle>
        <DialogDescription>
          显示名与别名都参与匹配。同一张榜单内的名称和别名不能重复（不区分大小写与全角半角，已移出品牌的词仍被占用），也不能与排除词相同。改动从下一次计算起生效，已发布的各期不变。
        </DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="submit">
        <div class="space-y-1.5">
          <Label for="ranking-brand-name"
            >显示名（公开显示，最多 {{ LIMITS.displayName }} 字）</Label
          >
          <Input
            id="ranking-brand-name"
            v-model="name"
            autocomplete="off"
            :maxlength="LIMITS.displayName * 2"
            placeholder="例如：华为"
            :disabled="busy"
          />
        </div>
        <div class="space-y-1.5">
          <Label for="ranking-brand-aliases">
            别名（每行一个，也可用逗号或顿号分隔；最多 {{ LIMITS.aliasesPerBrand }} 个）
          </Label>
          <Textarea
            id="ranking-brand-aliases"
            v-model="aliasText"
            rows="5"
            placeholder="HUAWEI&#10;Mate"
            :disabled="busy"
          />
          <p
            class="text-xs tabular-nums"
            :class="
              aliases.length > LIMITS.aliasesPerBrand ? 'text-rose-700' : 'text-muted-foreground'
            "
          >
            {{ aliases.length }} / {{ LIMITS.aliasesPerBrand }} 个别名；重复的行会自动去掉。
          </p>
        </div>
        <p
          v-if="error"
          class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          role="alert"
        >
          {{ error }}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="busy" @click="emit('close')">
            取消
          </Button>
          <Button type="submit" :disabled="busy">
            <Loader2 v-if="busy" class="animate-spin" />
            {{ brand ? '保存' : '新增品牌' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
