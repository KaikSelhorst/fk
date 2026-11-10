<script lang="ts">
  let { data } = $props();
</script>

<svelte:head><title>blog</title></svelte:head>
<h1>Posts</h1>
<ul class="posts">
  {#each data.posts as p (p.slug)}
    <li><a href="/posts/{p.slug}">{p.title}</a><p>{p.summary}</p></li>
  {/each}
</ul>
