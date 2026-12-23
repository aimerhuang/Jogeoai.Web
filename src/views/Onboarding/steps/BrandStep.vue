<script setup lang="ts">
import BrandProfileForm from '@/components/brand/BrandProfileForm.vue'
import { useOnboardingFlow } from '../useOnboardingFlow'
const flow = useOnboardingFlow()
</script>

<template>
  <form class="space-y-5" @submit.prevent="flow.next">
    <BrandProfileForm
      v-model="flow.brandDraft.value"
      :context-key="flow.user.contextKey"
      :can-edit="flow.canEdit.value"
      :disabled="flow.busy.value"
    />
  </form>
</template>
