/** @format */

/**
 * Signs a person in to Giant Context through the browser with OAuth 2.1, on
 * the same consent page the hosted connector uses.
 *
 * The server registers itself as a public client, opens the authorization
 * page, and catches the redirect on a loopback port of this computer. The code
 * is exchanged with a PKCE verifier, so there is no client secret to keep.
 *
 * It asks for files:upload, which the api serves only on the routes an upload
 * calls, so the session it keeps cannot read or change anything else in the
 * account. A session kept from before, granted another scope, counts as signed
 * out and is revoked at the next sign-in.
 *
 * The session (client id, refresh token and the current access token) lives in
 * a file only this user can read. The authorization server rotates a refresh
 * token every time it is used and ends the grant when a spent one comes back,
 * so one refresh runs at a time, across every copy of this tool on the
 * computer (`session-lock.ts`), and the new token is saved before anything
 * else reads the session.
 */

import { createHash, randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

import { listenOnLoopback, loopbackHost } from "../loopback";
import { describeError, log } from "../log";
import { readPrivateJson, writePrivateJson } from "../private-file";
import { withSessionLock } from "./session-lock";
import { SignInRequiredError } from "./types";

import type { OpenTargetType } from "../desktop";
import type { CredentialsType } from "./types";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

const clientName = "Giant Context Files";
const scope = "files:upload";
const refreshMarginSeconds = 60;
const signInTimeoutMs = 10 * 60 * 1000;

// expiresAt is in seconds since the epoch.
export type OAuthSessionType = {
	clientId: string;
	redirectUri: string;
	scope?: string;
	refreshToken?: string;
	accessToken?: string;
	expiresAt?: number;
};

// `completed` settles once the browser's code is exchanged, or the sign-in fails or times out.
export type SignInType = {
	url: string;
	completed: Promise<void>;
};

// signIn opens the sign-in page in the browser, or answers the one already open.
export type OAuthCredentialsType = CredentialsType & {
	kind: "oauth";
	signIn: () => Promise<SignInType>;
	signOut: () => Promise<void>;
	isSignedIn: () => boolean;
};

export type OAuthCredentialsOptionsType = {
	signInUrl: string;
	configDir: string;
	openTarget: OpenTargetType;
	fetchImpl?: typeof fetch;
};

type TokenBodyType = {
	access_token?: string;
	expires_in?: number;
	refresh_token?: string;
	error?: string;
	error_description?: string;
};

export const sessionPath = (configDir: string): string =>
	path.join(configDir, "oauth-session.json");

const storedSession = (configDir: string): OAuthSessionType | undefined =>
	readPrivateJson<OAuthSessionType>(sessionPath(configDir));

// The stored session; an unreadable file, or one granted another scope, counts as signed out.
export const readSession = (
	configDir: string,
): OAuthSessionType | undefined => {
	const session = storedSession(configDir);
	return session?.scope === scope ? session : undefined;
};

const saveSession = (configDir: string, session: OAuthSessionType): void =>
	writePrivateJson(sessionPath(configDir), session);

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const randomToken = (bytes: number): string =>
	randomBytes(bytes).toString("base64url");

const escapeHtml = (text: string): string =>
	text.replaceAll(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const resultPage = (title: string, message: string): string =>
	`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem}</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></body></html>`;

const reply = (
	response: ServerResponse,
	status: number,
	title: string,
	message: string,
): void => {
	response.writeHead(status, { "content-type": "text/html; charset=utf-8" });
	response.end(resultPage(title, message));
};

// The stored access token while it has more than the margin left.
const currentAccessToken = (
	session: OAuthSessionType | undefined,
): string | undefined =>
	session?.accessToken &&
	session.expiresAt &&
	nowSeconds() < session.expiresAt - refreshMarginSeconds
		? session.accessToken
		: undefined;

// The token fields of a session, keeping the old refresh token when none came back.
const tokenFields = (
	body: TokenBodyType,
	previousRefreshToken?: string,
): Pick<OAuthSessionType, "accessToken" | "refreshToken" | "expiresAt"> => ({
	accessToken: body.access_token,
	refreshToken: body.refresh_token ?? previousRefreshToken,
	expiresAt: nowSeconds() + (body.expires_in ?? 3600),
});

// Credentials from a browser sign-in, refreshed from the stored session as needed.
export const createOAuthCredentials = ({
	signInUrl,
	configDir,
	openTarget,
	fetchImpl = fetch,
}: OAuthCredentialsOptionsType): OAuthCredentialsType => {
	let pending: Promise<SignInType> | undefined;
	let refreshing: Promise<string> | undefined;

	const postForm = async (
		endpoint: string,
		fields: Record<string, string>,
	): Promise<{ status: number; body: TokenBodyType }> => {
		const response = await fetchImpl(`${signInUrl}${endpoint}`, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams(fields).toString(),
			signal: AbortSignal.timeout(15_000),
		});
		const body = (await response.json().catch(() => ({}))) as TokenBodyType;
		return { status: response.status, body };
	};

	const registerClient = async (redirectUri: string): Promise<string> => {
		const response = await fetchImpl(`${signInUrl}/oauth/register`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				client_name: clientName,
				redirect_uris: [redirectUri],
				grant_types: ["authorization_code", "refresh_token"],
				response_types: ["code"],
				token_endpoint_auth_method: "none",
				scope,
			}),
			signal: AbortSignal.timeout(15_000),
		});
		if (!response.ok) {
			throw new Error(
				`Giant Context did not open a sign-in for this computer (HTTP ${response.status}). Try again shortly.`,
			);
		}
		return ((await response.json()) as { client_id: string }).client_id;
	};

	const exchangeCode = async (
		session: Pick<OAuthSessionType, "clientId" | "redirectUri">,
		code: string,
		verifier: string,
	): Promise<void> => {
		const { status, body } = await postForm("/oauth/token", {
			grant_type: "authorization_code",
			code,
			code_verifier: verifier,
			client_id: session.clientId,
			redirect_uri: session.redirectUri,
		});
		if (!body.access_token) {
			throw new Error(
				`Giant Context did not accept the sign-in: ${body.error_description ?? body.error ?? `HTTP ${status}`}`,
			);
		}
		saveSession(configDir, { ...session, scope, ...tokenFields(body) });
	};

	const refresh = async (
		session: OAuthSessionType & { refreshToken: string },
	): Promise<string> => {
		const { status, body } = await postForm("/oauth/token", {
			grant_type: "refresh_token",
			refresh_token: session.refreshToken,
			client_id: session.clientId,
		});
		if (body.access_token) {
			saveSession(configDir, {
				...session,
				...tokenFields(body, session.refreshToken),
			});
			return body.access_token;
		}
		if (status === 400 || status === 401) {
			saveSession(configDir, {
				clientId: session.clientId,
				redirectUri: session.redirectUri,
				scope,
			});
			throw new SignInRequiredError();
		}
		throw new Error(
			`Giant Context could not renew the sign-in just now (HTTP ${status}). Try again shortly.`,
		);
	};

	// Waits for the browser's redirect, which carries the code or the reason there is none.
	const awaitCallback = (
		server: Server,
		session: Pick<OAuthSessionType, "clientId" | "redirectUri">,
		state: string,
		verifier: string,
	): Promise<void> =>
		new Promise((resolve, reject) => {
			const finish = (error?: Error): void => {
				clearTimeout(timer);
				server.close();
				pending = undefined;
				if (error) reject(error);
				else resolve();
			};
			const timer = setTimeout(
				() =>
					finish(
						new Error(
							"The sign-in page was not completed within 10 minutes. Ask again to open a new one.",
						),
					),
				signInTimeoutMs,
			);
			server.on("request", (request: IncomingMessage, response) => {
				const callback = new URL(request.url ?? "/", session.redirectUri);
				if (callback.pathname !== "/callback") {
					response.writeHead(404).end();
					return;
				}
				if (callback.searchParams.get("state") !== state) {
					reply(
						response,
						400,
						"This sign-in link has expired",
						"Go back to Claude and ask it to sign in to Giant Context again.",
					);
					return;
				}
				const denied = callback.searchParams.get("error");
				if (denied) {
					reply(
						response,
						200,
						"Sign-in cancelled",
						"Giant Context was not connected. You can close this tab.",
					);
					finish(
						new Error(
							`Sign-in was not completed: ${callback.searchParams.get("error_description") ?? denied}`,
						),
					);
					return;
				}
				const code = callback.searchParams.get("code");
				if (!code) {
					reply(
						response,
						400,
						"Sign-in failed",
						"The sign-in page sent no code back.",
					);
					return;
				}
				exchangeCode(session, code, verifier)
					.then(() => {
						reply(
							response,
							200,
							"Signed in to Giant Context",
							"You can close this tab and go back to Claude.",
						);
						finish();
					})
					.catch((error: unknown) => {
						reply(response, 502, "Sign-in failed", describeError(error));
						finish(
							error instanceof Error ? error : new Error(String(error)),
						);
					});
			});
		});

	const revoke = async (session: OAuthSessionType): Promise<void> => {
		if (!session.refreshToken) return;
		await postForm("/oauth/revoke", {
			token: session.refreshToken,
			client_id: session.clientId,
		}).catch((error: unknown) => {
			log("warn", "Could not revoke the refresh token", {
				error: describeError(error),
			});
		});
	};

	const startSignIn = async (): Promise<SignInType> => {
		const outgrown = storedSession(configDir);
		if (outgrown && outgrown.scope !== scope) {
			await revoke(outgrown);
			rmSync(sessionPath(configDir), { force: true });
		}
		const stored = readSession(configDir);
		const server = createServer();
		const storedPort = stored ? Number(new URL(stored.redirectUri).port) : 0;
		const port = await listenOnLoopback(server, storedPort).catch(() =>
			listenOnLoopback(server, 0),
		);
		const redirectUri = `http://${loopbackHost}:${port}/callback`;
		try {
			const clientId =
				stored?.redirectUri === redirectUri
					? stored.clientId
					: await registerClient(redirectUri);
			const verifier = randomToken(32);
			const state = randomToken(16);
			const url = new URL(`${signInUrl}/oauth/authorize`);
			url.search = new URLSearchParams({
				response_type: "code",
				client_id: clientId,
				redirect_uri: redirectUri,
				code_challenge: createHash("sha256")
					.update(verifier)
					.digest("base64url"),
				code_challenge_method: "S256",
				state,
				scope,
			}).toString();
			const completed = awaitCallback(
				server,
				{ clientId, redirectUri },
				state,
				verifier,
			);
			completed.catch(() => undefined);
			return { url: url.toString(), completed };
		} catch (error: unknown) {
			server.close();
			throw error;
		}
	};

	// Read again inside the lock: another copy may have spent the token and saved its successor.
	const renew = (): Promise<string> =>
		withSessionLock(configDir, async () => {
			const session = readSession(configDir);
			const fresh = currentAccessToken(session);
			if (fresh) return fresh;
			const refreshToken = session?.refreshToken;
			if (!session || !refreshToken) throw new SignInRequiredError();
			return refresh({ ...session, refreshToken });
		});

	return {
		kind: "oauth",
		accessToken: async () => {
			const fresh = currentAccessToken(readSession(configDir));
			if (fresh) return fresh;
			if (!readSession(configDir)?.refreshToken)
				throw new SignInRequiredError();
			refreshing ??= renew().finally(() => {
				refreshing = undefined;
			});
			return refreshing;
		},
		forgetAccessToken: () => {
			const session = readSession(configDir);
			if (!session?.accessToken) return;
			saveSession(configDir, {
				...session,
				accessToken: undefined,
				expiresAt: undefined,
			});
		},
		signIn: () => {
			pending ??= startSignIn().then(
				async (signIn) => {
					await openTarget(signIn.url).catch((error: unknown) => {
						log("warn", "Could not open the browser for sign-in", {
							error: describeError(error),
						});
					});
					return signIn;
				},
				(error: unknown) => {
					pending = undefined;
					throw error;
				},
			);
			return pending;
		},
		signOut: async () => {
			const session = storedSession(configDir);
			if (session) await revoke(session);
			rmSync(sessionPath(configDir), { force: true });
		},
		isSignedIn: () => Boolean(readSession(configDir)?.refreshToken),
	};
};
