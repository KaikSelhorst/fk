<script>
  // Idiomatic Svelte 5: in:/out: with svelte/transition's fade.
  import { fade } from "svelte/transition";
  import { DURATION, ids } from "../shared.ts";

  let rows = $state.raw([]);
  window.app = { show: () => (rows = ids), hide: () => (rows = []) };
</script>

<ul>
  {#each rows as i (i)}
    <li class="row" in:fade={{ duration: DURATION }} out:fade={{ duration: DURATION }}>{i}</li>
  {/each}
</ul>
