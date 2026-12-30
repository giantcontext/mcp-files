/** @format */

import { readFileSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readConfig } from "../config";
import { readChosenProject } from "../project";
import { createFilesService } from "../server";
import {
	apiUrl,
	createFakeGiantContext,
	libraryFileId,
	missingFileId,
	organizationId,
	personEmail,
	projectId,
	secondProjectId,
	signInUrl,
	validApiKey,
} from "./fake-giantcontext";

import type { ServerConfigType } from "../config";
import type { FakeGiantContextType } from "./fake-giantcontext";

type ManifestType = {
	version: string;
	tools: { name: string }[];
	server: { mcp_config: { env: Record<string, string> } };
};

const packageRoot = path.join(import.meta.dirname, "../..");
const manifest = JSON.parse(
	readFileSync(path.join(packageRoot, "manifest.json"), "utf8"),
) as ManifestType;
const packageJson = JSON.parse(
	readFileSync(path.join(packageRoot, "package.json"), "utf8"),
) as { version: string };

let root: string;
let config: ServerConfigType;
let fake: FakeGiantContextType;
const openTarget = vi.fn(async (_target: string) => undefined);

const connect = async (
	overrides: Partial<ServerConfigType> = {},
	signInWaitMs = 5000,
): Promise<Client> => {
	const server = createFilesService({
		config: { ...config, ...overrides },
		fetchImpl: fake.fetchImpl,
		openTarget,
		signInWaitMs,
	}).createServer();
	const [clientTransport, serverTransport] =
		InMemoryTransport.createLinkedPair();
	await server.connect(serverTransport);
	const client = new Client({ name: "test", version: "1.0.0" });
	await client.connect(clientTransport);
	return client;
};

const textOf = (result: Awaited<ReturnType<Client["callTool"]>>): string =>
	(result.content as { type: string; text: string }[])[0]?.text ?? "";

const jsonOf = <T>(result: Awaited<ReturnType<Client["callTool"]>>): T =>
	JSON.parse(textOf(result)) as T;

beforeEach(async () => {
	root = await mkdtemp(path.join(tmpdir(), "mcp-files-server-"));
	fake = createFakeGiantContext();
	openTarget.mockClear();
	config = {
		transport: "stdio",
		port: 0,
		apiUrl,
		signInUrl,
		uploadsFolder: path.join(root, "Giant Context Uploads"),
		configDir: path.join(root, "config"),
	};
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

describe("the extension manifest", () => {
	it("lists exactly the tools the server registers", async () => {
		const client = await connect();

		const { tools } = await client.listTools();

		expect(tools.map((tool) => tool.name).sort()).toEqual(
			manifest.tools.map((tool) => tool.name).sort(),
		);
	});

	it("names every tool in camelCase, as the platform's own server does", async () => {
		const client = await connect();

		const { tools } = await client.listTools();

		expect(tools).toHaveLength(8);
		expect(
			tools
				.map((tool) => tool.name)
				.filter((name) => !/^[a-z]+(?:[A-Z][a-z]+)*$/.test(name)),
		).toEqual([]);
	});

	it("carries the package's version", () => {
		expect(manifest.version).toBe(packageJson.version);
	});

	it("sets only environment variables the server reads", () => {
		const settings = Object.fromEntries(
			Object.keys(manifest.server.mcp_config.env).map((name) => [
				name,
				`value of ${name}`,
			]),
		);

		const read = readConfig(settings);

		expect(Object.values(read)).toEqual(
			expect.arrayContaining(Object.values(settings)),
		);
	});

	it("treats a setting left empty in Claude Desktop as unset", () => {
		const read = readConfig({
			GIANTCONTEXT_API_KEY: "${user_config.api_key}",
			GIANTCONTEXT_UPLOADS_FOLDER: "",
		});

		expect(read.apiKey).toBeUndefined();
		expect(read.uploadsFolder).toMatch(/Giant Context Uploads$/);
	});
});

describe("the transport setting", () => {
	it("is stdio on port 8740 unless told otherwise", () => {
		expect(readConfig({})).toMatchObject({ transport: "stdio", port: 8740 });
	});

	it("is read from the environment", () => {
		expect(
			readConfig({
				GIANTCONTEXT_TRANSPORT: "http",
				GIANTCONTEXT_PORT: "9001",
			}),
		).toMatchObject({ transport: "http", port: 9001 });
	});

	it("takes --http and --port over the environment", () => {
		expect(
			readConfig({ GIANTCONTEXT_PORT: "9001" }, [
				"--http",
				"--port",
				"9002",
			]),
		).toMatchObject({ transport: "http", port: 9002 });
	});

	it("refuses a transport or port it cannot serve", () => {
		expect(() => readConfig({ GIANTCONTEXT_TRANSPORT: "sse" })).toThrow(
			'The transport must be stdio or http, not "sse"',
		);
		expect(() => readConfig({}, ["--port", "70000"])).toThrow(
			'The port must be a whole number from 1 to 65535, not "70000"',
		);
	});
});

describe("with an API key", () => {
	it("lists waiting files without reaching the API", async () => {
		const client = await connect({ apiKey: validApiKey });
		await client.callTool({ name: "listUploads", arguments: {} });
		await writeFile(path.join(config.uploadsFolder, "a.png"), "a");

		const listing = jsonOf<{ files: { name: string }[] }>(
			await client.callTool({ name: "listUploads", arguments: {} }),
		);

		expect(listing.files.map((file) => file.name)).toEqual(["a.png"]);
		expect(fake.requests).toHaveLength(0);
	});

	it("uploads named files, moves them to sent/ and answers each on its own", async () => {
		const client = await connect({ apiKey: validApiKey });
		await client.callTool({ name: "listUploads", arguments: {} });
		await writeFile(path.join(config.uploadsFolder, "hero.png"), "hero");
		await writeFile(path.join(config.uploadsFolder, "notes.pdf"), "notes");

		const result = jsonOf<{
			uploaded: number;
			failed: number;
			results: { name: string; ok: boolean; isPublic?: boolean }[];
		}>(
			await client.callTool({
				name: "uploadFiles",
				arguments: {
					projectId,
					files: [
						{
							name: "hero.png",
							description: "The homepage hero",
							visibility: "public",
						},
						{ name: "notes.pdf", visibility: "private" },
						{ name: "missing.png" },
					],
				},
			}),
		);

		expect(result.uploaded).toBe(2);
		expect(result.failed).toBe(1);
		expect(
			result.results.map((entry) => [entry.name, entry.ok, entry.isPublic]),
		).toEqual([
			["hero.png", true, true],
			["notes.pdf", true, false],
			["missing.png", false, undefined],
		]);
		expect(await readdir(config.uploadsFolder)).toEqual(["sent"]);
		const saves = fake.requests
			.filter((request) => request.url.pathname.endsWith("/files/save"))
			.map((request) => JSON.parse(request.body ?? ""));
		expect(saves).toEqual([
			{
				base64Content: Buffer.from("hero").toString("base64"),
				filename: "hero.png",
				description: "The homepage hero",
				isPublic: true,
			},
			{
				base64Content: Buffer.from("notes").toString("base64"),
				filename: "notes.pdf",
				isPublic: false,
			},
		]);
	});

	it("replaces named files in place, keeping each id, and answers each on its own", async () => {
		const client = await connect({ apiKey: validApiKey });
		await client.callTool({ name: "listUploads", arguments: {} });
		await writeFile(path.join(config.uploadsFolder, "sends.png"), "new");
		await writeFile(path.join(config.uploadsFolder, "gone.png"), "lost");

		const result = jsonOf<{
			replaced: number;
			failed: number;
			results: { name: string; ok: boolean; fileId: string }[];
		}>(
			await client.callTool({
				name: "replaceFiles",
				arguments: {
					projectId,
					files: [
						{ name: "sends.png", fileId: libraryFileId },
						{ name: "gone.png", fileId: missingFileId },
					],
				},
			}),
		);

		expect(result.replaced).toBe(1);
		expect(result.failed).toBe(1);
		expect(
			result.results.map((entry) => [entry.name, entry.ok, entry.fileId]),
		).toEqual([
			["sends.png", true, libraryFileId],
			["gone.png", false, missingFileId],
		]);
		expect((await readdir(config.uploadsFolder)).sort()).toEqual([
			"gone.png",
			"sent",
		]);
		const replaces = fake.requests.filter(
			(request) => request.method === "PUT",
		);
		expect(
			replaces.map((request) => [
				request.url.pathname,
				JSON.parse(request.body ?? ""),
			]),
		).toEqual([
			[
				`/organizations/${organizationId}/projects/${projectId}/files/${libraryFileId}/content`,
				{ base64Content: Buffer.from("new").toString("base64") },
			],
			[
				`/organizations/${organizationId}/projects/${projectId}/files/${missingFileId}/content`,
				{ base64Content: Buffer.from("lost").toString("base64") },
			],
		]);
	});

	it("refuses a project this account cannot see", async () => {
		const client = await connect({ apiKey: validApiKey });

		const result = await client.callTool({
			name: "uploadFiles",
			arguments: {
				projectId: "44444444-4444-4444-8444-444444444444",
				files: [{ name: "a.png" }],
			},
		});

		expect(result.isError).toBe(true);
		expect(textOf(result)).toContain("No project 44444444");
	});

	it("uploads into the account's only project when the call names none", async () => {
		const client = await connect({ apiKey: validApiKey });
		await client.callTool({ name: "listUploads", arguments: {} });
		await writeFile(path.join(config.uploadsFolder, "hero.png"), "hero");

		const result = jsonOf<{
			project: { projectId: string };
			uploaded: number;
		}>(
			await client.callTool({
				name: "uploadFiles",
				arguments: { files: [{ name: "hero.png" }] },
			}),
		);

		expect(result.project.projectId).toBe(projectId);
		expect(result.uploaded).toBe(1);
	});

	it("asks for a project when the account sees several and none is chosen", async () => {
		fake.addSecondProject();
		const client = await connect({ apiKey: validApiKey });

		const result = await client.callTool({
			name: "uploadFiles",
			arguments: { files: [{ name: "hero.png" }] },
		});

		expect(result.isError).toBe(true);
		expect(textOf(result)).toContain("No project is chosen");
	});

	it("keeps a chosen project for later uploads and shows it in the listing", async () => {
		fake.addSecondProject();
		const client = await connect({ apiKey: validApiKey });
		await client.callTool({ name: "listUploads", arguments: {} });
		await writeFile(path.join(config.uploadsFolder, "hero.png"), "hero");

		await client.callTool({
			name: "chooseProject",
			arguments: { projectId: secondProjectId },
		});
		const listing = jsonOf<{ chosen: { projectId: string } | null }>(
			await client.callTool({ name: "listProjects", arguments: {} }),
		);
		const later = await connect({ apiKey: validApiKey });
		const result = jsonOf<{ project: { projectName: string } }>(
			await later.callTool({
				name: "uploadFiles",
				arguments: { files: [{ name: "hero.png" }] },
			}),
		);

		expect(listing.chosen?.projectId).toBe(secondProjectId);
		expect(result.project.projectName).toBe("Second Project");
		expect(
			fake.requests.some((request) =>
				request.url.pathname.endsWith(
					`/organizations/${organizationId}/projects/${secondProjectId}/files/save`,
				),
			),
		).toBe(true);
	});

	it("says whose key it uploads with", async () => {
		const client = await connect({ apiKey: validApiKey });

		const result = jsonOf<{ signedInAs: string; with: string }>(
			await client.callTool({ name: "signIn", arguments: {} }),
		);

		expect(result).toEqual({ signedInAs: personEmail, with: "an API key" });
	});
});

describe("signed in through the browser", () => {
	it("opens the sign-in page on the first upload and finishes the upload in the same call", async () => {
		const client = await connect();
		await client.callTool({ name: "listUploads", arguments: {} });
		await writeFile(path.join(config.uploadsFolder, "hero.png"), "hero");
		openTarget.mockImplementationOnce(async (url: string) => {
			setTimeout(() => void fake.approve(url), 10);
		});

		const result = jsonOf<{ uploaded: number }>(
			await client.callTool({
				name: "uploadFiles",
				arguments: { projectId, files: [{ name: "hero.png" }] },
			}),
		);

		expect(openTarget).toHaveBeenCalledWith(
			expect.stringContaining(`${signInUrl}/oauth/authorize`),
		);
		expect(result.uploaded).toBe(1);
	});

	it("hands back the sign-in link when the person has not finished in time", async () => {
		const client = await connect({}, 50);

		const result = await client.callTool({
			name: "listProjects",
			arguments: {},
		});

		expect(result.isError).toBeFalsy();
		expect(textOf(result)).toContain("needs you to sign in first");
		expect(textOf(result)).toContain(`${signInUrl}/oauth/authorize`);
	});

	it("lists projects by organization once signed in, and signing out forgets the chosen project", async () => {
		const client = await connect();
		openTarget.mockImplementationOnce(async (url: string) => {
			setTimeout(() => void fake.approve(url), 10);
		});

		const listing = jsonOf<{
			chosen: null;
			organizations: {
				organizationName: string;
				projects: { id: string }[];
			}[];
		}>(await client.callTool({ name: "listProjects", arguments: {} }));
		await client.callTool({
			name: "chooseProject",
			arguments: { projectId },
		});
		const chosen = readChosenProject(config.configDir);
		const signedOut = await client.callTool({
			name: "signOut",
			arguments: {},
		});

		expect(listing).toEqual({
			chosen: null,
			organizations: [
				expect.objectContaining({
					organizationName: "Example Org",
					projects: [expect.objectContaining({ id: projectId })],
				}),
			],
		});
		expect(chosen?.projectId).toBe(projectId);
		expect(textOf(signedOut)).toBe(
			"Signed out of Giant Context on this computer.",
		);
		expect(readChosenProject(config.configDir)).toBeUndefined();
	});
});
