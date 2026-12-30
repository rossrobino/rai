import { Route, type Context } from "ovr";
import { skipCache } from "@/server/cache";
async function Late(props: { wait: number; fail: boolean }, c: Context) {
	await Bun.sleep(props.wait);
	if (props.fail) skipCache(c);
	return <p>late {crypto.randomUUID()}</p>;
}
export const probe = Route.get("/probe/:kind/:wait/:id").use((c) => (
	<html lang="en">
		<body>
			<main>
				<p>start {crypto.randomUUID()}</p>
				<Late wait={Number(c.params.wait)} fail={c.params.kind === "fail"} />
				<p>end bun {Bun.version} purge {typeof (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.()?.purge} wait {typeof (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.()?.waitUntil}</p>
			</main>
		</body>
	</html>
));
