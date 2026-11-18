<script lang="ts">
  // the same page with no server function: what it costs is the difference
  let n = $state(0);
</script>

<h1>Like</h1>
<button id="b" onclick={async () => (n = (await Promise.resolve({ likes: n + 1 })).likes)}>Like</button>
<p id="n">{n}</p>
