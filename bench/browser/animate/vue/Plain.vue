<script setup>
import { shallowRef } from "vue";
import { ids } from "../shared.ts";

const rows = shallowRef([]);
window.app = { show: () => (rows.value = ids), hide: () => (rows.value = []) };
</script>

<template>
  <ul>
    <li v-for="i in rows" :key="i" class="row">{{ i }}</li>
  </ul>
</template>
