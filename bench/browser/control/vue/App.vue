<script setup>
// Idiomatic Vue 3: <component :is>, Teleport, defineAsyncComponent in Suspense.
import { defineAsyncComponent, ref, shallowRef } from "vue";
import A from "./A.vue";
import B from "./B.vue";
import L from "./L.vue";
import { ids, load, respond } from "../shared.ts";

const mode = ref("");
const view = shallowRef(A);
const which = ref(0);
const lazy = shallowRef(null);
window.respond = respond;
window.app = {
  dynamicMount: () => {
    view.value = A;
    mode.value = "dynamic";
  },
  dynamicSwitch: () => (view.value = B),
  dynamicUnmount: () => (mode.value = ""),
  switchMount: () => {
    which.value = 0;
    mode.value = "switch";
  },
  switchChange: () => (which.value = 1),
  switchUnmount: () => (mode.value = ""),
  portalMount: () => (mode.value = "portal"),
  portalUnmount: () => (mode.value = ""),
  lazyMount: () => {
    lazy.value = defineAsyncComponent(() => load(L));
    mode.value = "lazy";
  },
  lazyUnmount: () => (mode.value = ""),
};
</script>

<template>
  <div v-if="mode === 'dynamic'">
    <component :is="view" v-for="i in ids" :key="i" :i="i" />
  </div>
  <div v-if="mode === 'switch'">
    <template v-for="i in ids" :key="i">
      <span v-if="which === 0" class="sa">{{ i }}</span>
      <b v-else-if="which === 1" class="sb">{{ i }}</b>
      <i v-else class="sc">{{ i }}</i>
    </template>
  </div>
  <div v-if="mode === 'portal'">
    <Teleport v-for="i in ids" :key="i" to="#target">
      <p class="p">{{ i }}</p>
    </Teleport>
  </div>
  <Suspense v-if="mode === 'lazy'">
    <div>
      <component :is="lazy" v-for="i in ids" :key="i" :i="i" />
    </div>
    <template #fallback><p class="loading">loading</p></template>
  </Suspense>
</template>
