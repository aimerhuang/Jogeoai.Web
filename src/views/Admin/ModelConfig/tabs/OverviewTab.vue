<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, CircleCheck, Loader2 } from 'lucide-vue-next'
import ModelMark from '@/components/common/ModelMark.vue'
import { tagClass } from '@/components/common/tag'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { formatNumber } from '@/utils/format'
import { RouterLink } from 'vue-router'
import StatusDot from '../components/StatusDot.vue'
import { useModelConfig } from '../context'
import { channelModified, collectingStates, usableArticleModels, type ModelTab } from '../logic'
import { routeSummary } from '../routes'

const { page, domestic, international, channelList, issues, toggleVisibility, toggleChannel } =
  useModelConfig()
const { channels, visibility, pool, articleModels, routes, busy, feedback } = page

const models = computed(() => [...domestic.value, ...international.value])
const counted = computed(() => models.value.filter((row) => row.state.key !== 'unknown'))
const running = computed(
  () => models.value.filter((row) => collectingStates.includes(row.state.key)).length,
)
const closed = computed(() => models.value.filter((row) => row.state.key === 'off').length)
/** 所有综合状态都读到之前不显示数字，避免把“未加载”显示成 0。 */
const statesReady = computed(() => counted.value.length === models.value.length)

type Stat = {
  label: string
  value: string | null
  note: string
  to?: ModelTab
  error?: string
  tone?: 'good' | 'warn' | 'bad'
}
const stats = computed<Stat[]>(() => {
  const article = articleModels.data
  const usable = article?.migrated ? usableArticleModels(article.items) : null
  return [
    {
      label: '运行中的采集模型',
      value: statesReady.value
        ? `${formatNumber(running.value)} / ${formatNumber(models.value.length)}`
        : routes.data?.migrated === false
          ? '—'
          : null,
      // 与「待处理」卡片口径不同（国外大模型共用一条接入问题），这里按模型数说“未运行”。
      note: statesReady.value
        ? `已关闭 ${formatNumber(closed.value)} · 未运行 ${formatNumber(
            models.value.length - running.value - closed.value,
          )}`
        : routes.data?.migrated === false
          ? '采集方式需先执行迁移 093'
          : '',
      error: routes.error,
      tone: statesReady.value ? (running.value ? 'good' : 'bad') : undefined,
    },
    {
      label: '待处理',
      value: formatNumber(issues.value.length),
      note: issues.value.length ? '见下方清单' : '一切正常',
      tone: issues.value.length ? 'warn' : 'good',
    },
    {
      label: '国外大模型可用密钥',
      value: pool.data
        ? `${formatNumber(pool.data.availableKeys)} / ${formatNumber(pool.data.totalKeys)}`
        : null,
      note: pool.data
        ? `剩余额度 ${formatNumber(pool.data.knownCreditsRemaining, 2)}`
        : pool.error
          ? '读取失败'
          : '',
      error: pool.error,
      to: 'AdminModelCloro',
      tone: pool.data ? (Number(pool.data.availableKeys) ? 'good' : 'bad') : undefined,
    },
    {
      label: '可用的文章写作模型',
      value: usable === null ? (article ? '—' : null) : formatNumber(usable),
      note:
        article && !article.migrated
          ? '需先执行迁移 058'
          : article
            ? `共 ${formatNumber(article.items.length)} 个，按顺序回退`
            : articleModels.error
              ? '读取失败'
              : '',
      error: articleModels.error,
      to: 'AdminModelArticle',
      tone: usable === null ? undefined : usable ? 'good' : 'bad',
    },
  ]
})
const issueTarget = (issue: (typeof issues.value)[number]) =>
  issue.engine ? { name: issue.tab, params: { engine: issue.engine } } : { name: issue.tab }
const configTarget = (group: string, engine: string) =>
  group === 'domestic'
    ? { name: 'AdminModelDomestic', params: { engine } }
    : { name: 'AdminModelCloro' }
const groupsOfModels = computed(() => [
  {
    key: 'domestic',
    title: '国内大模型',
    rows: domestic.value.map((row) => ({
      ...row,
      // 主备设置没有读到时不写渠道，状态标签已说明读取中或失败。
      access: row.route ? routeSummary(row.route) : '采集方式未读到',
      trial: row.route?.trial === true,
    })),
  },
  {
    key: 'international',
    title: '国外大模型',
    rows: international.value.map((row) => ({ ...row, access: '共享接入', trial: false })),
  },
])
</script>

<template>
  <div class="space-y-6">
    <!-- 指标卡 -->
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <component
        :is="stat.to ? RouterLink : 'div'"
        v-for="stat in stats"
        :key="stat.label"
        :to="stat.to ? { name: stat.to } : undefined"
        class="rounded-xl border bg-card px-4 py-3.5"
        :class="
          stat.to &&
          'transition-colors hover:border-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        "
      >
        <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
          <StatusDot
            v-if="stat.tone"
            :tone="stat.tone"
            :label="stat.tone === 'good' ? '正常' : '需关注'"
          />{{ stat.label }}
        </p>
        <p class="mt-1.5 text-figure font-semibold tabular-nums">
          <template v-if="stat.value !== null">{{ stat.value }}</template>
          <span v-else-if="stat.error" class="text-base font-normal text-muted-foreground"
            >读取失败</span
          >
          <span v-else class="inline-block h-8 w-20 animate-pulse rounded-lg bg-muted align-middle"
            ><span class="sr-only">读取中</span></span
          >
        </p>
        <p class="mt-1 text-xs text-muted-foreground tabular-nums">{{ stat.note || '—' }}</p>
      </component>
    </div>

    <!-- 待处理 -->
    <section aria-labelledby="issues-heading" class="space-y-3">
      <h3 id="issues-heading" class="text-base font-semibold">待处理</h3>
      <p
        v-if="!issues.length"
        role="status"
        class="flex items-center gap-2 rounded-xl border bg-card px-4 py-3.5 text-sm text-muted-foreground sm:px-5"
      >
        <CircleCheck class="size-4 text-emerald-600" />当前没有需要处理的配置。
      </p>
      <ul v-else class="divide-y rounded-xl border bg-card">
        <li
          v-for="issue in issues"
          :key="issue.key"
          class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 sm:px-5"
        >
          <strong class="text-sm font-medium">{{ issue.subject }}</strong>
          <span :class="tagClass(issue.tone)">{{ issue.label }}</span>
          <span class="min-w-0 flex-1 text-sm text-muted-foreground">{{ issue.reason }}</span>
          <Button variant="ghost" size="sm" as-child
            ><RouterLink :to="issueTarget(issue)">{{ issue.action }}<ArrowRight /></RouterLink
          ></Button>
        </li>
      </ul>
    </section>

    <!-- 采集方式紧急开关 -->
    <section aria-labelledby="channels-heading" class="space-y-3">
      <header>
        <h3 id="channels-heading" class="text-base font-semibold">采集方式紧急开关</h3>
        <p class="mt-0.5 text-xs text-muted-foreground">
          紧急情况下整体停用一种采集方式，作用于所有团队。
        </p>
      </header>
      <p v-if="channels.error" role="alert" class="rounded-xl border bg-card p-4 text-sm">
        紧急开关读取失败：{{ channels.error }}
        <Button variant="link" size="sm" @click="channels.reload()">重试</Button>
      </p>
      <p
        v-else-if="!channels.data"
        role="status"
        class="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground"
      >
        <Loader2 class="size-4 animate-spin" />正在读取紧急开关…
      </p>
      <p
        v-else-if="!channels.data.migrated"
        role="status"
        class="rounded-xl border bg-card p-4 text-sm text-muted-foreground"
      >
        国内 API 提问、App 采集和网页采集开关需要数据库迁移 060（网页采集另需 091）。
      </p>
      <template v-else>
        <p
          v-if="feedback('channels')"
          role="alert"
          class="rounded-xl border bg-card p-4 text-sm text-destructive"
        >
          {{ feedback('channels') }}
        </p>
        <p
          v-if="!channelList.length"
          role="status"
          class="rounded-xl border bg-card p-4 text-sm text-muted-foreground"
        >
          接口没有返回可开关的采集方式。
        </p>
        <div
          v-else
          role="group"
          aria-labelledby="channels-heading"
          class="divide-y rounded-xl border bg-card"
        >
          <article
            v-for="row in channelList"
            :key="row.channel"
            :aria-label="row.name"
            class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5"
            :class="{ 'bg-muted/30': !row.view.enabled }"
          >
            <div class="min-w-0 flex-1">
              <h4 class="flex flex-wrap items-center gap-2 text-sm font-medium">
                {{ row.name
                }}<span :class="tagClass(row.view.enabled ? 'good' : 'neutral')">{{
                  row.view.enabled ? '开启' : '已关闭'
                }}</span>
              </h4>
              <p class="mt-0.5 text-xs text-muted-foreground">{{ row.description }}</p>
            </div>
            <p class="shrink-0 text-xs text-muted-foreground tabular-nums">
              {{ channelModified(row.view) }}
            </p>
            <Switch
              :model-value="row.view.enabled"
              :disabled="busy('channels') || channels.loading"
              :aria-label="`启用${row.name}`"
              @update:model-value="(value) => toggleChannel(row, value)"
            />
          </article>
        </div>
      </template>
    </section>

    <!-- 采集模型全局启用 -->
    <section aria-labelledby="models-heading" class="space-y-3">
      <header>
        <h3 id="models-heading" class="text-base font-semibold">采集模型全局启用</h3>
        <p class="mt-0.5 text-xs text-muted-foreground">
          关闭后，该模型对所有品牌隐藏并停止采集。模型实际采集 = 全局启用 且
          至少有一个可用的采集渠道（国外大模型为共享接入可用）。
        </p>
      </header>
      <p
        v-if="visibility.data && !visibility.data.migrated"
        role="status"
        class="rounded-xl border bg-card p-4 text-sm text-muted-foreground"
      >
        全局启用开关需要先执行数据库迁移 057；在此之前全部模型视同启用，连接配置不受影响。
      </p>
      <p v-else-if="visibility.error" role="alert" class="rounded-xl border bg-card p-4 text-sm">
        全局启用开关读取失败：{{ visibility.error }}
        <Button variant="link" size="sm" @click="visibility.reload()">重试</Button>
      </p>
      <p
        v-if="feedback('visibility')"
        role="alert"
        class="rounded-xl border bg-card p-4 text-sm text-destructive"
      >
        {{ feedback('visibility') }}
      </p>
      <div class="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <div
          v-for="group in groupsOfModels"
          :key="group.key"
          role="group"
          :aria-labelledby="`${group.key}-heading`"
          class="rounded-xl border bg-card"
        >
          <h4
            :id="`${group.key}-heading`"
            class="border-b px-4 py-2.5 text-xs font-medium text-muted-foreground sm:px-5"
          >
            {{ group.title }}
          </h4>
          <ul class="divide-y">
            <li
              v-for="row in group.rows"
              :key="row.engine"
              class="flex items-center gap-3 px-4 py-2.5 sm:px-5"
              :class="{ 'bg-muted/30': row.state.key === 'off' }"
            >
              <span
                class="flex min-w-0 flex-1 items-center gap-2.5"
                :class="{ 'opacity-60': row.state.key === 'off' }"
              >
                <ModelMark :engine="row.engine" size="lg" />
                <span class="min-w-0">
                  <span class="flex items-center gap-2 text-sm font-medium"
                    ><span class="truncate">{{ row.name }}</span
                    ><span v-if="row.trial" :class="tagClass('primary')">试运行</span></span
                  >
                  <span
                    class="block truncate text-xs text-muted-foreground"
                    :title="row.state.reason || undefined"
                    >{{ row.access
                    }}<template v-if="row.state.reason"> · {{ row.state.reason }}</template></span
                  >
                </span>
              </span>
              <span :class="tagClass(row.state.tone)">{{ row.state.label }}</span>
              <Button
                variant="ghost"
                size="sm"
                as-child
                class="hidden sm:inline-flex"
                :aria-label="`配置${row.name}`"
                ><RouterLink :to="configTarget(group.key, row.engine)">配置</RouterLink></Button
              >
              <Switch
                v-if="row.visibility"
                :model-value="row.visibility.enabled"
                :disabled="busy('visibility') || visibility.loading"
                :aria-label="`在全系统启用${row.name}`"
                @update:model-value="(value) => toggleVisibility(row, value)"
              />
              <span v-else class="w-8 text-center text-xs text-muted-foreground">—</span>
            </li>
          </ul>
        </div>
      </div>
    </section>
  </div>
</template>
