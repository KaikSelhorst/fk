<script setup>
import { shallowRef, watch } from "vue";
import { api } from "../shared.ts";
import { version } from "./state.ts";

const props = defineProps(["id"]);
const item = shallowRef(await api(props.id, version.value));
watch(version, async (v) => {
  item.value = await api(props.id, v);
});
</script>

<template>
  <div class="card"><b class="name">{{ item.name }}</b> <i>{{ item.score }}</i></div>
</template>
