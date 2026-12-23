<script setup lang="ts">
import { ref } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CHANNEL_MAX, CHANNEL_SUGGESTIONS, type LinkForm } from '../logic'

/**
 * 「直接关联已发布链接」表单：链接、渠道、发布日期。提交交给 addLink（详情页与列表「管理发布链接」弹框
 * 都传 useArticleDetail().addLink，登记后未追踪时自动开启追踪）；返回 null 表示已登记，否则在表单内显示错误。
 * 每次挂载都是空表单。
 */
const props = withDefaults(
  defineProps<{
    addLink: (form: LinkForm) => Promise<string | null>
    submitting: boolean
    /** 同一页面出现多个表单时区分 id。 */
    idPrefix?: string
  }>(),
  { idPrefix: 'publication' },
)
const emit = defineEmits<{ cancel: []; done: [] }>()

const form = ref<LinkForm>({ url: '', channel: '', publishedAt: '' })
const formError = ref('')
const today = new Intl.DateTimeFormat('sv-SE').format(new Date())

async function submit() {
  if (props.submitting) return
  formError.value = ''
  const failure = await props.addLink({ ...form.value })
  if (failure) formError.value = failure
  else emit('done')
}
</script>

<template>
  <form class="space-y-3 rounded-lg border bg-muted/30 p-3" novalidate @submit.prevent="submit">
    <div class="space-y-1.5">
      <Label :for="`${idPrefix}-url`" class="text-xs">
        发布链接<span class="text-rose-500">*</span>
      </Label>
      <Input
        :id="`${idPrefix}-url`"
        v-model="form.url"
        type="url"
        inputmode="url"
        placeholder="https://"
        autocomplete="off"
        class="h-8 text-sm"
      />
    </div>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div class="space-y-1.5">
        <Label :for="`${idPrefix}-channel`" class="text-xs">渠道（可选）</Label>
        <Input
          :id="`${idPrefix}-channel`"
          v-model="form.channel"
          :list="`${idPrefix}-channel-options`"
          :maxlength="CHANNEL_MAX"
          placeholder="如 知乎"
          class="h-8 text-sm"
        />
        <datalist :id="`${idPrefix}-channel-options`">
          <option v-for="channel in CHANNEL_SUGGESTIONS" :key="channel" :value="channel" />
        </datalist>
      </div>
      <div class="space-y-1.5">
        <Label :for="`${idPrefix}-date`" class="text-xs">发布日期（可选）</Label>
        <Input
          :id="`${idPrefix}-date`"
          v-model="form.publishedAt"
          type="date"
          :max="today"
          class="h-8 text-sm"
        />
      </div>
    </div>
    <p v-if="formError" class="text-xs text-destructive" role="alert">{{ formError }}</p>
    <p v-else class="text-xs text-muted-foreground">
      默认关联当前版本；官网/第三方归属由系统按品牌域名判断。
    </p>
    <div class="flex justify-end gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        :disabled="submitting"
        @click="emit('cancel')"
      >
        取消
      </Button>
      <Button type="submit" size="sm" :disabled="submitting">
        <Loader2 v-if="submitting" class="animate-spin" />保存并追踪
      </Button>
    </div>
  </form>
</template>
