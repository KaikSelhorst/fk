<script setup>
// Idiomatic Vue 3: a ref per cell.
import { nextTick, ref, shallowRef } from "vue";
import { changes, grid, prepare } from "../shared.ts";

const rows = shallowRef([]);

window.app = {
    prepare,
  create() {
    rows.value = grid().map((values, id) => ({ id, cells: values.map((v) => ref(v)) }));
    return nextTick();
  },
  tick(t) {
    const ch = changes(t);
    const r = rows.value;
    for (let i = 0; i < ch.length; i += 3) r[ch[i]].cells[ch[i + 1]].value = ch[i + 2];
    return nextTick();
  },
  clear() {
    rows.value = [];
    return nextTick();
  },
};
</script>

<template>
  <table>
    <tbody>
      <tr v-for="row in rows" :key="row.id">
        <td v-for="(cell, c) in row.cells" :key="c">{{ cell.value }}</td>
      </tr>
    </tbody>
  </table>
</template>
