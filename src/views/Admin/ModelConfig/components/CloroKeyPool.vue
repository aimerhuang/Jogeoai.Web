<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { Plus, RotateCw } from 'lucide-vue-next'
import type { CloroKey } from '@/api/modelConfig'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { formatDate, formatNumber } from '@/utils/format'
import { maskedHint, validateKey } from '../logic'
import type { ModelConfigPage } from '../context'

const props = defineProps<{ page: ModelConfigPage }>()
const { keys, pool, busy, feedback, clearFeedback } = props.page
const enabledCount = computed(() => keys.data?.filter((key) => key.enabled).length ?? 0)
const adding = ref(false)
const label = ref('')
const secret = ref('')
const invalid = ref('')
const archive = ref<CloroKey | null>(null)
const poolStatuses = { healthy: '正常', low: '额度偏低', exhausted: '已耗尽' } as const
const keyStatuses = {
  unknown: '待检查',
  active: '正常',
  exhausted: '已耗尽',
  cooling: '冷却中',
  invalid: '无效',
} as const
const summary = computed(() => {
  const data = pool.data
  if (!data) return []
  return [
    { label: '可用', value: formatNumber(data.availableKeys) },
    { label: '冷却中', value: formatNumber(data.coolingKeys) },
    { label: '已耗尽', value: formatNumber(data.exhaustedKeys) },
    { label: '无效', value: formatNumber(data.invalidKeys) },
    { label: '已知剩余额度', value: formatNumber(data.knownCreditsRemaining, 2) },
    {
      label: '最早重置',
      value: data.earliestCycleResetsAt ? formatDate(data.earliestCycleResetsAt) : '—',
    },
  ]
})
function resetAdd() {
  secret.value = ''
  label.value = ''
  invalid.value = ''
  adding.value = false
}
function openAdd() {
  clearFeedback('keys')
  resetAdd()
  adding.value = true
}
async function add() {
  if (busy('keys')) return
  invalid.value = validateKey(label.value, secret.value) ?? ''
  if (!invalid.value && (await props.page.addKey(label.value, secret.value))) resetAdd()
}
function confirmArchive(key: CloroKey) {
  clearFeedback('keys')
  archive.value = key
}
async function doArchive() {
  if (archive.value && (await props.page.archiveKey(archive.value.id))) archive.value = null
}
onBeforeUnmount(resetAdd)
</script>
<template>
  <section aria-labelledby="cloro-pool-heading" class="rounded-xl border bg-card">
    <header class="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
      <div class="min-w-0">
        <h3 id="cloro-pool-heading" class="flex items-center gap-2 text-base font-semibold">
          密钥池<span
            v-if="pool.data"
            :class="
              tagClass(
                Number(pool.data.totalKeys) === 0
                  ? 'neutral'
                  : pool.data.status === 'healthy'
                    ? 'good'
                    : pool.data.status === 'low'
                      ? 'warn'
                      : 'bad',
              )
            "
            >{{ Number(pool.data.totalKeys) === 0 ? '空池' : poolStatuses[pool.data.status] }}</span
          >
        </h3>
        <p class="mt-0.5 text-xs text-muted-foreground">
          {{
            enabledCount > 100
              ? '每次最多刷新 100 个已启用的密钥，优先刷新最久未查询的账号。'
              : '更换密钥时，请先新增密钥，再停用并归档旧密钥。'
          }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          :disabled="busy('keys') || !enabledCount"
          @click="page.refreshCredits()"
          ><RotateCw />{{ enabledCount > 100 ? '刷新一批额度' : '刷新全部额度' }}</Button
        >
        <Button size="sm" :disabled="busy('keys') || !keys.data || keys.loading" @click="openAdd"
          ><Plus />新增密钥</Button
        >
      </div>
    </header>

    <p v-if="pool.error" role="alert" class="border-b px-4 py-3 text-sm sm:px-5">
      密钥池汇总读取失败。{{ pool.error }}
      <Button variant="link" size="sm" :disabled="busy('keys')" @click="pool.reload">重试</Button>
    </p>
    <dl
      v-else-if="pool.data"
      class="grid grid-cols-2 gap-px border-b bg-border sm:grid-cols-3 xl:grid-cols-6"
    >
      <div v-for="item in summary" :key="item.label" class="bg-card px-4 py-3 sm:px-5">
        <dt class="text-xs text-muted-foreground">{{ item.label }}</dt>
        <dd class="mt-1 text-base font-semibold tabular-nums">{{ item.value }}</dd>
      </div>
    </dl>
    <p v-else role="status" class="border-b px-4 py-3 text-xs text-muted-foreground sm:px-5">
      正在读取密钥池汇总…
    </p>

    <p v-if="keys.error" role="alert" class="px-4 py-3 text-sm text-destructive sm:px-5">
      密钥列表读取失败。{{ keys.error }}
      <Button variant="link" size="sm" :disabled="busy('keys')" @click="keys.reload">重试</Button>
    </p>
    <ul v-else-if="keys.data?.length" class="divide-y">
      <li
        v-for="key in keys.data"
        :key="key.id"
        class="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-sm sm:px-5"
        :class="{ 'bg-muted/30': !key.enabled }"
      >
        <div class="min-w-0 flex-1 basis-40">
          <div class="flex flex-wrap items-center gap-2">
            <strong class="break-all font-medium">{{ key.accountLabel }}</strong
            ><span :class="tagClass(!key.enabled ? 'neutral' : key.available ? 'good' : 'warn')">{{
              !key.enabled ? '已停用' : keyStatuses[key.status]
            }}</span>
          </div>
          <p class="mt-1 font-mono text-xs text-muted-foreground">{{ maskedHint(key.keyHint) }}</p>
        </div>
        <div class="min-w-0 basis-40 text-xs text-muted-foreground">
          <p>
            剩余额度
            <span class="font-medium text-foreground tabular-nums">{{
              formatNumber(key.creditsRemaining, 2)
            }}</span>
          </p>
          <p class="mt-1 tabular-nums">最近查询 {{ formatDate(key.creditsCheckedAt) }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            :disabled="busy('keys') || keys.loading"
            @click="page.refreshCredits(key.id)"
            >刷新额度</Button
          >
          <Button
            variant="ghost"
            size="sm"
            :disabled="busy('keys') || keys.loading"
            @click="page.setKeyEnabled(key.id, !key.enabled)"
            >{{ key.enabled ? '停用' : '启用' }}</Button
          >
          <Button
            variant="ghost"
            size="sm"
            class="text-destructive"
            :disabled="busy('keys') || keys.loading"
            @click="confirmArchive(key)"
            >归档</Button
          >
        </div>
      </li>
    </ul>
    <p v-else-if="keys.data" class="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5">
      暂无密钥。先保存 Cloro 接口地址，再新增密钥。
    </p>
    <p v-else role="status" class="px-4 py-3 text-sm text-muted-foreground sm:px-5">
      正在读取密钥…
    </p>
    <p
      v-if="feedback('keys') && !adding && !archive"
      role="alert"
      class="border-t px-4 py-3 text-sm text-destructive sm:px-5"
    >
      {{ feedback('keys') }}
    </p>

    <Sheet :open="adding" @update:open="(open) => !open && !busy('keys') && resetAdd()">
      <SheetContent
        class="w-full gap-0 data-[side=right]:sm:max-w-md"
        :show-close-button="!busy('keys')"
      >
        <SheetHeader class="border-b"
          ><SheetTitle>新增 Cloro 密钥</SheetTitle
          ><SheetDescription
            >系统将查询余额以验证密钥，验证通过后启用。</SheetDescription
          ></SheetHeader
        >
        <form class="flex min-h-0 flex-1 flex-col" novalidate @submit.prevent="add">
          <div class="flex-1 space-y-4 overflow-y-auto p-4">
            <div class="space-y-1.5">
              <Label for="cloro-account-label">账号名称</Label
              ><Input
                id="cloro-account-label"
                v-model="label"
                name="cloro-account-label"
                maxlength="64"
                placeholder="便于识别的名称"
                :disabled="busy('keys')"
                autocomplete="off"
                data-1p-ignore
                data-lpignore="true"
              />
            </div>
            <div class="space-y-1.5">
              <Label for="cloro-key">API Key</Label
              ><Input
                id="cloro-key"
                v-model="secret"
                name="cloro-api-key"
                type="password"
                maxlength="1024"
                :disabled="busy('keys')"
                spellcheck="false"
                autocomplete="new-password"
                data-1p-ignore
                data-lpignore="true"
              />
            </div>
            <p v-if="invalid || feedback('keys')" role="alert" class="text-sm text-destructive">
              {{ invalid || feedback('keys') }}
            </p>
          </div>
          <SheetFooter class="flex-row justify-end border-t"
            ><Button type="button" variant="outline" :disabled="busy('keys')" @click="resetAdd"
              >取消</Button
            ><Button type="submit" :disabled="busy('keys')">{{
              busy('keys') ? '验证中…' : '验证并添加'
            }}</Button></SheetFooter
          >
        </form>
      </SheetContent>
    </Sheet>
    <ConfirmDialog
      v-if="archive"
      open
      title="归档密钥"
      :description="`归档「${archive.accountLabel}」后，它将从密钥池移除。`"
      confirm-text="确认归档"
      destructive
      :busy="busy('keys')"
      @update:open="(open) => !open && !busy('keys') && (archive = null)"
      @confirm="doArchive"
    >
      <p v-if="feedback('keys')" role="alert" class="text-sm text-destructive">
        {{ feedback('keys') }}
      </p>
    </ConfirmDialog>
  </section>
</template>
