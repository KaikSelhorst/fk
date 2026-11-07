<script setup>
import { items } from "../shared.ts";
</script>

<template>
  <ul class="about">
    <li v-for="i in items" :key="i">about {{ i }}</li>
  </ul>
</template>
