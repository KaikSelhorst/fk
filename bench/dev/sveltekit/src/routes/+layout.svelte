<script lang="ts">
  let { children } = $props();
</script>

<div class="page">
  <header><a href="/">blog</a></header>
  <main>{@render children()}</main>
</div>
