import { App } from "ovr";
import { cache } from "@/server/cache";
import * as routes from "@/server/routes";
import { probe } from "@/server/probe";

const app = new App();
const { errors, notFound, ...pages } = routes;

// The first three run around everything after them.
app.use(cache, errors, notFound, pages, probe);

export default {
	fetch: (req, server) =>
		app.fetch(req, { ip: server.requestIP(req)?.address }),
} satisfies Bun.Serve.Options<undefined>;
