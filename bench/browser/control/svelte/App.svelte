<script>
  // Idiomatic Svelte 5: a component held in state is dynamic. Svelte has no
  // portal and no lazy component, so only the dynamic part is measured.
  import A from "./A.svelte";
  import B from "./B.svelte";
  import { ids, respond } from "../shared.ts";

  let mode = $state("");
  let View = $state.raw(A);
  window.respond = respond;
  window.app = {
    dynamicMount: () => {
      View = A;
      mode = "dynamic";
    },
    dynamicSwitch: () => (View = B),
    dynamicUnmount: () => (mode = ""),
  };
</script>

{#if mode === "dynamic"}
  {#each ids as i (i)}
    <View {i} />
  {/each}
{/if}
