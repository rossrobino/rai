import { App } from "ovr";
import * as routes from "@/server/routes";

const app = new App();
const { errors, notFound, ...pages } = routes;

// The first two run around everything after them.
app.use(errors, notFound, pages);

export default app;
