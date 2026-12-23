<script setup lang="ts">
import { ArrowRight, ClipboardList, History, LoaderCircle, Sparkles } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatDate } from '@/utils/format'
import { MAX_FIELD_LENGTH, fieldLength, fields } from './form'
import { useFreeCheckForm } from './useFreeCheckForm'

const props = withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false })
const emit = defineEmits<{ (e: 'submitted', token: string): void }>()

const router = useRouter()
const {
  input,
  errors,
  recent,
  checking,
  submitting,
  canSubmit,
  statusText,
  quotaReached,
  createError,
  loadAvailability,
  update,
  touch,
  fillExample,
  paste,
  submit,
} = useFreeCheckForm((token) => {
  emit('submitted', token)
  void router.push(`/check/${token}`)
})
</script>

<template>
  <section
    id="free-check"
    aria-labelledby="form-heading"
    tabindex="-1"
    :class="
      props.embedded
        ? 'min-w-0'
        : 'min-w-0 scroll-mt-6 rounded-2xl border border-border bg-card p-6 sm:p-8'
    "
  >
    <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <span
          class="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"
        >
          <ClipboardList aria-hidden="true" class="size-5" />
        </span>
        <div>
          <h2 id="form-heading" class="text-xl font-semibold tracking-tight">免费品牌体检</h2>
          <p class="text-xs text-muted-foreground">
            无需注册 · 自动对比品牌与竞品在 AI 中的推荐表现
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="h-8 gap-1.5 text-xs text-primary hover:bg-primary-soft hover:text-primary"
        :disabled="submitting"
        @click="fillExample"
      >
        <Sparkles aria-hidden="true" class="size-3.5" />
        填入示例
      </Button>
    </div>

    <form novalidate @submit.prevent="submit">
      <fieldset class="min-w-0 space-y-4" :disabled="submitting">
        <div v-for="field in fields" :key="field.key" class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <Label :for="`check-${field.key}`" class="text-sm font-medium">{{ field.label }}</Label>
            <span
              class="text-xs tabular-nums"
              :class="
                fieldLength(input[field.key]) > MAX_FIELD_LENGTH
                  ? 'text-destructive'
                  : 'text-muted-foreground'
              "
            >
              {{ fieldLength(input[field.key]) }} / {{ MAX_FIELD_LENGTH }}
            </span>
          </div>
          <Input
            :id="`check-${field.key}`"
            :name="field.key"
            type="text"
            required
            autocomplete="off"
            class="h-11 bg-background px-3.5"
            :placeholder="field.placeholder"
            :model-value="input[field.key]"
            :aria-invalid="!!errors[field.key]"
            :aria-describedby="errors[field.key] ? `error-${field.key}` : `hint-${field.key}`"
            @update:model-value="update(field.key, $event)"
            @blur="touch(field.key)"
            @paste="paste($event, field.key)"
          />
          <p
            v-if="errors[field.key]"
            :id="`error-${field.key}`"
            class="text-xs text-destructive"
            role="alert"
          >
            {{ errors[field.key] }}
          </p>
          <p v-else :id="`hint-${field.key}`" class="text-xs text-muted-foreground">
            {{ field.hint }}
          </p>
        </div>
      </fieldset>

      <p
        class="mt-4 rounded-xl bg-muted px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground"
      >
        将向当前可用 AI 平台发起 2 道品类提问 + 1
        道对比提问；后台排队采集完成后，保存报告链接即可随时回看。
      </p>

      <p
        v-if="statusText"
        class="mt-3 text-sm leading-relaxed"
        :class="canSubmit || checking ? 'text-muted-foreground' : 'text-destructive'"
        role="status"
      >
        {{ statusText }}
        <RouterLink
          v-if="quotaReached"
          class="font-medium text-primary underline underline-offset-4"
          to="/register"
          >注册账号</RouterLink
        >
        <button
          v-if="!checking && !submitting && !canSubmit"
          type="button"
          class="ms-1 font-medium text-foreground underline underline-offset-4"
          @click="loadAvailability"
        >
          重新检查
        </button>
      </p>

      <p v-if="createError" class="mt-3 text-sm text-destructive" role="alert">{{ createError }}</p>

      <Button
        type="submit"
        :disabled="!canSubmit"
        class="mt-4 h-11 w-full justify-between rounded-full px-5 text-sm"
      >
        <span>{{
          submitting ? '正在创建体检…' : checking ? '正在检查名额…' : '开始免费体检'
        }}</span>
        <LoaderCircle
          v-if="submitting || checking"
          aria-hidden="true"
          class="size-4 animate-spin"
        />
        <ArrowRight v-else aria-hidden="true" class="size-4" />
      </Button>

      <div v-if="recent.length" class="mt-5 border-t border-border pt-4">
        <p class="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <History aria-hidden="true" class="size-3.5" />
          最近体检记录
        </p>
        <ul class="space-y-1.5">
          <li v-for="item in recent" :key="item.token">
            <RouterLink
              :to="`/check/${item.token}`"
              class="flex items-center justify-between gap-3 rounded-lg border border-transparent bg-muted/60 px-3 py-2 text-xs transition-colors hover:border-border hover:bg-muted"
              @click="emit('submitted', item.token)"
            >
              <span class="min-w-0 truncate font-medium text-foreground">
                <template v-if="item.brandName && item.competitorName">
                  {{ item.brandName }} vs {{ item.competitorName }}
                  <span v-if="item.category" class="font-normal text-muted-foreground">
                    · {{ item.category }}
                  </span>
                </template>
                <template v-else>查看历史体检报告</template>
              </span>
              <span class="shrink-0 tabular-nums text-muted-foreground">
                {{ formatDate(item.createdAt) }}
              </span>
            </RouterLink>
          </li>
        </ul>
      </div>
    </form>
  </section>
</template>
