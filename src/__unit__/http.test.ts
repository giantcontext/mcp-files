/** @format */

import { request as httpRequest } from "node:http";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clientConfigOf, portTokenOf, portTokenPath, serveHttp } from "../http";
import { createFilesService } from "../server";
import {
	apiUrl,
	createFakeGiantContext,
	signInUrl,
	validApiKey,
} from "./fake-giantcontext";

import type { HttpServerHandleType } from "../http";
import type { FakeGiantContextType } from "./fake-giantcontext";

let root: string;
let uploadsFolder: string;
let fake: FakeGiantContextType;
let handle: HttpServerHandleType;

const portToken = "a-port-token-of-forty-three-characters-or-more";
const bearer = { authorization: `Bearer ${portToken}` };

const connectClient = async (
	headers: Record<string, string> = bearer,
): Promise<Client> => {
	const client = new Client({ name: "test", version: "1.0.0" });
	await client.connect(
		new StreamableHTTPClientTransport(new URL(handle.url), {
			requestInit: { headers },
		}),
	);
	return client;
};

// A raw request, for headers fetch will not let a caller set.
const rawRequest = (
	method: string,
	pathname: string,
	headers: Record<string, string> = {},
): Promise<number> =>
	new Promise((resolve, reject) => {
		const { port } = new URL(handle.url);
		const outgoing = httpRequest(
			{ host: "127.0.0.1", port, method, path: pathname, headers },
			(response) => {
				response.resume();
				resolve(response.statusCode ?? 0);
			},
		);
		outgoing.on("error", reject);
		outgoing.end(
			method === "POST"
				? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
				: undefined,
		);
	});

const contentHeaders = {
	"content-type": "application/json",
	accept: "application/json, text/event-stream",
};

const jsonHeaders = { ...contentHeaders, ...bearer };

beforeEach(async () => {
	root = await mkdtemp(path.join(tmpdir(), "mcp-files-http-"));
	uploadsFolder = path.join(root, "Giant Context Uploads");
	fake = createFakeGiantContext();
	const service = createFilesService({
		config: {
			transport: "http",
			port: 0,
			apiUrl,
			signInUrl,
			apiKey: validApiKey,
			uploadsFolder,
			configDir: path.join(root, "config"),
		},
		fetchImpl: fake.fetchImpl,
		openTarget: async () => undefined,
	});
	handle = await serveHttp({ service, port: 0, portToken });
});

afterEach(async () => {
	await handle.close();
	await rm(root, { recursive: true, force: true });
});

describe("the HTTP transport", () => {
	it("serves the tools at /mcp on 127.0.0.1", async () => {
		const client = await connectClient();
		await client.callTool({ name: "openUploadsFolder", arguments: {} });
		await writeFile(path.join(uploadsFolder, "a.png"), "a");

		const { tools } = await client.listTools();
		const listing = await client.callTool({
			name: "listUploads",
			arguments: {},
		});

		expect(handle.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
		expect(tools).toHaveLength(8);
		expect(JSON.stringify(listing.content)).toContain("a.png");
	});

	it("shares one sign-in across every connection", async () => {
		const first = await connectClient();
		const second = await connectClient();

		await first.callTool({ name: "listProjects", arguments: {} });
		await second.callTool({ name: "listProjects", arguments: {} });

		const exchanges = fake.requests.filter(
			(request) => request.url.pathname === "/auth/token",
		);
		expect(exchanges).toHaveLength(1);
	});

	it("refuses a request addressed to another host", async () => {
		const { port } = new URL(handle.url);

		expect(
			await rawRequest("POST", "/mcp", {
				...jsonHeaders,
				host: `attacker.example:${port}`,
			}),
		).toBe(403);
	});

	it("refuses a request from a web page", async () => {
		expect(
			await rawRequest("POST", "/mcp", {
				...jsonHeaders,
				origin: "https://attacker.example",
			}),
		).toBe(403);
	});

	it("refuses a caller without the port token", async () => {
		expect(await rawRequest("POST", "/mcp", contentHeaders)).toBe(401);
		expect(
			await rawRequest("POST", "/mcp", {
				...jsonHeaders,
				authorization: "Bearer another-token",
			}),
		).toBe(401);
		await expect(
			connectClient({ authorization: "Bearer another-token" }),
		).rejects.toThrow(/Error POSTing to endpoint/);
	});

	it("answers only POST, and only at /mcp", async () => {
		expect(await rawRequest("GET", "/mcp", bearer)).toBe(405);
		expect(await rawRequest("POST", "/other", jsonHeaders)).toBe(404);
	});

	it("says when its port is taken", async () => {
		const { port } = new URL(handle.url);

		await expect(
			serveHttp({
				service: { createServer: () => ({}) as never },
				port: Number(port),
				portToken,
			}),
		).rejects.toThrow(`Port ${port} is in use`);
	});
});

describe("the port token", () => {
	it("is made once, kept for this person alone, and reused", async () => {
		const configDir = path.join(root, "token-config");

		const first = portTokenOf(configDir);
		const second = portTokenOf(configDir);
		const mode = (await stat(portTokenPath(configDir))).mode & 0o777;

		expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(second).toBe(first);
		expect(mode).toBe(0o600);
		expect(await readFile(portTokenPath(configDir), "utf8")).toContain(first);
	});

	it("is what the printed client config sends", () => {
		const config = JSON.parse(
			clientConfigOf("http://127.0.0.1:8740/mcp", portToken),
		) as {
			mcpServers: Record<string, unknown>;
		};

		expect(config.mcpServers["giantcontext-files"]).toEqual({
			type: "http",
			url: "http://127.0.0.1:8740/mcp",
			headers: { Authorization: `Bearer ${portToken}` },
		});
	});
});
