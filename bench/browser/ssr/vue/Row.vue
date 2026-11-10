<script setup lang="ts">
defineProps<{ row: { id: number; label: string }; selected: boolean }>();
</script>
<template>
  <tr :class="selected ? 'danger' : ''">
    <td class="col-md-1">{{ row.id }}</td>
    <td class="col-md-4"><a>{{ row.label }}</a></td>
    <td class="col-md-1"><button @click="() => {}">x</button></td>
  </tr>
</template>
