import { Schema } from "ovr";

export const ProviderSchema = Schema.object({
	id: Schema.literal("polymarket"),
	name: Schema.string().min(1),
	status: Schema.enum(["active", "permission-required"]),
	description: Schema.string().min(1),
	website: Schema.string().url(),
	docs: Schema.string().url(),
	terms: Schema.string().url(),
	notice: Schema.string().min(1),
	methods: Schema.array(Schema.string().min(1)),
});

const result = Schema.array(ProviderSchema).parse([
	{
		id: "polymarket",
		name: "Polymarket",
		status: "active",
		description:
			"Public prediction-market event and quote data used by every method on this site.",
		website: "https://polymarket.com",
		docs: "https://docs.polymarket.com/api-reference/introduction",
		terms: "https://polymarket.com/tos",
		notice:
			"Rai is independent and is not affiliated with or endorsed by Polymarket.",
		methods: [
			"current-valuation-ensemble",
			"prediction-market-ipo",
			"prediction-market-valuation-thresholds",
			"prediction-market-release-dates",
			"prediction-market-gpu-prices",
		],
	},
]);

if (result.issues) {
	throw new Error(`Invalid provider catalog: ${result.issues.join("; ")}`);
}

export const providers = result.data;

export function getMethodProviders(method: string) {
	return providers.filter((provider) => provider.methods.includes(method));
}

export function getProvider(id: string) {
	return providers.find((provider) => provider.id === id);
}
