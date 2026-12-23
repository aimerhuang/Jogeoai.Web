<script setup lang="ts">
import OnboardingLayout from './OnboardingLayout.vue'
import TeamStep from './steps/TeamStep.vue'
import BrandStep from './steps/BrandStep.vue'
import PromptsStep from './steps/PromptsStep.vue'
import CompetitorsStep from './steps/CompetitorsStep.vue'
import DoneStep from './steps/DoneStep.vue'
import { createOnboardingFlow } from './useOnboardingFlow'

const flow = createOnboardingFlow()
</script>

<template>
  <OnboardingLayout>
    <TeamStep v-if="flow.step.value === 1" />
    <BrandStep v-else-if="flow.step.value === 2" />
    <PromptsStep v-else-if="flow.step.value === 3" />
    <CompetitorsStep v-else-if="flow.step.value === 4" />
    <DoneStep v-else />
  </OnboardingLayout>
</template>
