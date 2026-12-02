import { error, fail, redirect } from '@sveltejs/kit';
import * as t from '#lib/server/track.ts';
import type { TrackHomeData } from '#lib/types.ts';

export const load = async ({ params }): Promise<TrackHomeData> => {
	const view = t.homeView(params.track);
	if (!view) error(404, 'Track not found');
	return view;
};

export const actions = {
	start: async ({ params, request }) => {
		const f = await request.formData();
		const id = String(f.get('conceptId') ?? '');
		try {
			t.startSession(params.track, id);
		} catch (e) {
			return fail(400, { error: e instanceof Error ? e.message : String(e) });
		}
		redirect(303, `/track/${params.track}/${id}`);
	}
};
