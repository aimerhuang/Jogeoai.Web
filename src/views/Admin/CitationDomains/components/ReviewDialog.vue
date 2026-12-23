<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import type { CitationDomainCandidate } from '@/api/adminCitationDomains'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  CATEGORY_OPTIONS,
  categoryLabel,
  confidenceText,
  defaultSiteType,
  fetchErrorText,
  formProblem,
  initialForm,
  normalizeRuleDomain,
  REASON_MAX,
  ruleDomainOptions,
  ruleScopeText,
  SITE_TYPE_OPTIONS,
  type ApproveForm,
} from '../logic'
import type { ReviewAction } from '../useCitationDomainsPage'

const props = defineProps<{
  target: { action: ReviewAction; row: CitationDomainCandidate } | null
  busy: boolean
  /** 后端返回的错误（中文）。 */
  error: string
}>()
const emit = defineEmits<{
  close: []
  approve: [form: ApproveForm]
  reject: [reason: string]
  requeue: []
}>()

const form = ref<ApproveForm>({
  ruleDomain: '',
  includeSubdomains: true,
  category: '',
  siteType: '',
})
const reason = ref('')
watch(
  () => props.target,
  (value) => {
    if (!value) return
    form.value = initialForm(value.row)
    reason.value = ''
  },
)
const row = computed(() => props.target?.row ?? null)
const fixedRule = computed(() => !!row.value?.existingRuleDomain)
const options = computed(() => (row.value ? ruleDomainOptions(row.value.domain) : []))
const problem = computed(() => (row.value ? formProblem(row.value, form.value) : ''))
const normalizedRule = computed(() => normalizeRuleDomain(form.value.ruleDomain))
const isParentRule = computed(() => !!row.value && normalizedRule.value !== row.value.domain)

const categoryModel = computed({
  get: () => form.value.category,
  set: (value: string) => {
    const category = value as ApproveForm['category']
    // 改类别时站点粗类跟着推导（命中无类别字典行时粗类固定，由后端校验）。
    form.value = {
      ...form.value,
      category,
      siteType: category && !fixedRule.value ? defaultSiteType(category) : form.value.siteType,
    }
  },
})
const siteTypeModel = computed({
  get: () => form.value.siteType,
  set: (value: string) =>
    (form.value = { ...form.value, siteType: value as ApproveForm['siteType'] }),
})
const title = computed(() => {
  if (!props.target) return ''
  const domain = props.target.row.domain
  if (props.target.action === 'reject') return `驳回 ${domain}`
  if (props.target.action === 'requeue') return `重新识别 ${domain}`
  return props.target.row.suggestion ? `审核 ${domain}` : `为 ${domain} 定类`
})
</script>

<template>
  <Dialog :open="!!target" @update:open="(value) => !value && emit('close')">
    <DialogContent class="sm:max-w-xl">
      <template v-if="target && row">
        <DialogHeader>
          <DialogTitle class="break-all">{{ title }}</DialogTitle>
          <DialogDescription v-if="target.action === 'approve'">
            通过后规则写入全局来源域名字典，所有团队的「引用来源」立即按新类别统计（已打开的页面需要刷新）。
          </DialogDescription>
          <DialogDescription v-else-if="target.action === 'reject'">
            驳回后 90 天内不再推荐这个域名；期满仍未分类时会重新识别。
          </DialogDescription>
          <DialogDescription v-else>
            清空当前建议与尝试次数，下一次每日运行（北京时间 03:00）重新读取首页并识别。
          </DialogDescription>
        </DialogHeader>

        <template v-if="target.action === 'approve'">
          <div v-if="row.suggestion" class="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
            <p>
              模型建议：<span class="font-medium">{{
                categoryLabel(row.suggestion.websiteCategory)
              }}</span>
              <span class="text-muted-foreground tabular-nums">
                （置信度 {{ confidenceText(row.suggestion.confidence) }}）</span
              >
            </p>
            <p v-if="row.suggestion.reason" class="mt-0.5 text-muted-foreground">
              {{ row.suggestion.reason }}
            </p>
          </div>
          <div
            v-if="
              row.evidence.pageTitle ||
              row.evidence.citedTitles.length ||
              row.evidence.fetchErrorCode
            "
            class="space-y-1 text-xs"
          >
            <p v-if="row.evidence.pageTitle" class="break-words">
              <span class="text-muted-foreground">首页标题：</span>{{ row.evidence.pageTitle }}
            </p>
            <p v-else-if="row.evidence.fetchErrorCode" class="text-muted-foreground">
              {{ fetchErrorText(row.evidence.fetchErrorCode) }}
            </p>
            <p v-if="row.evidence.pageExcerpt" class="line-clamp-3 text-muted-foreground">
              {{ row.evidence.pageExcerpt }}
            </p>
            <template v-if="row.evidence.citedTitles.length">
              <p class="text-muted-foreground">被引用文章：</p>
              <ul class="space-y-0.5">
                <li v-for="item in row.evidence.citedTitles" :key="item" class="break-words">
                  · {{ item }}
                </li>
              </ul>
            </template>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="space-y-1.5">
              <Label for="citation-domain-category">类别</Label>
              <Select v-model="categoryModel" :disabled="busy">
                <SelectTrigger id="citation-domain-category" class="w-full">
                  <SelectValue placeholder="选择类别" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="item in CATEGORY_OPTIONS"
                    :key="item.value"
                    :value="item.value"
                  >
                    {{ item.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="space-y-1.5">
              <Label for="citation-domain-site-type">站点粗类</Label>
              <Select v-model="siteTypeModel" :disabled="busy || fixedRule">
                <SelectTrigger id="citation-domain-site-type" class="w-full">
                  <SelectValue placeholder="选择站点粗类" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="item in SITE_TYPE_OPTIONS"
                    :key="item.value"
                    :value="item.value"
                  >
                    {{ item.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <p v-if="form.siteType === 'media_platform'" class="text-xs text-muted-foreground">
            媒体平台会出现在内容详情的「推荐渠道」里。
          </p>

          <div v-if="fixedRule" class="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
            字典已有规则 <span class="font-medium">{{ row.existingRuleDomain }}</span
            >，只缺类别；通过后只补充类别，规则域名与站点粗类保持不变。
          </div>
          <div v-else class="space-y-1.5">
            <Label for="citation-domain-rule">规则域名</Label>
            <Input
              id="citation-domain-rule"
              v-model="form.ruleDomain"
              :disabled="busy"
              list="citation-domain-rule-options"
              autocomplete="off"
            />
            <datalist id="citation-domain-rule-options">
              <option v-for="item in options" :key="item" :value="item" />
            </datalist>
            <div class="flex items-center gap-2 text-sm">
              <Checkbox
                id="citation-domain-subdomains"
                :model-value="form.includeSubdomains"
                :disabled="busy"
                @update:model-value="
                  (checked) => (form = { ...form, includeSubdomains: checked === true })
                "
              />
              <label for="citation-domain-subdomains" class="cursor-pointer">覆盖全部子域</label>
            </div>
            <p class="text-xs text-muted-foreground">
              生效范围：{{ ruleScopeText(normalizedRule || row.domain, form.includeSubdomains) }}。
              <template v-if="isParentRule">上级域名下的其他未分类域名会一并归类。</template>
              大型门户（如 qq.com）的子站类型不同，请只写到具体子域。
            </p>
          </div>
          <p v-if="problem && form.category" class="text-xs text-rose-700" role="alert">
            {{ problem }}
          </p>
        </template>

        <div v-else-if="target.action === 'reject'" class="space-y-1.5">
          <Label for="citation-domain-reason">驳回原因（可选，最多 {{ REASON_MAX }} 字）</Label>
          <Textarea
            id="citation-domain-reason"
            v-model="reason"
            rows="3"
            :maxlength="REASON_MAX"
            :disabled="busy"
            placeholder="例如：不是网站、建议类别不对且无法判断"
          />
          <p class="text-xs text-muted-foreground">只写入后台审计日志。</p>
        </div>

        <p
          v-if="error"
          class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          role="alert"
        >
          {{ error }}
        </p>
        <DialogFooter>
          <Button variant="outline" :disabled="busy" @click="emit('close')">取消</Button>
          <Button
            v-if="target.action === 'approve'"
            :disabled="busy || !!problem"
            @click="emit('approve', form)"
          >
            <Loader2 v-if="busy" class="animate-spin" />
            通过并写入字典
          </Button>
          <Button
            v-else-if="target.action === 'reject'"
            variant="destructive"
            :disabled="busy"
            @click="emit('reject', reason)"
          >
            <Loader2 v-if="busy" class="animate-spin" />
            驳回
          </Button>
          <Button v-else :disabled="busy" @click="emit('requeue')">
            <Loader2 v-if="busy" class="animate-spin" />
            重新识别
          </Button>
        </DialogFooter>
      </template>
    </DialogContent>
  </Dialog>
</template>
