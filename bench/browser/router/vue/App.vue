<script setup>
import { RouterLink, RouterView } from "vue-router";
</script>

<template>
  <nav>
    <RouterLink to="/" id="l-home" exact-active-class="active">home</RouterLink>
    <RouterLink to="/about" id="l-about">about</RouterLink>
  </nav>
  <RouterView />
</template>
