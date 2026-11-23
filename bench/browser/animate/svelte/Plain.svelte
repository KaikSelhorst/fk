<script>
  import { ids } from "../shared.ts";

  let rows = $state.raw([]);
  window.app = { show: () => (rows = ids), hide: () => (rows = []) };
</script>

<ul>
  {#each rows as i (i)}
    <li class="row">{i}</li>
  {/each}
</ul>
