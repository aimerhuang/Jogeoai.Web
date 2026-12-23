<script setup lang="ts">
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useOnboardingFlow } from '../useOnboardingFlow'
const flow = useOnboardingFlow()
</script>

<template>
  <form class="space-y-2" @submit.prevent="flow.next">
    <Label for="team-name">团队名称</Label>
    <Input
      id="team-name"
      v-model="flow.teamName.value"
      class="h-11 rounded-xl"
      maxlength="200"
      placeholder="例如：xx品牌名"
      :disabled="flow.busy.value"
      autofocus
    />
    <p class="text-xs text-muted-foreground">
      团队成员可以共享品牌、提问与监控数据，名称之后可以修改。
    </p>
  </form>
</template>
