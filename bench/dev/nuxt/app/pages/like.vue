<script setup lang="ts">
const n = ref(0);
const like = async () => (n.value = (await $fetch("/api/like", { method: "POST", body: { slug: "signals" } })).likes);
</script>

<template>
  <div>
    <h1>Like</h1>
    <button id="b" @click="like">Like</button>
    <p id="n">{{ n }}</p>
  </div>
</template>
