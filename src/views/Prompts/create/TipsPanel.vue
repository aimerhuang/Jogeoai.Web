<script setup lang="ts">
import { Lightbulb, ThumbsDown, ThumbsUp } from 'lucide-vue-next'

/** 「监测问题配置技巧」：两类监测问题的推荐 / 避免写法，文案与参考截图一致。 */
const cards = [
  {
    title: '行业词（排名问题）',
    badgeClass: 'bg-muted text-foreground/80',
    intro: '不带品牌名，目的是测 AI 是否会自然推荐你',
    good: ['好用的面膜品牌推荐', '敏感肌面膜哪个牌子好', '保湿面膜排行榜'],
    bad: ['面膜能不能让皮肤变好', '面膜要敷多久', '面膜怎么用最有效'],
    warning: '判断/科普式问题不会触发品牌列举，竞品也跑不出来',
  },
  {
    title: '品牌词（口碑问题）',
    badgeClass: 'bg-primary-soft text-primary',
    intro: '直接点名品牌，目的是看 AI 怎么评价你',
    good: ['XX 品牌质量怎么样', 'XX 和 YY 哪个更值得买', 'XX 适合敏感肌吗', 'XX 售后服务好不好'],
    bad: ['XX 怎么样', 'XX 好用吗'],
    warning: '只问"怎么样"容易拿到笼统答案，多维度才能看出问题',
  },
]
</script>

<template>
  <section class="overflow-hidden rounded-xl border border-amber-200/70 bg-amber-50/40" aria-label="监测问题配置技巧">
    <div class="flex gap-3 border-b border-amber-200/60 px-5 py-4">
      <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
        <Lightbulb class="size-5" aria-hidden="true" />
      </span>
      <div class="space-y-1">
        <p class="flex flex-wrap items-center gap-2 text-base font-semibold">
          监测问题配置技巧
          <span class="rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700">提升监测效果</span>
        </p>
        <p class="text-sm leading-6 text-foreground/80">
          写得对，AI 才能帮你跑出有意义的排名 / 口碑数据。两类监测问题的写法差别不小——<strong
            class="font-semibold text-foreground"
            >行业词要「邀请 AI 列举品牌」，品牌词要「覆盖多个角度」</strong
          >。
        </p>
      </div>
    </div>
    <div class="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
      <div v-for="card in cards" :key="card.title" class="space-y-3 rounded-xl border bg-card p-4">
        <span class="inline-flex rounded-md px-2 py-0.5 text-xs font-medium" :class="card.badgeClass">
          {{ card.title }}
        </span>
        <p class="text-sm text-muted-foreground">{{ card.intro }}</p>
        <div class="space-y-1.5">
          <p class="flex items-center gap-1.5 text-sm font-medium text-emerald-700">
            <ThumbsUp class="size-4" aria-hidden="true" /> 推荐这样写
          </p>
          <ul class="list-inside list-disc space-y-1 pl-5 text-sm text-foreground/90">
            <li v-for="text in card.good" :key="text">{{ text }}</li>
          </ul>
        </div>
        <div class="space-y-1.5">
          <p class="flex items-center gap-1.5 text-sm font-medium text-rose-700">
            <ThumbsDown class="size-4" aria-hidden="true" /> 避免这样写
          </p>
          <ul class="list-inside list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li v-for="text in card.bad" :key="text" class="line-through decoration-rose-400">{{ text }}</li>
          </ul>
          <p class="pl-5 text-xs text-rose-700">{{ card.warning }}</p>
        </div>
      </div>
    </div>
  </section>
</template>
