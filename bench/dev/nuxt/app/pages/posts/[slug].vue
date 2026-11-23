<script setup lang="ts">
const route = useRoute();
// from the server (its endpoint), as every app of the benchmarks: a page's data lives there
const { data: post } = await useFetch(`/api/posts/${route.params.slug}`);
</script>

<template>
  <article v-if="post"><h1>{{ post.title }}</h1><p>{{ post.body }}</p></article>
  <h1 v-else>Not found</h1>
</template>
