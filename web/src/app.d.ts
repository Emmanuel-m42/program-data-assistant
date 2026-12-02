declare global {
	/** API base URL baked in at build time, or "demo" for the recorded runs. */
	const __API_URL__: string;
	/** The hosting site's address for the header's link home, or "" for no link. */
	const __HOME_URL__: string;
	namespace App {}
}

export {};
