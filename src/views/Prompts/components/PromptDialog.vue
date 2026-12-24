<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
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
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import type { Tag } from '@/api/tags'
import { errorMessage } from '@/utils/request'
import TargetScopePicker from '../create/TargetScopePicker.vue'
import { loadScopeTargets } from '../scopeTargets'
import type { ScopeTarget } from '../create/types'
import { domesticNotice, editedDomesticReason } from '../domesticEligibility'
import type { PromptPatchInput, PromptViewWithGroup, PromptWriteInput } from '@/api/prompts'
import { canDisable, LOCALES, NO_VISIBLE_SCOPE_LABEL, scopeHasNoVisiblePlatform } from '../logic'
import type { GroupRowModel } from '../usePromptsPage'

const NONE = '__none__'
const AUTO = '__auto__'
const props = defineProps<{
  open: boolean
  prompt: PromptViewWithGroup | null
  /** 新建时预选的分组。 */
  defaultGroupId: string | null
  groups: GroupRowModel[]
  tags: Tag[]
  saving: boolean
  enabledCount: number | null
  /** 当前品牌；编辑时用于读取可选的 AI 平台。 */
  siteId?: string | null
}>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  save: [data: PromptWriteInput | PromptPatchInput]
}>()

const content = ref('')
const locale = ref('zh-CN')
const branded = ref(AUTO)
const groupId = ref(NONE)
const tagIds = ref<string[]>([])
const enabled = ref(true)
const error = ref('')
// 平台范围：all = 品牌启用的全部平台；custom = 只在所选平台监测。
const scopeMode = ref<'all' | 'custom'>('all')
const scopeKeys = ref<string[]>([])
const scopeTargets = ref<ScopeTarget[]>([])
const scopeError = ref('')
/** 平台列表是否已成功读取；未读取或读取失败时不能据此判定「已停用」，否则会把 custom 范围误清空。 */
const scopeLoaded = ref(false)
let scopeVersion = 0

async function refreshScopeTargets() {
  const site = props.siteId
  const version = ++scopeVersion
  scopeError.value = ''
  scopeLoaded.value = false
  if (!site) return
  try {
    const loaded = await loadScopeTargets(site)
    if (version !== scopeVersion) return
    scopeTargets.value = loaded
    scopeLoaded.value = true
  } catch (failure) {
    if (version === scopeVersion) scopeError.value = `读取 AI 平台失败：${errorMessage(failure)}`
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    error.value = ''
    const prompt = props.prompt
    content.value = prompt?.content ?? ''
    locale.value = prompt?.locale ?? 'zh-CN'
    branded.value =
      prompt?.brandedSource === 'manual' && prompt.brandedStatus ? prompt.brandedStatus : AUTO
    groupId.value = prompt ? (prompt.groupId ?? NONE) : (props.defaultGroupId ?? NONE)
    tagIds.value = prompt?.tags.map((tag) => tag.tagId) ?? []
    enabled.value = prompt?.enabled ?? true
    scopeMode.value = prompt?.targetScope === 'custom' ? 'custom' : 'all'
    scopeKeys.value = [...(prompt?.platformKeys ?? [])]
    if (prompt) void refreshScopeTargets()
  },
  { immediate: true },
)

const isEdit = computed(() => !!props.prompt)
const groupOptions = computed(() => props.groups.filter((group) => group.groupId))
const allowDisable = computed(() =>
  props.prompt
    ? canDisable(props.prompt, props.enabledCount)
    : props.enabledCount !== null && props.enabledCount > 0,
)
const length = computed(() => content.value.length)
/**
 * 自定义范围但已选平台全部在全系统停用（服务端返回 platformKeys 为空）：显示为「自定义（当前无可用平台）」，
 * 不要求重新选择平台即可保存其他修改（不发送范围，服务端保留这些隐藏平台）。
 */
const noVisibleScope = computed(() => !!props.prompt && scopeHasNoVisiblePlatform(props.prompt))
const scopeEmptyNotice = computed(() =>
  noVisibleScope.value
    ? `${NO_VISIBLE_SCOPE_LABEL}：所选平台已在全系统停用，本轮不采集，模型重新启用后自动恢复；也可重新选择平台或改为全部平台。`
    : '',
)
/** 已保存但品牌现已停用的平台，保存时会被移除。 */
const staleKeys = computed(() =>
  scopeLoaded.value
    ? scopeKeys.value.filter(
        (key) => !scopeTargets.value.some((target) => target.platformKey === key),
      )
    : [],
)

/** 国内平台不采集这条提问时的即时提示（只提示，不阻止保存）；内容为空由必填校验说明。 */
const domesticText = computed(() =>
  content.value.trim()
    ? domesticNotice(
        editedDomesticReason(props.prompt, content.value),
        scopeMode.value === 'all'
          ? scopeTargets.value
          : scopeTargets.value.filter((target) => scopeKeys.value.includes(target.platformKey)),
      )
    : '',
)

function toggleTag(tagId: string) {
  if (tagIds.value.includes(tagId)) tagIds.value = tagIds.value.filter((id) => id !== tagId)
  else if (tagIds.value.length < 50) tagIds.value = [...tagIds.value, tagId]
}
const errorLine = ref<HTMLElement | null>(null)
/** 校验失败：说明在提问内容下方，表单已滚到别处时滚回可见位置。 */
function reject(message: string) {
  error.value = message
  void nextTick(() => errorLine.value?.scrollIntoView({ block: 'center' }))
}
function submit() {
  const text = content.value.trim()
  if (!text) {
    reject('请输入提问内容')
    return
  }
  if (text.length > 10000) {
    reject('提问内容长度必须为 1-10000 字符')
    return
  }
  if (
    isEdit.value &&
    scopeMode.value === 'custom' &&
    !scopeKeys.value.length &&
    !noVisibleScope.value
  ) {
    reject('请至少选择一个 AI 平台，或改为全部平台')
    return
  }
  error.value = ''
  const data: PromptPatchInput = {
    content: text,
    locale: locale.value,
    enabled: allowDisable.value ? enabled.value : true,
    // 显式发送空数组，编辑时才能清空全部标签。
    tagIds: [...tagIds.value],
  }
  if (groupId.value !== NONE) data.groupId = groupId.value
  else if (isEdit.value) data.clearGroup = true
  if (branded.value !== AUTO) {
    data.brandedStatus = branded.value
    data.brandedSource = 'manual'
  }
  const prompt = props.prompt
  if (prompt) {
    const keys = scopeKeys.value.filter((key) => !staleKeys.value.includes(key))
    const before = [...(prompt.platformKeys ?? [])].sort().join('|')
    const changed = prompt.targetScope !== 'custom' || [...keys].sort().join('|') !== before
    if (scopeMode.value === 'all' && prompt.targetScope === 'custom') data.resetTargetScope = true
    else if (scopeMode.value === 'custom' && changed) {
      // 空数组在 PATCH 中表示「恢复全部平台」，绝不能因平台全部停用而隐式发送。
      if (!keys.length) {
        reject('所选平台均已停用，请重新选择，或改为全部平台')
        return
      }
      if (!scopeLoaded.value) {
        reject('AI 平台列表尚未读取成功，暂不能修改平台范围')
        return
      }
      data.platformKeys = keys
    }
  }
  emit('save', data)
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <!-- 平台多、窗口矮时只滚动表单，标题与保存按钮始终可见。 -->
    <DialogContent
      class="max-h-[92dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-xl"
    >
      <DialogHeader>
        <DialogTitle>{{ isEdit ? '编辑提问' : '创建提问' }}</DialogTitle>
        <DialogDescription>
          提问会按所属分组参与监控；修改内容会生成新版本并保留历史回答。
        </DialogDescription>
      </DialogHeader>
      <form class="-mx-4 space-y-4 overflow-y-auto px-4 py-1" @submit.prevent="submit">
        <div class="space-y-1.5">
          <Label for="prompt-content">提问内容 <span class="text-destructive">*</span></Label>
          <Textarea
            id="prompt-content"
            v-model="content"
            rows="4"
            maxlength="10000"
            placeholder="例如：住宅排水支管是复壁管，怎样用管道内镜修复？"
          />
          <div class="flex justify-between text-xs text-muted-foreground">
            <span v-if="error" ref="errorLine" class="text-destructive" role="alert">{{
              error
            }}</span>
            <span v-else />
            <span class="tabular-nums">{{ length }} / 10000</span>
          </div>
          <p v-if="domesticText" class="text-xs text-amber-700" role="status">{{ domesticText }}</p>
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="space-y-1.5">
            <Label>语言</Label>
            <Select v-model="locale">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in LOCALES" :key="item.value" :value="item.value">
                  {{ item.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="space-y-1.5">
            <Label>品牌相关性</Label>
            <Select v-model="branded">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem :value="AUTO">自动判定</SelectItem>
                <SelectItem value="branded">品牌词</SelectItem>
                <SelectItem value="unbranded">非品牌词</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div class="space-y-1.5">
          <Label>所属分组</Label>
          <Select v-model="groupId">
            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem :value="NONE">未分组</SelectItem>
              <SelectItem
                v-for="group in groupOptions"
                :key="group.groupId!"
                :value="group.groupId!"
              >
                {{ group.name }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="space-y-1.5">
          <Label>标签</Label>
          <div v-if="tags.length" class="flex flex-wrap gap-1.5">
            <button
              v-for="tag in tags"
              :key="tag.tagId"
              type="button"
              class="rounded-lg border px-2.5 py-0.5 text-xs transition-colors"
              :class="
                tagIds.includes(tag.tagId)
                  ? 'border-primary/40 bg-primary-soft text-primary'
                  : 'bg-card text-foreground/80 hover:bg-muted'
              "
              :aria-pressed="tagIds.includes(tag.tagId)"
              @click="toggleTag(tag.tagId)"
            >
              {{ tag.name }}
            </button>
          </div>
          <p v-else class="text-xs text-muted-foreground">当前品牌还没有可用标签。</p>
        </div>
        <div v-if="isEdit" class="space-y-2">
          <Label>AI 平台范围</Label>
          <div class="flex gap-2" role="radiogroup" aria-label="AI 平台范围">
            <button
              v-for="option in [
                { value: 'all' as const, label: '全部平台' },
                { value: 'custom' as const, label: '指定平台' },
              ]"
              :key="option.value"
              type="button"
              role="radio"
              :aria-checked="scopeMode === option.value"
              class="rounded-lg border px-3 py-1 text-sm"
              :class="
                scopeMode === option.value
                  ? 'border-primary/40 bg-primary-soft text-primary'
                  : 'hover:bg-muted'
              "
              @click="scopeMode = option.value"
            >
              {{ option.label }}
            </button>
          </div>
          <p v-if="scopeMode === 'all'" class="text-xs text-muted-foreground">
            在品牌启用的全部平台上监测，品牌新增平台时自动覆盖。
          </p>
          <template v-else>
            <TargetScopePicker
              v-model="scopeKeys"
              :targets="scopeTargets"
              :error="scopeError"
              :empty-notice="scopeEmptyNotice"
              hint="该提问只在所选平台上监测；品牌停用某平台后，该平台不再采集。"
            />
            <p v-if="staleKeys.length" class="text-xs text-amber-700">
              有 {{ staleKeys.length }} 个已选平台已停用，保存后将移除。
            </p>
          </template>
        </div>
        <div class="flex items-center justify-between rounded-lg border px-3 py-2.5">
          <div>
            <p class="text-sm font-medium">启用此提问</p>
            <p class="text-xs text-muted-foreground">
              {{ allowDisable ? '停用后不再进入新的采集轮次' : '至少保留 1 个启用提问' }}
            </p>
          </div>
          <Switch v-model="enabled" :disabled="!allowDisable" aria-label="启用此提问" />
        </div>
      </form>
      <DialogFooter>
        <Button variant="outline" :disabled="saving" @click="emit('update:open', false)">
          取消
        </Button>
        <Button :disabled="saving" @click="submit">
          <Loader2 v-if="saving" class="animate-spin" />
          {{ isEdit ? '保存' : '创建' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
