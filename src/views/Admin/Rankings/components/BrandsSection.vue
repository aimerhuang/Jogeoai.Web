<script setup lang="ts">
import { computed, ref } from 'vue'
import { Pencil, Plus } from 'lucide-vue-next'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import type { RankingBrand, RankingBrandChange } from '@/api/adminRankings'
import { formatTime } from '@/views/Admin/Users/logic'
import { brandChange, brandStatusLabel } from '../logic'
import BrandDialog from './BrandDialog.vue'

const props = defineProps<{
  brands: RankingBrand[]
  stats: { active: number; removed: number }
  busy: boolean
  create: (displayName: string, aliases: string[]) => Promise<string | null>
  update: (brandId: string, change: RankingBrandChange, success: string) => Promise<string | null>
}>()

const editing = ref<RankingBrand | null>(null)
const creating = ref(false)
const dialogOpen = computed(() => creating.value || !!editing.value)
function closeDialog() {
  creating.value = false
  editing.value = null
}
function save(displayName: string, aliases: string[]) {
  const brand = editing.value
  if (!brand) return props.create(displayName, aliases)
  const change = brandChange(brand, displayName, aliases) ?? {}
  return props.update(brand.id, change, `已保存品牌「${displayName}」`)
}

// 移出 / 恢复需要确认。
const toggling = ref<RankingBrand | null>(null)
const toggleError = ref('')
const toggleRemove = computed(() => toggling.value?.status === 'active')
async function confirmToggle() {
  const brand = toggling.value
  if (!brand) return
  const remove = brand.status === 'active'
  const failure = await props.update(
    brand.id,
    { status: remove ? 'removed' : 'active' },
    remove ? `已移出「${brand.displayName}」` : `已恢复「${brand.displayName}」`,
  )
  if (failure) toggleError.value = failure
  else toggling.value = null
}
function openToggle(brand: RankingBrand) {
  toggleError.value = ''
  toggling.value = brand
}
</script>

<template>
  <section class="rounded-xl border bg-card" aria-labelledby="ranking-brands-title">
    <div class="flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <h3 id="ranking-brands-title" class="text-base font-semibold">品牌名单</h3>
      <span class="text-xs text-muted-foreground tabular-nums">
        参与排名 {{ stats.active }} 个<template v-if="stats.removed">
          · 已移出 {{ stats.removed }} 个</template
        >
      </span>
      <Button class="ml-auto" size="sm" :disabled="busy" @click="creating = true">
        <Plus />
        新增品牌
      </Button>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full min-w-[720px] text-sm">
        <thead class="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" class="px-4 py-2.5 text-left font-medium">显示名</th>
            <th scope="col" class="px-3 py-2.5 text-left font-medium">别名</th>
            <th scope="col" class="px-3 py-2.5 text-left font-medium">状态</th>
            <th scope="col" class="px-3 py-2.5 text-left font-medium">最近修改</th>
            <th scope="col" class="px-4 py-2.5"><span class="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody v-if="!brands.length">
          <tr>
            <td colspan="5" class="px-4 py-10 text-center text-sm text-muted-foreground">
              还没有品牌。启用榜单至少需要 2 个参与排名的品牌。
            </td>
          </tr>
        </tbody>
        <tbody v-else class="divide-y">
          <tr
            v-for="brand in brands"
            :key="brand.id"
            class="align-top"
            :class="brand.status !== 'active' && 'text-muted-foreground'"
          >
            <td class="px-4 py-2.5 font-medium">{{ brand.displayName }}</td>
            <td class="max-w-[420px] px-3 py-2.5">
              <div v-if="brand.aliases.length" class="flex flex-wrap gap-1">
                <span v-for="alias in brand.aliases" :key="alias" :class="tagClass()">
                  {{ alias }}
                </span>
              </div>
              <span v-else class="text-muted-foreground">—</span>
            </td>
            <td class="px-3 py-2.5">
              <span :class="tagClass(brand.status === 'active' ? 'good' : 'neutral')">
                {{ brandStatusLabel(brand.status) }}
              </span>
            </td>
            <td class="px-3 py-2.5 whitespace-nowrap tabular-nums">
              {{ formatTime(brand.updatedAt) }}
            </td>
            <td class="px-4 py-2.5 text-right whitespace-nowrap">
              <Button
                variant="ghost"
                size="sm"
                :disabled="busy"
                :aria-label="`编辑品牌 ${brand.displayName}`"
                @click="editing = brand"
              >
                <Pencil />
                编辑
              </Button>
              <Button variant="ghost" size="sm" :disabled="busy" @click="openToggle(brand)">
                {{ brand.status === 'active' ? '移出' : '恢复' }}
              </Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <BrandDialog
      :open="dialogOpen"
      :brand="editing"
      :busy="busy"
      :save="save"
      @close="closeDialog"
    />
    <ConfirmDialog
      :open="!!toggling"
      :title="
        toggleRemove ? `移出「${toggling?.displayName}」` : `恢复「${toggling?.displayName}」`
      "
      :description="
        toggleRemove
          ? '移出后不参与之后各期的排名，已发布的往期不变；它的名称和别名仍被占用，恢复后原样生效。'
          : '恢复后从下一次计算起重新参与排名，原有别名原样生效。'
      "
      :confirm-text="toggleRemove ? '确认移出' : '确认恢复'"
      :destructive="toggleRemove"
      :busy="busy"
      @update:open="(value) => !value && (toggling = null)"
      @confirm="confirmToggle"
    >
      <p
        v-if="toggleError"
        class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        role="alert"
      >
        {{ toggleError }}
      </p>
    </ConfirmDialog>
  </section>
</template>
