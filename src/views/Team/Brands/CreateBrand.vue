<script setup lang="ts">
import { ArrowLeft, Loader2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import BrandProfileForm from '@/components/brand/BrandProfileForm.vue'
import { useBrandCreate } from '@/composables/useBrandCreate'
const {
  user,
  subscription,
  draft,
  busy,
  error,
  created,
  canEdit,
  limit,
  valid,
  canReplay,
  submit,
} = useBrandCreate()
</script>

<template>
  <main class="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-6">
    <div>
      <RouterLink
        to="/team/brands"
        class="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        ><ArrowLeft class="size-4" />返回品牌管理</RouterLink
      >
      <h1 class="mt-4 text-xl font-semibold">添加品牌</h1>
      <p class="mt-1 text-sm text-muted-foreground">
        填写品牌名称、别名、简介和网址，可用智能识别补全后创建。现有品牌不会被修改。
      </p>
    </div>
    <p v-if="!canEdit" role="alert" class="rounded-xl border bg-muted p-4 text-sm">
      当前角色只读，不能识别或创建品牌。
    </p>
    <p
      v-else-if="limit.reached && !created"
      role="alert"
      class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm"
    >
      已达 {{ limit.current }}/{{ limit.limit }} 个品牌上限。<RouterLink
        to="/subscription"
        class="text-primary hover:underline"
        >升级套餐</RouterLink
      >
    </p>
    <form class="space-y-6 rounded-xl border bg-card p-4 sm:p-6" @submit.prevent="submit">
      <BrandProfileForm
        v-model="draft"
        :context-key="user.contextKey"
        :can-edit="canEdit"
        :disabled="busy || !!created"
      />
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <div class="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <p class="text-xs text-muted-foreground">
          {{
            subscription.current
              ? `当前已用 ${limit.current} 个品牌`
              : '套餐用量尚未加载，创建时由服务端校验'
          }}
        </p>
        <Button
          type="submit"
          :disabled="busy || !canEdit || !valid || (limit.reached && !created && !canReplay)"
          ><Loader2 v-if="busy" class="animate-spin" />{{
            created ? '查看已创建品牌' : busy ? '正在创建…' : '确认创建品牌'
          }}</Button
        >
      </div>
    </form>
  </main>
</template>
