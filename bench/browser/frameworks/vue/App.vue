<script setup>
// Idiomatic Vue 3 with shallowRef (like the official js-framework-benchmark implementation).
import { shallowRef, triggerRef } from "vue";
import { buildLabels } from "../../shared/data.ts";

const rows = shallowRef([]);
const selected = shallowRef(-1);

const run = () => { rows.value = buildLabels(1000); selected.value = -1; };
const runLots = () => { rows.value = buildLabels(10000); selected.value = -1; };
const add = () => { rows.value = rows.value.concat(buildLabels(1000)); };
const update = () => {
  const d = rows.value;
  for (let i = 0; i < d.length; i += 10) d[i].label += " !!!";
  triggerRef(rows);
};
const clear = () => { rows.value = []; selected.value = -1; };
const swapRows = () => {
  const d = rows.value;
  if (d.length > 998) {
    const t = d[1]; d[1] = d[998]; d[998] = t;
    triggerRef(rows);
  }
};
const remove = (id) => { rows.value = rows.value.filter((r) => r.id !== id); };
</script>

<template>
  <div class="container">
    <div class="jumbotron">
      <h1>vue</h1>
      <button id="run" @click="run">Create 1,000 rows</button>
      <button id="runlots" @click="runLots">Create 10,000 rows</button>
      <button id="add" @click="add">Append 1,000 rows</button>
      <button id="update" @click="update">Update every 10th row</button>
      <button id="clear" @click="clear">Clear</button>
      <button id="swaprows" @click="swapRows">Swap Rows</button>
    </div>
    <table class="table">
      <tbody>
        <tr v-for="{ id, label } of rows" :key="id" :class="{ danger: id === selected }" :data-label="label" v-memo="[label, id === selected]">
          <td class="col-md-1">{{ id }}</td>
          <td class="col-md-4"><a @click="selected = id">{{ label }}</a></td>
          <td class="col-md-1"><a @click="remove(id)"><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td>
          <td class="col-md-6"></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
