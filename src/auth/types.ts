/** @format */

/** Supplies the bearer token every API call carries, by an API key or an OAuth sign-in. */
export type CredentialsType = {
	kind: "apiKey" | "oauth";
	accessToken: () => Promise<string>;
	forgetAccessToken: () => void;
};

// Thrown when no one is signed in and a browser sign-in has to happen first.
export class SignInRequiredError extends Error {
	constructor() {
		super("Not signed in to Giant Context");
		this.name = "SignInRequiredError";
	}
}
