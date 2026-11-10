<script setup lang="ts">
import Row from "./Row.vue";
defineProps<{ title: string; rows: { id: number; label: string }[]; selected: number }>();
</script>
<template>
  <div class="page">
    <header>
      <h1>{{ title }}</h1>
      <p>{{ rows.length }} rows</p>
    </header>
    <table class="table">
      <tbody>
        <Row v-for="row in rows" :key="row.id" :row="row" :selected="row.id === selected" />
      </tbody>
    </table>
  </div>
</template>
