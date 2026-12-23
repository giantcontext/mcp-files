/** @format */

/**
 * A stand-in for Giant Context's API and authorization server, as a fetch
 * implementation. It records every request and answers the routes this
 * package calls, checking bearer tokens, PKCE and refresh-token rotation the
 * way the real servers do. `approve` plays the person in the browser: it
 * issues a code for an authorization URL and delivers it to the loopback
 * redirect with the real fetch.
 */

import { createHash } from "node:crypto";

export const apiUrl = "https://api.example.test";
export const signInUrl = "https://sign-in.example.test";
export const organizationId = "11111111-1111-4111-8111-111111111111";
export const projectId = "22222222-2222-4222-8222-222222222222";
export const secondProjectId = "33333333-3333-4333-8333-333333333333";
export const validApiKey = `gct_${"a".repeat(64)}`;
export const personEmail = "person@example.test";
export const libraryFileId = "44444444-4444-4444-8444-444444444444";
export const missingFileId = "66666666-6666-4666-8666-666666666666";

export type RecordedRequestType = {
	method: string;
	url: URL;
	headers: Record<string, string>;
	body?: string;
};

type HandlerType = (
	request: RecordedRequestType,
	params: string[],
) => Response | Promise<Response>;

type RouteType = { method: string; pattern: RegExp; handler: HandlerType };

export const jsonResponse = (body: unknown, status = 200): Response =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});

const escapeRegExp = (text: string): string =>
	text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

const routePattern = (origin: string, path: string): RegExp =>
	new RegExp(
		`^${escapeRegExp(origin)}${path
			.split(":param")
			.map(escapeRegExp)
			.join("([^/]+)")}$`,
	);

const listPage = <T>(data: T[]) => ({
	data,
	meta: { total: data.length, page: 1, pageSize: 100, pageCount: 1 },
});

export const createFakeGiantContext = () => {
	const requests: RecordedRequestType[] = [];
	const routes: RouteType[] = [];
	const accessTokens = new Set<string>();
	const refreshTokens = new Set<string>();
	const codes = new Map<string, { challenge: string; clientId: string }>();
	let issued = 0;
	const projects = [
		{
			id: projectId,
			organizationId,
			name: "Example Project",
			slug: "example-project",
		},
	];

	const route = (
		method: string,
		origin: string,
		path: string,
		handler: HandlerType,
	): void => {
		routes.unshift({ method, pattern: routePattern(origin, path), handler });
	};

	const issueTokens = () => {
		issued += 1;
		const access = `oauth-access-${issued}`;
		const refresh = `oauth-refresh-${issued}`;
		accessTokens.add(access);
		refreshTokens.add(refresh);
		return { access_token: access, refresh_token: refresh, expires_in: 3600 };
	};

	const authorized = (request: RecordedRequestType): boolean =>
		accessTokens.has(
			(request.headers.authorization ?? "").replace(/^Bearer /, ""),
		);

	const api = (path: string, method: string, handler: HandlerType): void =>
		route(method, apiUrl, path, (request, params) =>
			authorized(request)
				? handler(request, params)
				: jsonResponse({ message: "Unauthorized" }, 401),
		);

	route("POST", apiUrl, "/auth/token", (request) => {
		const { apiKey } = JSON.parse(request.body ?? "{}") as {
			apiKey?: string;
		};
		if (apiKey !== validApiKey) {
			return jsonResponse({ message: "Invalid API key" }, 401);
		}
		accessTokens.add("key-jwt");
		return jsonResponse({
			token: "key-jwt",
			expiresIn: 3600,
			expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
		});
	});
	api("/me", "GET", () =>
		jsonResponse({ id: "user-1", email: personEmail, name: "A Person" }),
	);
	api("/me/organizations", "GET", () =>
		jsonResponse(
			listPage([
				{ id: organizationId, name: "Example Org", slug: "example" },
			]),
		),
	);
	api("/organizations/:param/projects", "GET", (_request, [organization]) =>
		jsonResponse(
			listPage(
				projects.filter(
					(project) => project.organizationId === organization,
				),
			),
		),
	);
	api(
		"/organizations/:param/projects/:param/files/save",
		"POST",
		(request) => {
			const body = JSON.parse(request.body ?? "{}") as { isPublic: boolean };
			issued += 1;
			const id = `33333333-3333-4333-8333-${String(issued).padStart(12, "0")}`;
			return jsonResponse({
				id,
				url: `https://files.example.test/f/${id}`,
				isPublic: body.isPublic,
			});
		},
	);

	api(
		"/organizations/:param/projects/:param/files/:param/content",
		"PUT",
		(_request, params) =>
			params[2] === missingFileId
				? jsonResponse({ message: "File not found" }, 404)
				: jsonResponse({
						id: params[2],
						url: `https://files.example.test/f/${params[2]}`,
						isPublic: true,
					}),
	);
	route("POST", signInUrl, "/oauth/register", () =>
		jsonResponse({ client_id: `client-${issued + 1}` }, 201),
	);
	route("POST", signInUrl, "/oauth/token", (request) => {
		const form = new URLSearchParams(request.body ?? "");
		if (form.get("grant_type") === "authorization_code") {
			const code = codes.get(form.get("code") ?? "");
			const verifier = form.get("code_verifier") ?? "";
			const challenge = createHash("sha256")
				.update(verifier)
				.digest("base64url");
			if (!code || code.challenge !== challenge) {
				return jsonResponse({ error: "invalid_grant" }, 400);
			}
			codes.delete(form.get("code") ?? "");
			return jsonResponse(issueTokens());
		}
		const refresh = form.get("refresh_token") ?? "";
		if (!refreshTokens.delete(refresh)) {
			return jsonResponse({ error: "invalid_grant" }, 400);
		}
		return jsonResponse(issueTokens());
	});
	route("POST", signInUrl, "/oauth/revoke", (request) => {
		refreshTokens.delete(
			new URLSearchParams(request.body ?? "").get("token") ?? "",
		);
		return new Response(null, { status: 200 });
	});

	const fetchImpl: typeof fetch = async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		const method = (init?.method ?? "GET").toUpperCase();
		const request: RecordedRequestType = {
			method,
			url,
			headers: Object.fromEntries(new Headers(init?.headers).entries()),
			body: typeof init?.body === "string" ? init.body : undefined,
		};
		requests.push(request);
		const address = `${url.origin}${url.pathname}`;
		for (const candidate of routes) {
			const match = candidate.pattern.exec(address);
			if (match && candidate.method === method) {
				return candidate.handler(request, match.slice(1));
			}
		}
		return jsonResponse({ message: `No route ${method} ${address}` }, 404);
	};

	/** Plays the person allowing access: issues a code and follows the redirect to the loopback server. */
	const approve = async (authorizationUrl: string): Promise<Response> => {
		const params = new URL(authorizationUrl).searchParams;
		const code = `code-${codes.size + 1}`;
		codes.set(code, {
			challenge: params.get("code_challenge") ?? "",
			clientId: params.get("client_id") ?? "",
		});
		const redirect = new URL(params.get("redirect_uri") ?? "");
		redirect.searchParams.set("code", code);
		redirect.searchParams.set("state", params.get("state") ?? "");
		return fetch(redirect);
	};

	/** Plays the person refusing access on the consent page. */
	const deny = async (authorizationUrl: string): Promise<Response> => {
		const params = new URL(authorizationUrl).searchParams;
		const redirect = new URL(params.get("redirect_uri") ?? "");
		redirect.searchParams.set("error", "access_denied");
		redirect.searchParams.set("state", params.get("state") ?? "");
		return fetch(redirect);
	};

	return {
		fetchImpl,
		requests,
		route,
		approve,
		deny,
		revokeAccessTokens: () => accessTokens.clear(),
		addSecondProject: () =>
			projects.push({
				id: secondProjectId,
				organizationId,
				name: "Second Project",
				slug: "second-project",
			}),
		hasRefreshToken: (token: string) => refreshTokens.has(token),
	};
};

export type FakeGiantContextType = ReturnType<typeof createFakeGiantContext>;
