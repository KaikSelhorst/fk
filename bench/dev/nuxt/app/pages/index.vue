<script setup lang="ts">
import { listPosts } from "~/data";
useHead({ title: "blog" });
const { data: posts } = await useAsyncData("posts", listPosts);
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
