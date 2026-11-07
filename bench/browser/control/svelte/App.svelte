<script>
  // Idiomatic Svelte 5: a component held in state is dynamic, {#if} chains
  // for switches. Svelte has no portal and no lazy component.
  import A from "./A.svelte";
  import B from "./B.svelte";
  import { ids, respond } from "../shared.ts";

  let mode = $state("");
  let View = $state.raw(A);
  let which = $state(0);
  window.respond = respond;
  window.app = {
    dynamicMount: () => {
      View = A;
      mode = "dynamic";
    },
    dynamicSwitch: () => (View = B),
    dynamicUnmount: () => (mode = ""),
    switchMount: () => {
      which = 0;
      mode = "switch";
    },
    switchChange: () => (which = 1),
    switchUnmount: () => (mode = ""),
  };
</script>

{#if mode === "dynamic"}
  {#each ids as i (i)}
    <View {i} />
  {/each}
{/if}

{#if mode === "switch"}
  {#each ids as i (i)}
    {#if which === 0}
      <span class="sa">{i}</span>
    {:else if which === 1}
      <b class="sb">{i}</b>
    {:else}
      <i class="sc">{i}</i>
    {/if}
  {/each}
{/if}
