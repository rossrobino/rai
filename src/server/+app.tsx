import { App } from "ovr";
import * as routes from "@/server/routes";

const app = new App();

app.use(routes);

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
