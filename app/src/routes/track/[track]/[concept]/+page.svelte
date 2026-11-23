<script lang="ts">
	import { tick as flush } from 'svelte';
	import { enhance } from '$app/forms';
	import { renderInline } from '#lib/inline.ts';
	import { mmss } from '#lib/rank.ts';
	import { KIND_LABEL, READ_SEC } from '#lib/core/track.ts';
	import type { TrackSessionData } from '#lib/types.ts';

	let { data, form }: { data: TrackSessionData; form: { error?: string } | null } = $props();

	const item = $derived(data.item);
	const summary = $derived(data.summary);
	const done = $derived(item?.done ?? null);

	// Clock: server time = local time + offset, recomputed whenever load re-runs.
	const offset = $derived(data.now - Date.now() / 1000);
	let tick = $state(Date.now());
	let mounted = $state(false);
	$effect(() => {
		mounted = true;
		const id = setInterval(() => (tick = Date.now()), 250);
		return () => clearInterval(id);
	});
	const serverNow = $derived(tick / 1000 + offset);

	const clock = $derived.by(() => {
		if (data.step === 'concept') return { used: serverNow - data.startedAt, limit: READ_SEC, tag: '개념' };
		if (data.step === 'item' && item) {
			const used = item.done ? item.done.elapsedSec : serverNow - item.startedAt;
			return { used, limit: item.limitSec, tag: `${item.idx + 1}/${data.concept.itemCount}` };
		}
		return null;
	});
	const left = $derived(clock ? clock.limit - clock.used : 0);
	const over = $derived(left < 0);
	const clockText = $derived(over ? '+' + mmss(Math.floor(-left)) : mmss(Math.ceil(left)));

	const stepClass = (s: 'todo' | 'now' | 'ok' | 'bad') => (s === 'todo' ? '' : s);

	// A new step or item starts at the top of the page.
	$effect(() => {
		void data.step;
		void item?.idx;
		window.scrollTo(0, 0);
	});

	/** Focuses the node when it mounts. A form action's update can move focus afterwards, so it is re-asserted on the next frames. */
	function autofocus(node: HTMLElement, enabled: boolean = true) {
		if (!enabled) return;
		const focus = () => {
			if (node.isConnected) node.focus();
		};
		focus();
		requestAnimationFrame(focus);
		setTimeout(focus, 50);
	}

	const LETTERS = 'ABCDEFGH';
	let answerInput = $state<HTMLInputElement>();
	const typed = $derived(item !== null && (item.t === 'num' || item.t === 'shape' || item.t === 'expr'));
	const placeholder = $derived(item?.t === 'expr' ? '식을 쓴다. 예: A @ B.T' : item?.t === 'shape' ? '예: 3 5' : '숫자');

	const answerEnhance = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
		await update({ reset: false });
		await flush();
		if (doneNow) focusNext();
		else answerInput?.focus();
	};
	let nextBtn = $state<HTMLButtonElement>();
	const doneNow = $derived(!!item?.done);
	function focusNext() {
		nextBtn?.focus();
		// enhance's own focus reset can land after this; re-assert on the next frames.
		requestAnimationFrame(() => nextBtn?.focus());
		setTimeout(() => nextBtn?.focus(), 50);
	}
	// Whenever the item becomes done (typed, choice, line, reveal), the next button takes focus.
	$effect(() => {
		if (!doneNow) return;
		void flush().then(focusNext);
	});

	const rowLabel = (r: { status: string; tries: number }) =>
		r.status === 'ok' ? ['tr-s-ok', '첫 시도 통과'] : r.status === 'retry' ? ['tr-s-mid', `${r.tries}번째에 통과`] : ['tr-s-bad', '틀림'];
	const hintTotal = $derived(summary ? summary.rows.reduce((s, r) => s + r.hints, 0) : 0);
</script>

<svelte:head><title>{data.concept.title} · Matrix</title></svelte:head>

<div class="body tr-page">
	<div class="tr-head">
		<span class="tr-layer">{data.concept.layer}층 · {data.concept.layerName}</span>
		<a class="tr-back" href="/track/{data.track.id}">지도</a>
		<span class="tr-clock" class:over aria-live="off">
			{#if mounted && clock}{clockText}<small>{clock.tag}</small>{/if}
		</span>
	</div>
	<div class="tr-steps" aria-hidden="true">
		<i class={data.step === 'concept' ? 'now' : 'done'}></i>
		{#each data.steps as s, k (k)}<i class={stepClass(s)}></i>{/each}
	</div>

	{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}

	{#if data.step === 'concept'}
		<div class="tr-card">
			<div class="tr-kind"><b>개념</b><span>{data.concept.layer}층</span><span>읽기 {mmss(READ_SEC)}</span></div>
			<h1 class="tr-h1">{data.concept.title}</h1>
			<pre class="tr-formula">{data.concept.formula}</pre>
			<ul class="tr-say">
				{#each data.concept.say as s}<li>{@html renderInline(s)}</li>{/each}
			</ul>
			<div class="tr-fb why">
				<span class="tr-tag">위층에서 쓰이는 곳</span>
				<div>{@html renderInline(data.concept.why)}</div>
			</div>
			{#if data.concept.need.length}
				<div class="tr-chips">
					<span class="tr-muted">선행</span>
					{#each data.concept.need as n (n.id)}
						<form method="POST" action="/track/{data.track.id}?/start" use:enhance>
							<input type="hidden" name="conceptId" value={n.id} />
							<button type="submit" class="tr-chip" class:ok={n.passed}>{n.title}{n.passed ? ' ✓' : ''}</button>
						</form>
					{/each}
				</div>
			{/if}
			<div class="tr-row">
				<form method="POST" action="?/begin" use:enhance>
					<button type="submit" class="tr-btn" use:autofocus>문제 풀기 ({data.concept.itemCount}문항)</button>
				</form>
				<a class="tr-btn ghost" href="/track/{data.track.id}">지도로</a>
			</div>
		</div>
	{:else if data.step === 'item' && item}
		{#key item.idx}
			<div class="tr-card">
				<div class="tr-kind">
					<b>{KIND_LABEL[item.t]}</b><span>{data.concept.title}</span><span>제한 {Math.floor(item.limitSec / 60)}:{String(item.limitSec % 60).padStart(2, '0')}</span>
				</div>
				<p class="tr-p">{@html renderInline(item.q)}</p>

				{#if typed}
					<form id="tr-answer" method="POST" action="?/answer" use:enhance={answerEnhance}>
						<input
							class="tr-input"
							type="text"
							name="answer"
							aria-label="답"
							{placeholder}
							autocomplete="off"
							spellcheck="false"
							disabled={!!done}
							bind:this={answerInput}
							use:autofocus={!done}
						/>
					</form>
					<div class="tr-row">
						<button type="submit" form="tr-answer" class="tr-btn" disabled={!!done}>제출</button>
						{#if item.hasHint}
							<form method="POST" action="?/hint" use:enhance={answerEnhance}>
								<button type="submit" class="tr-btn ghost" disabled={!!done || !!item.hint}>힌트</button>
							</form>
						{/if}
						<form method="POST" action="?/reveal" use:enhance>
							<button type="submit" class="tr-btn ghost" disabled={!!done}>답 보기</button>
						</form>
					</div>
				{:else if item.t === 'choice'}
					<div class="tr-opts">
						{#each item.options as o, i (i)}
							<form method="POST" action="?/answer" use:enhance>
								<button
									type="submit"
									name="answer"
									value={i}
									class="tr-opt"
									class:right={done !== null && done.correct === i}
									class:wrong={done !== null && done.picked === i && done.correct !== i}
									disabled={!!done}
								>
									<span class="k">{LETTERS[i]}</span><span>{@html renderInline(o)}</span>
								</button>
							</form>
						{/each}
					</div>
					{#if item.hasHint}
						<div class="tr-row">
							<form method="POST" action="?/hint" use:enhance>
								<button type="submit" class="tr-btn ghost" disabled={!!done || !!item.hint}>힌트</button>
							</form>
						</div>
					{/if}
				{:else}
					<div class="tr-lines">
						{#each item.options as o, i (i)}
							<form method="POST" action="?/answer" use:enhance>
								<button
									type="submit"
									name="answer"
									value={i}
									class="tr-line"
									class:right={done !== null && done.correct === i}
									class:wrong={done !== null && done.picked === i && done.correct !== i}
									disabled={!!done}>{o}</button
								>
							</form>
						{/each}
					</div>
					{#if item.hasHint}
						<div class="tr-row">
							<form method="POST" action="?/hint" use:enhance>
								<button type="submit" class="tr-btn ghost" disabled={!!done || !!item.hint}>힌트</button>
							</form>
						</div>
					{/if}
				{/if}

				{#if item.hint}
					<div class="tr-fb hint"><span class="tr-tag">힌트</span><div>{@html renderInline(item.hint)}</div></div>
				{/if}

				{#if !done && item.lastMsg}
					<div class="tr-fb bad" role="status"><span class="tr-tag">불일치</span><div>{@html renderInline(item.lastMsg)}</div></div>
				{/if}

				{#if done}
					<div class="tr-stack">
						{#if done.status !== 'bad'}
							<div class="tr-fb ok">
								<span class="tr-tag">{typed ? '통과' : '정답'}{done.status === 'retry' ? ` · ${item.tries}번째 시도` : ''}</span>
								<div>{item.t === 'expr' ? '무작위 값을 넣어 계산한 결과가 일치한다.' : '맞다.'}</div>
								{#if item.t === 'line' && done.fixed}<pre class="tr-pre">수정: {done.fixed}</pre>{/if}
							</div>
						{:else}
							<div class="tr-fb bad">
								<span class="tr-tag">{done.picked !== null ? '오답' : '답 공개'}</span>
								{#if done.picked === null || typed}
									<div><code>{done.answer}</code></div>
								{:else if item.t === 'line' && done.correct !== null}
									<div>버그는 {done.correct + 1}번째 줄이다.</div>
								{:else if done.correct !== null}
									<div>정답은 {LETTERS[done.correct]}다.</div>
								{/if}
								{#if item.t === 'line' && done.fixed}<pre class="tr-pre">수정: {done.fixed}</pre>{/if}
							</div>
						{/if}
						{#if done.run}
							<h2 class="tr-h2">실행 결과</h2>
							<pre class="tr-pre">{done.run}</pre>
						{/if}
						<div class="tr-fb why"><span class="tr-tag">노트</span><div>{@html renderInline(done.note)}</div></div>
						<div class="tr-row">
							<form method="POST" action="?/next" use:enhance>
								<button type="submit" class="tr-btn" bind:this={nextBtn}>{item.idx === data.concept.itemCount - 1 ? '기록 보기' : '다음'}</button>
							</form>
						</div>
					</div>
				{/if}
			</div>
		{/key}
	{:else if data.step === 'summary' && summary}
		{@const primaryNext = summary.passed && summary.next}
		<div class="tr-card">
			<div class="tr-kind"><b>기록</b><span>{data.concept.layer}층</span></div>
			<h1 class="tr-h1">{data.concept.title} · {summary.passed ? '통과' : '다시 풀 문항이 남았다'}</h1>
			<div class="tr-sum">
				<div><b>{summary.firstTry}/{summary.rows.length}</b><span>첫 시도 통과</span></div>
				<div><b class="mono">{mmss(summary.elapsedSec)}</b><span>소요 (배정 {mmss(summary.allottedSec)})</span></div>
				<div><b>{summary.rows.filter((r) => r.over).length}</b><span>시간 초과</span></div>
				<div><b>{hintTotal}</b><span>힌트</span></div>
			</div>
			<div class="tr-tbl">
				<table>
					<thead><tr><th>문항</th><th>유형</th><th>결과</th><th>시간 / 제한</th><th>힌트</th></tr></thead>
					<tbody>
						{#each summary.rows as r (r.idx)}
							{@const [cls, text] = rowLabel(r)}
							<tr>
								<td>{r.idx + 1}</td>
								<td class="tr-muted">{KIND_LABEL[r.t]}</td>
								<td><span class={cls}>{text}</span></td>
								<td class="t" class:tr-s-bad={r.over}>{mmss(r.elapsedSec)} / {mmss(r.limitSec)}</td>
								<td class="t">{r.hints || '–'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<h2 class="tr-h2">복습 큐에 들어갈 카드 {summary.cards.length}장</h2>
			{#if summary.cards.length}
				<ul class="tr-cards">
					{#each summary.cards as c}<li>{@html renderInline(c)}</li>{/each}
				</ul>
			{:else}
				<p class="tr-small">틀리거나 힌트를 쓰거나 시간을 넘긴 문항이 없어 새 카드가 없다.</p>
			{/if}
			<div class="tr-row">
				{#if summary.passed && summary.next}
					<form method="POST" action="/track/{data.track.id}?/start" use:enhance>
						<input type="hidden" name="conceptId" value={summary.next.id} />
						<button type="submit" class="tr-btn" use:autofocus>다음: {summary.next.title}</button>
					</form>
				{/if}
				<form method="POST" action="?/restart" use:enhance>
					<button type="submit" class="tr-btn" class:ghost={summary.passed} use:autofocus={!primaryNext}>다시 풀기</button>
				</form>
				<a class="tr-btn ghost" href="/track/{data.track.id}">지도로</a>
			</div>
		</div>
	{/if}
</div>
