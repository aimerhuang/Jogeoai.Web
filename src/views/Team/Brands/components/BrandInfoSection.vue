<script setup lang="ts">
import { computed } from 'vue'
import { ChartNoAxesCombined, Info, Loader2, Pencil } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import type { Brand } from '@/types'
import {
  BRAND_LIMITS,
  LOCALE_OPTIONS,
  localeLabel,
  websiteUrl,
  type BrandForm,
  type BrandFormErrors,
} from '../logic'

/** 品牌信息：只读网格与编辑表单同一组件；「编辑」切换，保存带 expectedVersion（由页面负责）。 */
const props = defineProps<{
  brand: Brand
  editing: boolean
  form: BrandForm
  errors: BrandFormErrors
  saving: boolean
  canEdit: boolean
}>()
const emit = defineEmits<{
  'update:form': [value: BrandForm]
  edit: []
  cancel: []
  save: []
}>()

const locale = computed(() => localeLabel(props.brand.defaultLocale))
const site = computed(() => websiteUrl(props.brand.primaryDomain))
const aliases = computed(() => (props.brand.aliases ?? []).join('、'))
function patch(value: Partial<BrandForm>) {
  emit('update:form', { ...props.form, ...value })
}
const length = (value: string) => [...value].length
</script>

<template>
  <section
    id="brand-info"
    class="scroll-mt-20 rounded-xl border bg-card"
    aria-labelledby="brand-info-title"
  >
    <header class="flex items-center justify-between gap-3 border-b px-5 py-3">
      <h3 id="brand-info-title" class="flex items-center gap-2 text-sm font-semibold">
        <Info class="size-4 text-primary" aria-hidden="true" />
        品牌信息
      </h3>
      <div v-if="editing" class="flex items-center gap-2">
        <Button variant="outline" size="sm" :disabled="saving" @click="emit('cancel')">取消</Button>
        <Button size="sm" :disabled="saving" @click="emit('save')">
          <Loader2 v-if="saving" class="animate-spin" />
          保存
        </Button>
      </div>
      <Button
        v-else-if="canEdit"
        variant="ghost"
        size="sm"
        class="text-muted-foreground"
        @click="emit('edit')"
      >
        <Pencil />
        编辑
      </Button>
      <span v-else class="text-xs text-muted-foreground">当前角色只读</span>
    </header>

    <!-- 只读态 -->
    <div v-if="!editing" class="divide-y">
      <dl class="grid grid-cols-1 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-2 xl:grid-cols-4">
        <div class="min-w-0">
          <dt class="text-xs text-muted-foreground">品牌名称</dt>
          <dd class="mt-1 truncate text-sm font-medium" :title="brand.name">{{ brand.name }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted-foreground">品牌别名</dt>
          <dd class="mt-1 truncate text-sm" :title="aliases">{{ aliases || '—' }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted-foreground">品牌语言</dt>
          <dd class="mt-1 text-sm">
            <span v-if="locale.flag" class="mr-1" aria-hidden="true">{{ locale.flag }}</span>
            {{ locale.label }}
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted-foreground">备注</dt>
          <dd class="mt-1 truncate text-sm" :title="brand.remark ?? ''">
            {{ brand.remark || '—' }}
          </dd>
        </div>
      </dl>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
        <div class="min-w-0 flex-1">
          <p class="text-xs text-muted-foreground">官网</p>
          <p class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <a
              v-if="site"
              :href="site"
              target="_blank"
              rel="noopener noreferrer"
              class="truncate text-primary hover:underline"
              >{{ site }}</a
            >
            <span v-else>未填写官网</span>
            <RouterLink
              to="/overview/citations"
              class="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              <ChartNoAxesCombined class="size-3.5" aria-hidden="true" />
              域名分析
            </RouterLink>
          </p>
        </div>
        <div class="flex items-center gap-2 text-xs text-muted-foreground">
          自动追踪官网
          <Switch
            :model-value="!!brand.primaryDomain && (brand.includeSubdomains ?? false)"
            disabled
            aria-label="自动追踪官网"
          />
        </div>
      </div>
      <div class="px-5 py-4">
        <p class="text-xs text-muted-foreground">描述</p>
        <p class="mt-1 whitespace-pre-line text-sm">{{ brand.description || '—' }}</p>
      </div>
    </div>

    <!-- 编辑态 -->
    <form v-else class="space-y-4 px-5 py-4" @submit.prevent="emit('save')">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div class="space-y-1.5">
          <Label for="brand-name">品牌名称 <span class="text-destructive">*</span></Label>
          <Input
            id="brand-name"
            :model-value="form.name"
            :maxlength="BRAND_LIMITS.name"
            :aria-invalid="!!errors.name"
            @update:model-value="patch({ name: String($event) })"
          />
          <p v-if="errors.name" class="text-xs text-destructive">{{ errors.name }}</p>
        </div>
        <div class="space-y-1.5">
          <Label for="brand-aliases">品牌别名</Label>
          <Input
            id="brand-aliases"
            :model-value="form.aliases"
            placeholder="多个别名用逗号或换行分隔"
            @update:model-value="patch({ aliases: String($event) })"
          />
        </div>
        <div class="space-y-1.5">
          <Label>品牌语言</Label>
          <Select
            :model-value="form.defaultLocale"
            @update:model-value="patch({ defaultLocale: String($event) })"
          >
            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="item in LOCALE_OPTIONS" :key="item.value" :value="item.value">
                <span class="mr-1" aria-hidden="true">{{ item.flag }}</span
                >{{ item.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <p v-if="errors.defaultLocale" class="text-xs text-destructive">
            {{ errors.defaultLocale }}
          </p>
        </div>
        <div class="space-y-1.5">
          <Label for="brand-remark">备注</Label>
          <Input
            id="brand-remark"
            :model-value="form.remark"
            :maxlength="BRAND_LIMITS.remark"
            placeholder="团队内部标注"
            :aria-invalid="!!errors.remark"
            @update:model-value="patch({ remark: String($event) })"
          />
          <p v-if="errors.remark" class="text-xs text-destructive">{{ errors.remark }}</p>
        </div>
      </div>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <div class="space-y-1.5">
          <Label for="brand-domain">官网（可选）</Label>
          <Input
            id="brand-domain"
            :model-value="form.primaryDomain"
            placeholder="example.com"
            :aria-invalid="!!errors.primaryDomain"
            @update:model-value="patch({ primaryDomain: String($event) })"
          />
          <p v-if="errors.primaryDomain" class="text-xs text-destructive">
            {{ errors.primaryDomain }}
          </p>
          <p v-else class="text-xs text-muted-foreground">
            官网可留空；清空后保存可移除官网。非空时只保存域名。
          </p>
        </div>
        <label class="flex items-center gap-2 pb-5 text-xs text-muted-foreground">
          自动追踪官网
          <Switch
            :model-value="!!form.primaryDomain.trim() && form.includeSubdomains"
            :disabled="!form.primaryDomain.trim()"
            aria-label="自动追踪官网"
            @update:model-value="patch({ includeSubdomains: $event })"
          />
        </label>
      </div>
      <div class="space-y-1.5">
        <Label for="brand-description">描述</Label>
        <Textarea
          id="brand-description"
          :model-value="form.description"
          rows="4"
          :maxlength="BRAND_LIMITS.description"
          placeholder="品牌定位、主要产品或服务"
          :aria-invalid="!!errors.description"
          @update:model-value="patch({ description: String($event) })"
        />
        <div class="flex justify-between text-xs text-muted-foreground">
          <span v-if="errors.description" class="text-destructive">{{ errors.description }}</span>
          <span v-else />
          <span class="tabular-nums"
            >{{ length(form.description) }} / {{ BRAND_LIMITS.description }}</span
          >
        </div>
      </div>
      <button type="submit" class="sr-only">保存</button>
    </form>
  </section>
</template>
