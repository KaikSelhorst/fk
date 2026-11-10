<script lang="ts">
  let { data } = $props();
</script>

{#await data.post}
  <p>Loading the post…</p>
{:then p}
  {#if p}
    <article><h1>{p.title}</h1><p>{p.body}</p></article>
  {:else}
    <h1>Not found</h1>
  {/if}
{/await}
