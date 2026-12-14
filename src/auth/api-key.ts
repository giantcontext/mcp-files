/** @format */

/**
 * Signs in with a Giant Context API key (`gct_` and 64 hex characters).
 *
 * The API takes the key at `POST /auth/token` and answers with a JWT that
 * lasts an hour. The JWT goes on every call as a bearer token, and a fresh
 * one is fetched five minutes before the old one expires. The key acts as the
 * person who created it, so an upload is theirs in the library, as a console
 * upload would be.
 */

import type { CredentialsType } from "./types";

const refreshMarginMs = 5 * 60 * 1000;

export type ApiKeyCredentialsType = CredentialsType & { kind: "apiKey" };

export type ApiKeyCredentialsOptionsType = {
	apiKey: string;
	apiUrl: string;
	fetchImpl?: typeof fetch;
};

type ExchangedTokenType = { token: string; expiresAt: string };

/** Credentials from an API key: one exchange at a time, repeated five minutes before the JWT expires. */
export const createApiKeyCredentials = ({
	apiKey,
	apiUrl,
	fetchImpl = fetch,
}: ApiKeyCredentialsOptionsType): ApiKeyCredentialsType => {
	let cached: { token: string; expiresAtMs: number } | undefined;
	let exchanging: Promise<string> | undefined;

	const exchange = async (): Promise<string> => {
		const response = await fetchImpl(`${apiUrl}/auth/token`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ apiKey }),
			signal: AbortSignal.timeout(15_000),
		});
		if ([400, 401, 403].includes(response.status)) {
			throw new Error(
				"Giant Context refused the API key. Create a new one on the API Keys tab of your profile in the Giant Context console, then paste it into this extension's settings.",
			);
		}
		if (!response.ok) {
			throw new Error(
				`Giant Context could not check the API key just now (HTTP ${response.status}). The key was not refused; try again shortly.`,
			);
		}
		const exchanged = (await response.json()) as ExchangedTokenType;
		cached = {
			token: exchanged.token,
			expiresAtMs: Date.parse(exchanged.expiresAt),
		};
		return exchanged.token;
	};

	return {
		kind: "apiKey",
		accessToken: async () => {
			if (cached && Date.now() < cached.expiresAtMs - refreshMarginMs) {
				return cached.token;
			}
			exchanging ??= exchange().finally(() => {
				exchanging = undefined;
			});
			return exchanging;
		},
		forgetAccessToken: () => {
			cached = undefined;
		},
	};
};
