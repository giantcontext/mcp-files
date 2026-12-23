/** @format */

/**
 * The few Giant Context API calls this server makes, over fetch.
 *
 * It does not use the generated SDK: the SDK takes only an API key, and this
 * server also calls with an OAuth access token. `src/__unit__/api-contract.test.ts`
 * holds every call here against the API's OpenAPI spec, so a route that
 * changes shape fails that test rather than an upload.
 */

import type { CredentialsType } from "./auth/types";

/** A 20 MB file is about 27 MB on the wire, which takes minutes on a home connection. */
const uploadTimeoutMs = 10 * 60 * 1000;
const readTimeoutMs = 30_000;
const pageSize = 100;

export type OrganizationType = { id: string; name: string; slug: string };

export type ProjectType = {
	id: string;
	organizationId: string;
	name: string;
	slug: string;
};

export type MeType = { id: string; email: string; name?: string };

export type SaveFileInputType = {
	base64Content: string;
	filename: string;
	title?: string;
	description?: string;
	isPublic: boolean;
};

export type ReplaceFileInputType = { base64Content: string };

export type SavedFileType = {
	id: string;
	url: string;
	isPublic: boolean;
};

type PageType<T> = {
	data: T[];
	meta: { page: number; pageCount: number };
};

const parseMessage = (body: string): unknown => {
	try {
		return (JSON.parse(body) as { message?: unknown }).message;
	} catch {
		return undefined;
	}
};

const messageOf = (body: string): string => {
	const message = parseMessage(body);
	return typeof message === "string" ? message : body.slice(0, 500);
};

/** A refusal from the API, with its status and the message it sent. */
export class ApiError extends Error {
	readonly status: number;

	constructor(status: number, body: string) {
		super(`Giant Context answered HTTP ${status}: ${messageOf(body)}`);
		this.name = "ApiError";
		this.status = status;
	}
}

export type GiantContextApiOptionsType = {
	apiUrl: string;
	credentials: CredentialsType;
	fetchImpl?: typeof fetch;
};

/** The API client: a bearer token on every call, and a refused token dropped so the next call fetches another. */
export const createGiantContextApi = ({
	apiUrl,
	credentials,
	fetchImpl = fetch,
}: GiantContextApiOptionsType) => {
	const request = async <T>(
		method: "GET" | "POST" | "PUT",
		path: string,
		options: {
			query?: Record<string, string>;
			body?: unknown;
			timeoutMs?: number;
		} = {},
	): Promise<T> => {
		const url = new URL(`${apiUrl}${path}`);
		for (const [key, value] of Object.entries(options.query ?? {})) {
			url.searchParams.set(key, value);
		}
		const token = await credentials.accessToken();
		const response = await fetchImpl(url, {
			method,
			headers: {
				authorization: `Bearer ${token}`,
				...(options.body === undefined
					? {}
					: { "content-type": "application/json" }),
			},
			body:
				options.body === undefined
					? undefined
					: JSON.stringify(options.body),
			signal: AbortSignal.timeout(options.timeoutMs ?? readTimeoutMs),
		});
		if (response.status === 401) credentials.forgetAccessToken();
		if (!response.ok) {
			throw new ApiError(response.status, await response.text());
		}
		return (await response.json()) as T;
	};

	/** Every page of a list route. */
	const listAll = async <T>(path: string): Promise<T[]> => {
		const items: T[] = [];
		for (let page = 1; ; page += 1) {
			const result = await request<PageType<T>>("GET", path, {
				query: { page: String(page), pageSize: String(pageSize) },
			});
			items.push(...result.data);
			if (page >= result.meta.pageCount) return items;
		}
	};

	const segment = encodeURIComponent;

	return {
		getMe: () => request<MeType>("GET", "/me"),
		listOrganizations: () => listAll<OrganizationType>("/me/organizations"),
		listProjects: (organizationId: string) =>
			listAll<ProjectType>(
				`/organizations/${segment(organizationId)}/projects`,
			),
		saveFile: (
			organizationId: string,
			projectId: string,
			data: SaveFileInputType,
		) =>
			request<SavedFileType>(
				"POST",
				`/organizations/${segment(organizationId)}/projects/${segment(projectId)}/files/save`,
				{ body: data, timeoutMs: uploadTimeoutMs },
			),
		replaceFileContent: (
			organizationId: string,
			projectId: string,
			fileId: string,
			data: ReplaceFileInputType,
		) =>
			request<SavedFileType>(
				"PUT",
				`/organizations/${segment(organizationId)}/projects/${segment(projectId)}/files/${segment(fileId)}/content`,
				{ body: data, timeoutMs: uploadTimeoutMs },
			),
	};
};

export type GiantContextApiType = ReturnType<typeof createGiantContextApi>;
