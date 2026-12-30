/** @format */

import {
	mkdtemp,
	readFile,
	rm,
	stat,
	utimes,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApiKeyCredentials } from "../auth/api-key";
import {
	createOAuthCredentials,
	readSession,
	sessionPath,
} from "../auth/oauth";
import { lockStaleMs, sessionLockPath } from "../auth/session-lock";
import { SignInRequiredError } from "../auth/types";
import {
	apiUrl,
	createFakeGiantContext,
	jsonResponse,
	signInUrl,
	validApiKey,
} from "./fake-giantcontext";

import type { FakeGiantContextType } from "./fake-giantcontext";

let fake: FakeGiantContextType;

beforeEach(() => {
	fake = createFakeGiantContext();
});

describe("API key credentials", () => {
	it("exchanges the key once and reuses the token until it nears expiry", async () => {
		const credentials = createApiKeyCredentials({
			apiKey: validApiKey,
			apiUrl,
			fetchImpl: fake.fetchImpl,
		});

		const [first, second] = await Promise.all([
			credentials.accessToken(),
			credentials.accessToken(),
		]);

		expect(first).toBe("key-jwt");
		expect(second).toBe("key-jwt");
		expect(fake.requests).toHaveLength(1);
		expect(JSON.parse(fake.requests[0]?.body ?? "")).toEqual({
			apiKey: validApiKey,
		});
	});

	it("exchanges again once a refused token is forgotten", async () => {
		const credentials = createApiKeyCredentials({
			apiKey: validApiKey,
			apiUrl,
			fetchImpl: fake.fetchImpl,
		});
		await credentials.accessToken();

		credentials.forgetAccessToken();
		await credentials.accessToken();

		expect(fake.requests).toHaveLength(2);
	});

	it("tells a refused key from an API that did not answer", async () => {
		const refused = createApiKeyCredentials({
			apiKey: `gct_${"b".repeat(64)}`,
			apiUrl,
			fetchImpl: fake.fetchImpl,
		});
		await expect(refused.accessToken()).rejects.toThrow(
			"Giant Context refused the API key",
		);

		fake.route("POST", apiUrl, "/auth/token", () =>
			jsonResponse({ message: "down" }, 503),
		);
		const unanswered = createApiKeyCredentials({
			apiKey: validApiKey,
			apiUrl,
			fetchImpl: fake.fetchImpl,
		});
		await expect(unanswered.accessToken()).rejects.toThrow(
			"The key was not refused",
		);
	});
});

describe("OAuth credentials", () => {
	let configDir: string;
	const openTarget = vi.fn(async (_target: string) => undefined);

	const createCredentials = () =>
		createOAuthCredentials({
			signInUrl,
			configDir,
			openTarget,
			fetchImpl: fake.fetchImpl,
		});

	beforeEach(async () => {
		configDir = await mkdtemp(path.join(tmpdir(), "mcp-files-oauth-"));
		openTarget.mockClear();
	});

	afterEach(async () => {
		await rm(configDir, { recursive: true, force: true });
	});

	it("asks for a sign-in when no session is stored", async () => {
		await expect(createCredentials().accessToken()).rejects.toThrow(
			SignInRequiredError,
		);
	});

	it("signs in through the browser with PKCE", async () => {
		const credentials = createCredentials();

		const signIn = await credentials.signIn();
		expect(openTarget).toHaveBeenCalledWith(signIn.url);
		const authorization = new URL(signIn.url);
		expect(`${authorization.origin}${authorization.pathname}`).toBe(
			`${signInUrl}/oauth/authorize`,
		);
		expect(authorization.searchParams.get("code_challenge_method")).toBe(
			"S256",
		);
		expect(authorization.searchParams.get("redirect_uri")).toMatch(
			/^http:\/\/127\.0\.0\.1:\d+\/callback$/,
		);
		expect(authorization.searchParams.get("scope")).toBe("files:upload");

		const page = await fake.approve(signIn.url);
		await signIn.completed;

		expect(page.status).toBe(200);
		expect(await page.text()).toContain("Signed in to Giant Context");
		expect(credentials.isSignedIn()).toBe(true);
		expect(await credentials.accessToken()).toBe("oauth-access-1");
		expect(readSession(configDir)?.refreshToken).toBe("oauth-refresh-1");
	});

	// Mode bits are POSIX; the suite runs on macOS and Linux, and nowhere it runs skips this.
	it("keeps the session in a file only this user can read", async () => {
		const credentials = createCredentials();
		const signIn = await credentials.signIn();
		await fake.approve(signIn.url);
		await signIn.completed;

		expect((await stat(sessionPath(configDir))).mode & 0o777).toBe(0o600);
	});

	it("answers the sign-in already open rather than opening a second", async () => {
		const credentials = createCredentials();

		const [first, second] = await Promise.all([
			credentials.signIn(),
			credentials.signIn(),
		]);

		expect(second.url).toBe(first.url);
		expect(openTarget).toHaveBeenCalledTimes(1);
		await fake.approve(first.url);
		await first.completed;
	});

	it("ignores a redirect whose state does not match and keeps waiting", async () => {
		const credentials = createCredentials();
		const signIn = await credentials.signIn();
		const redirect = new URL(
			new URL(signIn.url).searchParams.get("redirect_uri") ?? "",
		);
		redirect.searchParams.set("code", "forged");
		redirect.searchParams.set("state", "wrong");

		const forged = await fetch(redirect);
		expect(forged.status).toBe(400);

		await fake.approve(signIn.url);
		await signIn.completed;
		expect(credentials.isSignedIn()).toBe(true);
	});

	it("fails the sign-in when the person refuses on the consent page", async () => {
		const credentials = createCredentials();
		const signIn = await credentials.signIn();

		await fake.deny(signIn.url);

		await expect(signIn.completed).rejects.toThrow(
			"Sign-in was not completed: access_denied",
		);
		expect(credentials.isSignedIn()).toBe(false);
	});

	it("refreshes an expired access token and saves the rotated refresh token", async () => {
		const credentials = createCredentials();
		const signIn = await credentials.signIn();
		await fake.approve(signIn.url);
		await signIn.completed;

		credentials.forgetAccessToken();
		const [first, second] = await Promise.all([
			credentials.accessToken(),
			credentials.accessToken(),
		]);

		expect(first).toBe("oauth-access-2");
		expect(second).toBe("oauth-access-2");
		expect(readSession(configDir)?.refreshToken).toBe("oauth-refresh-2");
		expect(fake.hasRefreshToken("oauth-refresh-1")).toBe(false);
	});

	// The server ends the whole grant when a spent refresh token comes back, so two copies must not both spend it.
	it("spends a refresh token once when two copies of the tool share one session file", async () => {
		const first = createCredentials();
		const signIn = await first.signIn();
		await fake.approve(signIn.url);
		await signIn.completed;
		const second = createCredentials();
		first.forgetAccessToken();

		const tokens = await Promise.all([
			first.accessToken(),
			second.accessToken(),
		]);

		expect(tokens).toEqual(["oauth-access-2", "oauth-access-2"]);
		expect(readSession(configDir)?.refreshToken).toBe("oauth-refresh-2");
		expect(fake.hasRefreshToken("oauth-refresh-2")).toBe(true);
	});

	it("takes back a lock left by a copy that died holding it", async () => {
		const credentials = createCredentials();
		const signIn = await credentials.signIn();
		await fake.approve(signIn.url);
		await signIn.completed;
		const lock = sessionLockPath(configDir);
		await writeFile(lock, "");
		const longAgo = new Date(Date.now() - lockStaleMs * 2);
		await utimes(lock, longAgo, longAgo);
		credentials.forgetAccessToken();

		expect(await credentials.accessToken()).toBe("oauth-access-2");
		await expect(stat(lock)).rejects.toThrow("ENOENT");
	});

	it("signs out by revoking the refresh token and deleting the session", async () => {
		const credentials = createCredentials();
		const signIn = await credentials.signIn();
		await fake.approve(signIn.url);
		await signIn.completed;

		await credentials.signOut();

		expect(credentials.isSignedIn()).toBe(false);
		expect(readSession(configDir)).toBeUndefined();
		expect(fake.hasRefreshToken("oauth-refresh-1")).toBe(false);
		await expect(credentials.accessToken()).rejects.toThrow(
			SignInRequiredError,
		);
	});

	it("drops the tokens but keeps the client when a refresh is refused", async () => {
		const credentials = createCredentials();
		const signIn = await credentials.signIn();
		await fake.approve(signIn.url);
		await signIn.completed;
		fake.route("POST", signInUrl, "/oauth/token", () =>
			jsonResponse({ error: "invalid_grant" }, 400),
		);

		credentials.forgetAccessToken();

		await expect(credentials.accessToken()).rejects.toThrow(
			SignInRequiredError,
		);
		expect(readSession(configDir)).toEqual({
			clientId: expect.any(String),
			redirectUri: expect.stringMatching(
				/^http:\/\/127\.0\.0\.1:\d+\/callback$/,
			),
			scope: "files:upload",
		});
	});

	it("counts a session granted another scope as signed out, and revokes it at the next sign-in", async () => {
		const first = createCredentials();
		const signIn = await first.signIn();
		await fake.approve(signIn.url);
		await signIn.completed;
		const kept = JSON.parse(
			await readFile(sessionPath(configDir), "utf8"),
		) as Record<string, unknown>;
		await writeFile(
			sessionPath(configDir),
			JSON.stringify({ ...kept, scope: "mcp:tools" }),
		);
		const credentials = createCredentials();

		expect(credentials.isSignedIn()).toBe(false);
		await expect(credentials.accessToken()).rejects.toThrow(
			SignInRequiredError,
		);
		const again = await credentials.signIn();
		await fake.approve(again.url);
		await again.completed;

		expect(fake.hasRefreshToken("oauth-refresh-1")).toBe(false);
		expect(credentials.isSignedIn()).toBe(true);
		expect(
			fake.requests.filter(
				(request) => request.url.pathname === "/oauth/register",
			),
		).toHaveLength(2);
	});
});
