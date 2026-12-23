<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type { AnswerSettings, CollectionId, ResearchId } from '@/api/modelConfig'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useModelConfig } from '../context'
import { requestModeHint, validateDraft, type ModelDraft } from '../logic'

/**
 * 页内连接表单（国内连接、Cloro、功能模型共用），替代原来的编辑弹窗。
 * 有改动时底部出现保存栏，并登记到布局的未保存保护；服务端数据更新时，未改动的表单自动同步。
 */
const props = withDefaults(
  defineProps<{
    id: CollectionId | ResearchId
    draft: ModelDraft
    /** 已保存凭证的掩码；'—' 表示没有凭证。 */
    hint?: string
    busy: boolean
    feedback: string
    save: (draft: ModelDraft) => Promise<boolean>
    options?: AnswerSettings['options']
    title?: string
    description?: string
    /** 接口启用开关的说明。 */
    enabledHint?: string
  }>(),
  { hint: '—', options: undefined, title: '接口连接', description: '', enabledHint: '' },
)
const dirty = defineModel<boolean>('dirty', { default: false })

const credentialless = props.id === 'cloro'
const research = props.id === 'openai-compatible' || props.id === 'deepseek-article'
const fixedModel = props.id === 'deepseek-article'
const field = (name: string) => `${props.id}-${name}`

const baseline = ref<ModelDraft>({ ...props.draft, credential: '' })
const form = ref<ModelDraft>({ ...baseline.value })
const changingKey = ref(false)
const validation = ref('')
const hasKey = computed(() => props.hint !== '—')
const showKeyInput = computed(() => !credentialless && (changingKey.value || !hasKey.value))
const modeHint = computed(() => requestModeHint(props.id, props.options))

const same = (a: ModelDraft, b: ModelDraft) =>
  a.enabled === b.enabled &&
  a.apiUrl === b.apiUrl &&
  a.model === b.model &&
  String(a.timeoutSeconds) === String(b.timeoutSeconds) &&
  a.webSearchEnabled === b.webSearchEnabled &&
  a.credential === b.credential
const changed = computed(() => !same(form.value, baseline.value))
watch(changed, (value) => (dirty.value = value), { immediate: true })

// 读回的新配置：没改动就直接同步；有改动时保留管理员的输入。
watch(
  () => props.draft,
  (draft) => {
    if (changed.value) return
    baseline.value = { ...draft, credential: '' }
    form.value = { ...baseline.value }
  },
)

function cancelKey() {
  form.value.credential = ''
  changingKey.value = false
}
function discard() {
  form.value = { ...baseline.value }
  changingKey.value = false
  validation.value = ''
}
async function submit() {
  if (props.busy || !changed.value) return
  validation.value = validateDraft(props.id, form.value, props.options) ?? ''
  if (validation.value) return
  const sent = { ...form.value }
  if (await props.save(sent)) {
    baseline.value = { ...sent, credential: '' }
    form.value = { ...baseline.value }
    changingKey.value = false
  }
}

const { trackDirty } = useModelConfig()
const untrack = trackDirty(() => changed.value)
onBeforeUnmount(() => {
  untrack()
  form.value.credential = ''
})
</script>

<template>
  <section class="rounded-xl border bg-card" :aria-labelledby="field('title')">
    <header class="flex flex-wrap items-start gap-x-4 gap-y-2 border-b px-4 py-3.5 sm:px-5">
      <div class="min-w-0 flex-1">
        <h3 :id="field('title')" class="text-base font-semibold">{{ title }}</h3>
        <p v-if="description" class="mt-0.5 text-xs text-muted-foreground">{{ description }}</p>
        <slot name="meta" />
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <Label :for="field('enabled')" class="text-sm font-normal text-muted-foreground"
          >接口启用</Label
        >
        <Switch
          :id="field('enabled')"
          v-model="form.enabled"
          :disabled="busy"
          :aria-describedby="enabledHint ? field('enabled-hint') : undefined"
        />
      </div>
      <p
        v-if="enabledHint"
        :id="field('enabled-hint')"
        class="basis-full text-xs text-muted-foreground"
      >
        {{ enabledHint }}
      </p>
    </header>
    <form
      class="grid grid-cols-1 gap-x-6 gap-y-4 px-4 py-4 sm:grid-cols-[7rem_minmax(0,1fr)] sm:px-5"
      novalidate
      @submit.prevent="submit"
    >
      <Label :for="field('url')" class="sm:mt-2.5">接口地址</Label>
      <div class="min-w-0 space-y-1.5">
        <Input
          :id="field('url')"
          v-model="form.apiUrl"
          type="url"
          maxlength="2048"
          autocomplete="off"
          placeholder="https://"
          :disabled="busy"
          :aria-describedby="modeHint ? field('url-hint') : undefined"
        />
        <p v-if="modeHint" :id="field('url-hint')" class="text-xs text-muted-foreground">
          {{ modeHint }}
        </p>
      </div>

      <template v-if="!credentialless">
        <Label :for="field('model')" class="sm:mt-2.5">模型名</Label>
        <div class="min-w-0 space-y-1.5">
          <Input
            :id="field('model')"
            v-model="form.model"
            maxlength="128"
            autocomplete="off"
            :readonly="fixedModel"
            :class="{ 'bg-muted/50': fixedModel }"
            :disabled="busy"
          />
          <p v-if="fixedModel" class="text-xs text-muted-foreground">代码固定使用 deepseek-flash</p>
        </div>

        <Label :for="showKeyInput ? field('credential') : undefined" class="sm:mt-2.5"
          >API Key</Label
        >
        <div class="min-w-0 space-y-1.5">
          <div v-if="!showKeyInput" class="flex h-9 items-center gap-3">
            <span class="font-mono text-sm">{{ hint }}</span>
            <Button
              type="button"
              variant="link"
              size="sm"
              class="h-auto px-0"
              :disabled="busy"
              @click="changingKey = true"
              >更换 Key</Button
            >
          </div>
          <template v-else>
            <div class="flex items-center gap-2">
              <Input
                :id="field('credential')"
                v-model="form.credential"
                name="provider-credential"
                type="password"
                maxlength="1024"
                autocomplete="new-password"
                data-1p-ignore
                data-lpignore="true"
                spellcheck="false"
                :placeholder="hasKey ? '输入新的 API Key' : '尚未配置，请输入 API Key'"
                :aria-describedby="field('credential-hint')"
                :disabled="busy"
              />
              <Button
                v-if="hasKey"
                type="button"
                variant="ghost"
                size="sm"
                :disabled="busy"
                @click="cancelKey"
                >取消</Button
              >
            </div>
            <p :id="field('credential-hint')" class="text-xs text-muted-foreground">
              {{ hasKey ? `当前 ${hint}；留空表示保留原 Key。` : '保存后只显示末 4 位。' }}
            </p>
          </template>
        </div>

        <Label :for="field('timeout')" class="sm:mt-2.5">超时</Label>
        <div class="flex items-center gap-2">
          <Input
            :id="field('timeout')"
            v-model="form.timeoutSeconds"
            type="number"
            inputmode="numeric"
            min="5"
            max="600"
            step="1"
            class="w-28 tabular-nums"
            :disabled="busy"
          />
          <span class="text-sm text-muted-foreground">秒（5–600）</span>
        </div>

        <template v-if="research">
          <Label :for="field('web-search')" class="sm:mt-0.5">联网搜索</Label>
          <Switch :id="field('web-search')" v-model="form.webSearchEnabled" :disabled="busy" />
        </template>
      </template>

      <p v-if="validation || feedback" role="alert" class="text-sm text-destructive sm:col-start-2">
        {{ validation || feedback }}
      </p>
      <!-- 保存栏：只在有改动时出现，吸附在可视区底部。 -->
      <div
        v-if="changed"
        class="sticky bottom-0 -mx-4 -mb-4 flex rounded-b-xl flex-wrap items-center justify-between gap-2 border-t bg-card/95 px-4 py-3 backdrop-blur sm:col-span-2 sm:-mx-5 sm:px-5"
      >
        <span class="text-sm text-muted-foreground">有未保存的修改</span>
        <div class="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" :disabled="busy" @click="discard"
            >放弃</Button
          >
          <Button type="submit" size="sm" :disabled="busy"
            ><Loader2 v-if="busy" class="animate-spin" />保存</Button
          >
        </div>
      </div>
    </form>
  </section>
</template>
