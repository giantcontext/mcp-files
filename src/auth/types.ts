/** @format */

/** Supplies the bearer token every API call carries, by an API key or an OAuth sign-in. */
export type CredentialsType = {
	kind: "apiKey" | "oauth";
	/** A current access token, exchanged or refreshed as needed. */
	accessToken: () => Promise<string>;
	/** Drop a token the API has just refused, so the next call fetches a fresh one. */
	forgetAccessToken: () => void;
};

/** Thrown when no one is signed in and a browser sign-in has to happen first. */
export class SignInRequiredError extends Error {
	constructor() {
		super("Not signed in to Giant Context");
		this.name = "SignInRequiredError";
	}
}
