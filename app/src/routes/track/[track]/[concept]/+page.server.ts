import { error, fail, redirect } from '@sveltejs/kit';
import * as t from '#lib/server/track.ts';
import type { TrackSessionData } from '#lib/types.ts';

export const load = async ({ params }): Promise<TrackSessionData> => {
	if (!t.findConcept(params.track, params.concept)) error(404, 'Concept not found');
	const view = t.sessionView(params.track, params.concept);
	if (!view) redirect(303, `/track/${params.track}`);
	return view;
};

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Wraps a session change: {} on success, fail(400, { error }) otherwise. */
const act =
	(run: (track: string, concept: string, form: FormData) => void) =>
	async ({ params, request }: { params: { track: string; concept: string }; request: Request }) => {
		try {
			run(params.track, params.concept, await request.formData());
		} catch (e) {
			return fail(400, { error: msg(e) });
		}
		return {};
	};

export const actions = {
	begin: act((tr, c) => t.begin(tr, c)),
	answer: act((tr, c, f) => t.answer(tr, c, f.get('answer'))),
	hint: act((tr, c) => t.useHint(tr, c)),
	reveal: act((tr, c) => t.reveal(tr, c)),
	next: act((tr, c) => t.next(tr, c)),
	restart: act((tr, c) => t.startSession(tr, c))
};
