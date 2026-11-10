<script setup lang="ts">
import { getPost } from "~/data";
const route = useRoute();
const { data: post } = await useAsyncData(`post-${route.params.slug}`, () => getPost(String(route.params.slug)));
</script>

<template>
  <article v-if="post"><h1>{{ post.title }}</h1><p>{{ post.body }}</p></article>
  <h1 v-else>Not found</h1>
</template>
