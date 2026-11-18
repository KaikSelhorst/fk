<script setup lang="ts">
// the same page with no server function: what it costs is the difference
const n = ref(0);
const like = async () => (n.value = (await Promise.resolve({ likes: n.value + 1 })).likes);
</script>

<template>
  <div>
    <h1>Like</h1>
    <button id="b" @click="like">Like</button>
    <p id="n">{{ n }}</p>
  </div>
</template>
