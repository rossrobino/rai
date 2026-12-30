import { App } from "ovr";
import * as routes from "@/server/routes";

const app = new App();

const { errors, notFound, ...pages } = routes;

// The first two run around everything after them.
app.use(errors, notFound, pages);

export default {
	/**
	 * Vercel caches one response per page for a day whatever `Accept` says, so a
	 * request for Markdown must not decide what everyone else gets.
	 */
	async fetch(request: Request, info?: App.Fetch) {
		const headers = new Headers(request.headers);
		headers.delete("Accept");
		const response = await app.fetch(new Request(request, { headers }), info);
		response.headers.delete("Vary");
		return response;
	},
};
