<script lang="ts">
  import { like } from "../../lib/likes.remote";
  let n = $state(0);
</script>

<h1>Like</h1>
<button id="b" onclick={async () => (n = (await like("signals")).likes)}>Like</button>
<p id="n">{n}</p>
