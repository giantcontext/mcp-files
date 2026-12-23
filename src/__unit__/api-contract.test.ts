/** @format */

/**
 * Holds every API call the server makes against the contract that
 * scripts/generate-contract.ts writes from the OpenAPI spec.
 *
 * The calls run for real, against a fetch that answers each route with only
 * the fields the contract says it always returns. So this fails when the
 * server calls a path or method that is gone, sends a body or query field the
 * route does not take, leaves out one it requires, or depends on a response
 * field the route may not send.
 */

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createGiantContextApi } from "../api";
import { createApiKeyCredentials } from "../auth/api-key";
import { ensureUploadsFolder } from "../folder";
import { createUploader } from "../upload";
import { apiContract } from "./api-contract.generated";
import { apiUrl, jsonResponse, validApiKey } from "./fake-giantcontext";

import type { CredentialsType } from "../auth/types";

type OperationIdType = keyof typeof apiContract;

type FieldType = {
	readonly type: string;
	readonly format?: string;
	readonly fields?: Readonly<Record<string, FieldType>>;
	readonly items?: Readonly<Record<string, FieldType>>;
};

type OperationContractType = {
	readonly method: string;
	readonly path: string;
	readonly queryParams: readonly string[];
	readonly bodyFields: readonly string[];
	readonly requiredBodyFields: readonly string[];
	readonly response: Readonly<Record<string, FieldType>>;
};

type CallType = { operationId: OperationIdType; url: URL; body?: string };

const sampleId = "55555555-5555-4555-8555-555555555555";

const sampleOf = (name: string, field: FieldType): unknown => {
	if (field.type === "string") {
		if (field.format === "date-time") return "2999-01-01T00:00:00.000Z";
		if (field.format === "uuid") return sampleId;
		return `${name}-value`;
	}
	if (field.type === "number" || field.type === "integer") return 1;
	if (field.type === "boolean") return true;
	if (field.type === "array")
		return field.items ? [sampleObject(field.items)] : [];
	if (field.type === "object")
		return field.fields ? sampleObject(field.fields) : {};
	return null;
};

const sampleObject = (
	fields: Readonly<Record<string, FieldType>>,
): Record<string, unknown> =>
	Object.fromEntries(
		Object.entries(fields).map(([name, field]) => [
			name,
			sampleOf(name, field),
		]),
	);

const pathPattern = (template: string): RegExp =>
	new RegExp(`^${template.replaceAll(/\{[^}]+\}/g, "[^/]+")}$`);

const operations = Object.entries(apiContract) as [
	OperationIdType,
	OperationContractType,
][];

/** The paths of every value left undefined, which is a field the contract does not promise. */
const undefinedPaths = (value: unknown, at = "result"): string[] => {
	if (value === undefined) return [at];
	if (Array.isArray(value)) {
		return value.flatMap((item, index) =>
			undefinedPaths(item, `${at}[${index}]`),
		);
	}
	if (value && typeof value === "object") {
		return Object.entries(value).flatMap(([key, item]) =>
			undefinedPaths(item, `${at}.${key}`),
		);
	}
	return [];
};

const calls: CallType[] = [];

const contractFetch: typeof fetch = async (input, init) => {
	const url = new URL(String(input));
	const method = (init?.method ?? "GET").toUpperCase();
	const pathname = url.pathname;
	const match = operations.find(
		([, contract]) =>
			contract.method === method &&
			pathPattern(contract.path).test(pathname),
	);
	if (!match) {
		return jsonResponse({ message: `No route ${method} ${pathname}` }, 404);
	}
	const [operationId, contract] = match;
	calls.push({
		operationId,
		url,
		body: typeof init?.body === "string" ? init.body : undefined,
	});
	return jsonResponse(sampleObject(contract.response));
};

const credentials: CredentialsType = {
	kind: "apiKey",
	accessToken: async () => "token",
	forgetAccessToken: () => undefined,
};

const api = createGiantContextApi({
	apiUrl,
	credentials,
	fetchImpl: contractFetch,
});

let root: string;
let folder: string;
let configDir: string;

beforeAll(async () => {
	root = await mkdtemp(path.join(tmpdir(), "mcp-files-contract-"));
	folder = path.join(root, "uploads");
	configDir = path.join(root, "config");
	await ensureUploadsFolder(folder);
	await writeFile(path.join(folder, "hero.png"), "hero");
});

afterAll(async () => {
	await rm(root, { recursive: true, force: true });
});

describe("the API contract", () => {
	it("holds an API key exchange", async () => {
		const token = await createApiKeyCredentials({
			apiKey: validApiKey,
			apiUrl,
			fetchImpl: contractFetch,
		}).accessToken();

		expect(token).toBe("token-value");
	});

	it("holds reading who is signed in", async () => {
		const me = await api.getMe();

		expect(undefinedPaths({ email: me.email })).toEqual([]);
	});

	it("holds listing projects by organization", async () => {
		const listing = await createUploader({
			api,
			folder,
			configDir,
		}).listProjects();

		expect(listing.organizations.length).toBeGreaterThan(0);
		expect(undefinedPaths(listing.organizations)).toEqual([]);
	});

	it("holds an upload", async () => {
		const uploader = createUploader({ api, folder, configDir });

		const result = await uploader.uploadFiles({
			projectId: sampleId,
			files: [{ name: "hero.png", title: "Hero", description: "The hero" }],
		});

		expect(result.results[0]).toMatchObject({ ok: true });
		expect(undefinedPaths(result.results[0])).toEqual([]);
	});

	it("holds a replace", async () => {
		await writeFile(path.join(folder, "sends.png"), "sends");
		const uploader = createUploader({ api, folder, configDir });

		const result = await uploader.replaceFiles({
			projectId: sampleId,
			files: [{ name: "sends.png", fileId: sampleId }],
		});

		expect(result.results[0]).toMatchObject({ ok: true });
		expect(undefinedPaths(result.results[0])).toEqual([]);
	});

	it("is exercised in full, and every request is one the route accepts", () => {
		expect(new Set(calls.map((call) => call.operationId))).toEqual(
			new Set(Object.keys(apiContract)),
		);
		for (const call of calls) {
			const contract = apiContract[
				call.operationId
			] as OperationContractType;
			for (const key of call.url.searchParams.keys()) {
				expect(contract.queryParams, `${call.operationId} query`).toContain(
					key,
				);
			}
			const body = Object.keys(
				JSON.parse(call.body ?? "{}") as Record<string, unknown>,
			);
			for (const key of body) {
				expect(contract.bodyFields, `${call.operationId} body`).toContain(
					key,
				);
			}
			for (const key of contract.requiredBodyFields) {
				expect(body, `${call.operationId} required body`).toContain(key);
			}
		}
	});
});
