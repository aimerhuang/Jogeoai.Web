<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import {
  ArrowRight,
  ChartNoAxesCombined,
  Layers,
  LoaderCircle,
  LockKeyhole,
  FileSearch,
} from 'lucide-vue-next'
import BrandLogo from '@/components/common/BrandLogo.vue'
import { Button } from '@/components/ui/button'
import { useUserStore } from '@/stores/user'
import { useFreeCheckReport } from './useFreeCheckReport'
import ReportAnswers from './ReportAnswers.vue'
const route = useRoute()
const user = useUserStore()
const { result, failure, load } = useFreeCheckReport(() => String(route.params.token ?? ''))
const report = computed(() => (result.value?.status === 'ready' ? result.value.report : null))
const register = computed(() => ({ name: 'Register', query: { redirect: route.path } }))
const platforms = computed(() => new Set(report.value?.matrix.map((cell) => cell.engine)).size)
const failureTitle = computed(() =>
  failure.value?.status === 410
    ? '体检报告已过期'
    : failure.value?.status === 404
      ? '未找到这份报告'
      : '暂时无法读取报告',
)
</script>

<template>
  <div class="min-h-screen bg-background">
    <header class="border-b bg-card">
      <div class="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <RouterLink :to="user.userInfo ? '/overview' : '/'" aria-label="Jogeo AI 首页"
          ><BrandLogo
        /></RouterLink>
        <RouterLink
          :to="user.userInfo ? '/overview' : { name: 'Login', query: { redirect: route.path } }"
          class="text-sm font-medium text-muted-foreground hover:text-foreground"
          >{{ user.userInfo ? '进入工作空间' : '登录' }}</RouterLink
        >
      </div>
    </header>
    <main class="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <div
        v-if="failure"
        role="alert"
        class="mx-auto max-w-xl rounded-xl border bg-card px-6 py-12 text-center"
      >
        <FileSearch class="mx-auto mb-4 size-8 text-muted-foreground" />
        <h1 class="text-xl font-semibold">{{ failureTitle }}</h1>
        <p class="my-4 text-sm text-muted-foreground">{{ failure.message }}</p>
        <Button v-if="failure.status !== 404 && failure.status !== 410" @click="load"
          >重新读取</Button
        >
        <Button v-else as-child variant="outline"><RouterLink to="/">返回首页</RouterLink></Button>
      </div>
      <div
        v-else-if="!result || !report"
        role="status"
        class="mx-auto max-w-xl rounded-xl border bg-card px-6 py-14 text-center"
      >
        <LoaderCircle class="mx-auto mb-4 size-8 animate-spin text-primary" />
        <h1 class="text-xl font-semibold">{{ result ? '正在生成报告' : '正在读取报告' }}</h1>
        <template v-if="result">
          <p class="mt-4 text-sm text-muted-foreground">
            已完成
            <strong class="tabular-nums text-foreground"
              >{{ result.completedChecks }} / {{ result.totalChecks }}</strong
            >
            条检测
          </p>
          <progress
            :value="Number(result.completedChecks)"
            :max="Number(result.totalChecks)"
            aria-label="检测进度"
            class="mt-3 h-1.5 w-full max-w-60 accent-primary"
          />
          <p class="mt-5 text-sm text-muted-foreground">可以保存此链接，稍后回来查看。</p>
        </template>
      </div>
      <div v-else class="space-y-8">
        <header>
          <p class="mb-2 break-words text-sm font-medium text-primary">
            {{ result.category }} · {{ platforms }} 个 AI App
          </p>
          <h1 class="text-figure font-semibold tracking-tight">AI 搜索品牌可见度体检简报</h1>
          <p v-if="report.partial" class="mt-3 text-sm text-muted-foreground">
            本次采集已结束。部分检测未采集，以下统计来自已取得的回答。
          </p>
        </header>
        <section aria-label="品类提问推荐对比" class="rounded-xl border bg-card p-5 sm:p-7">
          <h2 class="text-xl font-semibold">AI 在品类提问中推荐了谁？</h2>
          <p class="mt-1 text-sm text-muted-foreground">
            按回答中是否提及计数。两道品类提问共有
            {{ report.comparison.eligibleAnswers }} 条有效分析，品牌对比题单列在下方。
          </p>
          <div class="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="min-w-0 rounded-lg bg-primary-soft p-5">
              <p class="break-all text-sm font-medium text-primary">
                你的品牌 · {{ result.brandName }}
              </p>
              <p class="mt-3 font-semibold text-primary">
                <span class="text-4xl tabular-nums">{{
                  report.comparison.brandMentions ?? '—'
                }}</span
                ><span v-if="report.comparison.brandMentions != null" class="ml-2 text-sm"
                  >次推荐</span
                ><span v-else class="ml-2 text-sm">暂无有效分析</span>
              </p>
            </div>
            <div class="min-w-0 rounded-lg bg-muted p-5">
              <p class="break-all text-sm font-medium text-muted-foreground">
                竞品 · {{ result.competitorName }}
              </p>
              <p class="mt-3 font-semibold">
                <span class="text-figure tabular-nums">{{
                  report.comparison.competitorMentions ?? '—'
                }}</span
                ><span v-if="report.comparison.competitorMentions != null" class="ml-2 text-sm"
                  >次推荐</span
                ><span v-else class="ml-2 text-sm">暂无有效分析</span>
              </p>
            </div>
          </div>
        </section>
        <ReportAnswers
          :prompts="result.prompts"
          :cells="report.matrix"
          :unlocked="result.unlocked"
          :brand="result.brandName"
          :competitor="result.competitorName"
        />
        <section v-if="report.sentiment" class="rounded-xl border bg-card p-5 sm:p-6">
          <h2 class="text-xl font-semibold">回答如何评价你的品牌？</h2>
          <p class="mt-1 text-sm text-muted-foreground">
            共 {{ report.sentiment.total }} 条回答已有情感判定。
          </p>
          <dl class="mt-5 grid grid-cols-3 gap-3 text-sm">
            <div
              v-for="[label, count] in [
                ['正面', report.sentiment.positive],
                ['中性', report.sentiment.neutral],
                ['负面', report.sentiment.negative],
              ]"
              :key="label!"
              class="rounded-lg bg-muted p-3"
            >
              <dt>{{ label }}</dt>
              <dd class="mt-1 text-xl font-semibold tabular-nums">{{ count }}</dd>
            </div>
          </dl>
        </section>
        <section class="rounded-xl border bg-card p-5 sm:p-6">
          <h2 class="text-xl font-semibold">AI 引用的来源域名</h2>
          <ol v-if="report.domains.length" class="mt-3 divide-y">
            <li
              v-for="(row, index) in report.domains"
              :key="row.domain"
              class="flex items-center gap-3 py-2.5 text-sm"
            >
              <span class="tabular-nums text-muted-foreground">{{ index + 1 }}</span
              ><span class="min-w-0 flex-1 break-all font-medium">{{ row.domain }}</span
              ><span class="shrink-0 tabular-nums">{{ row.count }} 次引用</span>
            </li>
          </ol>
          <p v-else class="mt-3 text-sm text-muted-foreground">本次回答没有可统计的来源域名。</p>
        </section>
        <section v-if="!result.unlocked" class="rounded-xl border bg-card p-5 sm:p-6">
          <LockKeyhole class="mb-3 size-5 text-primary" />
          <h2 class="text-xl font-semibold">查看完整回答和引用链接</h2>
          <p class="mb-4 mt-2 text-sm text-muted-foreground">
            注册后可展开每条回答全文<span v-if="Number(report.lockedCitationCount)"
              >及 {{ report.lockedCitationCount }} 条引用链接</span
            ><span v-if="Number(report.lockedDomainCount)"
              >，另有 {{ report.lockedDomainCount }} 个来源域名</span
            >。
          </p>
          <Button as-child
            ><RouterLink :to="register">注册解锁完整报告<ArrowRight /></RouterLink
          ></Button>
        </section>
        <section class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <RouterLink
            :to="result.unlocked ? '/overview' : register"
            class="rounded-xl border bg-card p-5 hover:border-primary"
            ><ChartNoAxesCombined class="mb-3 size-5 text-primary" />
            <h2 class="font-semibold">品牌历史趋势</h2>
            <p class="mt-1 text-sm text-muted-foreground">持续记录品牌在各平台的提及变化。</p>
            <span class="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary"
              >开始持续监控 <ArrowRight class="size-4" /></span
          ></RouterLink>
          <RouterLink
            :to="result.unlocked ? '/subscription' : register"
            class="rounded-xl border bg-card p-5 hover:border-primary"
            ><Layers class="mb-3 size-5 text-primary" />
            <h2 class="font-semibold">批量监控 50 个词</h2>
            <p class="mt-1 text-sm text-muted-foreground">查看不同套餐支持的提问数和监控额度。</p>
            <span class="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary"
              >{{ result.unlocked ? '查看套餐' : '注册查看套餐' }}
              <ArrowRight class="size-4" /></span
          ></RouterLink>
        </section>
      </div>
    </main>
  </div>
</template>
