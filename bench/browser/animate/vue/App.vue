<script setup>
// Idiomatic Vue 3: <TransitionGroup> and its classes (the CSS in main.ts).
import { shallowRef } from "vue";
import { ids } from "../shared.ts";

const rows = shallowRef([]);
window.app = { show: () => (rows.value = ids), hide: () => (rows.value = []) };
</script>

<template>
  <TransitionGroup name="fade" tag="ul">
    <li v-for="i in rows" :key="i" class="row">{{ i }}</li>
  </TransitionGroup>
</template>
