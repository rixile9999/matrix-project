<script lang="ts">
	import { enhance } from '$app/forms';
	import type { TrackHomeData, TrackNode } from '#lib/types.ts';

	let { data, form }: { data: TrackHomeData; form: { error?: string } | null } = $props();

	const rec = $derived(data.recommended);
	const statusText = (n: TrackNode) =>
		n.status === 'passed' ? '통과' : n.status === 'tried' ? `${n.best}/${n.itemCount}` : n.ready ? `문항 ${n.itemCount}` : '선행 남음';
</script>

<svelte:head><title>{data.track.title} · Matrix</title></svelte:head>

<div class="body tr-page">
	{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}

	<div class="tr-card">
		<div class="tr-kind"><b>개념 지도</b><span>{data.passed}/{data.total} 통과</span><span>문항 {data.itemTotal}개</span></div>
		<h1 class="tr-h1">{data.track.subtitle}</h1>
		<div class="tr-goal">
			<span class="tr-small">{data.track.goal.caption}</span>
			<pre class="tr-formula">{data.track.goal.lines.join('\n')}</pre>
		</div>
		{#if rec}
			<div class="tr-next">
				<div><span class="tr-small">다음 추천 · {rec.layer}층</span><br /><b>{rec.title}</b></div>
				<form method="POST" action="?/start" use:enhance>
					<input type="hidden" name="conceptId" value={rec.id} />
					<button type="submit" class="tr-btn">시작</button>
				</form>
			</div>
		{:else}
			<p class="tr-small">모든 개념을 통과했다.</p>
		{/if}
		<p class="tr-small">순서는 강제하지 않는다. 어느 개념이든 눌러서 바로 풀 수 있고, 선행 개념을 통과하지 않은 곳은 "선행 남음"으로 표시한다.</p>
	</div>

	{#each data.layers as l (l.layer)}
		<section class="tr-floor">
			<div class="tr-floor-head">
				<span class="n">{l.layer}층</span><b>{l.name}</b><span class="c">{l.passed}/{l.nodes.length}</span>
			</div>
			{#each l.nodes as n (n.id)}
				<form method="POST" action="?/start" use:enhance>
					<input type="hidden" name="conceptId" value={n.id} />
					<button
						type="submit"
						class="tr-node"
						class:pass={n.status === 'passed'}
						class:tried={n.status === 'tried'}
						class:rec={rec?.id === n.id}
					>
						<span class="tr-dot"></span>
						<span class="t">{n.title}</span>
						<span class="s">{statusText(n)}</span>
						<span class="f">{n.formula}</span>
					</button>
				</form>
			{/each}
		</section>
	{/each}
</div>
