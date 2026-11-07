<script setup>
import { useRoute } from "vue-router";
const route = useRoute();
</script>

<template>
  <p class="user">{{ route.params.id }}</p>
</template>
