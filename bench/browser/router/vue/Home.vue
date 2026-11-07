<script setup>
import { items } from "../shared.ts";
</script>

<template>
  <ul class="home">
    <li v-for="i in items" :key="i">home {{ i }}</li>
  </ul>
</template>
