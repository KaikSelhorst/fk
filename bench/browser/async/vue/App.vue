<script setup>
// Idiomatic Vue 3: async setup per card (awaited by <Suspense>), then a watch
// on the data version to reload, keeping the content.
import { ref } from "vue";
import Card from "./Card.vue";
import { ids, respond } from "../shared.ts";
import { version } from "./state.ts";

const mounted = ref(false);
window.respond = respond;
window.app = {
  mount: () => (mounted.value = true),
  refetch: () => version.value++,
  unmount: () => (mounted.value = false),
};
</script>

<template>
  <Suspense v-if="mounted">
    <div>
      <Card v-for="id in ids" :key="id" :id="id" />
    </div>
    <template #fallback><p class="loading">loading</p></template>
  </Suspense>
</template>
