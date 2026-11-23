<script setup lang="ts">
useHead({ title: "blog" });
// from the server (its endpoint), as every app of the benchmarks: a page's data lives there
const { data: posts } = await useFetch("/api/posts");
</script>

<template>
  <div>
    <h1>Posts</h1>
    <ul class="posts">
      <li v-for="p in posts" :key="p.slug">
        <NuxtLink :to="`/posts/${p.slug}`">{{ p.title }}</NuxtLink>
        <p>{{ p.summary }}</p>
      </li>
    </ul>
  </div>
</template>
