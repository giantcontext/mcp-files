/** @format */

/**
 * The MCP server: eight tools over a local folder and a Giant Context account.
 *
 * A person drops files into the uploads folder, and Claude lists them and
 * uploads them by name, as new files or in place of files already there. The server reads each file itself, so no file's bytes
 * pass through the chat, and it reads nothing outside that folder.
 *
 * With an API key in its settings the server uploads as the key's owner.
 * Without one it signs in through the browser: the first call that needs an
 * account opens the consent page and waits a short while for it, so a person
 * who allows access straight away gets their upload in the same call.
 *
 * The account lives in a service, and each connection gets its own McpServer
 * built from it. Over stdio there is one connection; over HTTP there is one
 * per request, and they all share one sign-in, so two requests never spend
 * the same rotating refresh token.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import packageJson from "../package.json" with { type: "json" };
import { createGiantContextApi } from "./api";
import { createApiKeyCredentials } from "./auth/api-key";
import { createOAuthCredentials } from "./auth/oauth";
import { SignInRequiredError } from "./auth/types";
import { openOnDesktop } from "./desktop";
import { ensureUploadsFolder, listUploads } from "./folder";
import { createUploader, uploadBatchMax } from "./upload";

import type { ApiKeyCredentialsType } from "./auth/api-key";
import type { OAuthCredentialsType } from "./auth/oauth";
import type { ServerConfigType } from "./config";
import type { OpenTargetType } from "./desktop";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

// Under the 60 seconds an MCP client commonly allows a call.
const defaultSignInWaitMs = 40_000;

const instructions = `Giant Context Files puts files from a folder on this computer into a Giant Context project's file library.

The person drops files into the uploads folder. List what is waiting, then upload files by name; the server reads each file itself, so never put a file's contents in a call. To update a file already in the library, such as a newer screenshot, replace it rather than uploading a copy: it keeps its id, so every page printing it shows the new one. Uploads go into the chosen project unless a call names another. When none is chosen and the account sees several, ask the person which one and choose it, so later uploads go there without asking. Uploads go in as the signed-in person. When no one is signed in, the first call that needs an account opens Giant Context's sign-in page in the browser.`;

// signInWaitMs is how long a call waits for a browser sign-in before answering with the link.
export type FilesServiceOptionsType = {
	config: ServerConfigType;
	fetchImpl?: typeof fetch;
	openTarget?: OpenTargetType;
	signInWaitMs?: number;
};

// createServer makes one McpServer per connection, all over the shared account.
export type FilesServiceType = {
	createServer: () => McpServer;
};

const textResult = (text: string): CallToolResult => ({
	content: [{ type: "text", text }],
});

const jsonResult = (value: unknown): CallToolResult =>
	textResult(JSON.stringify(value, null, 2));

// Whether the promise settled within the wait; a rejection still throws.
const settlesWithin = async (
	promise: Promise<void>,
	waitMs: number,
): Promise<boolean> => {
	let timer: NodeJS.Timeout | undefined;
	const timedOut = new Promise<false>((resolve) => {
		timer = setTimeout(() => resolve(false), waitMs);
	});
	try {
		return await Promise.race([promise.then(() => true), timedOut]);
	} finally {
		clearTimeout(timer);
	}
};

const signInPrompt = (url: string): string =>
	`Giant Context needs you to sign in first. A sign-in page opened in your browser; if it did not, open this link:\n\n${url}\n\nOnce you have allowed access, ask again.`;

const createCredentials = (
	options: FilesServiceOptionsType,
): ApiKeyCredentialsType | OAuthCredentialsType => {
	const { config, fetchImpl } = options;
	if (config.apiKey) {
		return createApiKeyCredentials({
			apiKey: config.apiKey,
			apiUrl: config.apiUrl,
			fetchImpl,
		});
	}
	return createOAuthCredentials({
		signInUrl: config.signInUrl,
		configDir: config.configDir,
		openTarget: options.openTarget ?? openOnDesktop,
		fetchImpl,
	});
};

const visibilityOption = z.enum(["public", "private"]).optional();

// Signs in once and serves any number of connections from that one account.
export const createFilesService = (
	options: FilesServiceOptionsType,
): FilesServiceType => {
	const { config } = options;
	const folder = config.uploadsFolder;
	const openTarget = options.openTarget ?? openOnDesktop;
	const signInWaitMs = options.signInWaitMs ?? defaultSignInWaitMs;
	const credentials = createCredentials(options);
	const api = createGiantContextApi({
		apiUrl: config.apiUrl,
		credentials,
		fetchImpl: options.fetchImpl,
	});
	const uploader = createUploader({
		api,
		folder,
		configDir: config.configDir,
	});

	// Runs a call that needs an account, signing in through the browser first when no one is.
	const withAccount = async (
		run: () => Promise<unknown>,
	): Promise<CallToolResult> => {
		try {
			return jsonResult(await run());
		} catch (error: unknown) {
			if (
				!(error instanceof SignInRequiredError) ||
				credentials.kind !== "oauth"
			) {
				throw error;
			}
			const signIn = await credentials.signIn();
			if (!(await settlesWithin(signIn.completed, signInWaitMs))) {
				return textResult(signInPrompt(signIn.url));
			}
			return jsonResult(await run());
		}
	};

	const createServer = (): McpServer => {
		const server = new McpServer(
			{
				name: "giantcontext-files",
				title: "Giant Context Files",
				version: packageJson.version,
			},
			{ instructions },
		);

		server.registerTool(
			"listUploads",
			{
				title: "List waiting uploads",
				description: `List the files waiting in the uploads folder on this computer (${folder}), oldest first, with each one's size and age. A file that cannot go up says why: a link to another file, over 20 MB, or empty. Files already uploaded sit in the folder's sent folder and are not listed.`,
				annotations: { readOnlyHint: true, openWorldHint: false },
			},
			async () => jsonResult({ folder, files: await listUploads(folder) }),
		);

		server.registerTool(
			"openUploadsFolder",
			{
				title: "Open the uploads folder",
				description: `Open the uploads folder (${folder}) in Finder or File Explorer, so the person can drag files into it. A file has to be in this folder before it can be uploaded.`,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				await ensureUploadsFolder(folder);
				await openTarget(folder);
				return textResult(`Opened ${folder}`);
			},
		);

		server.registerTool(
			"listProjects",
			{
				title: "List Giant Context projects",
				description:
					"List the Giant Context projects this account can upload into, grouped by organization, with each project's id, and the project chosen for uploads from this computer.",
				annotations: { readOnlyHint: true, openWorldHint: true },
			},
			async () => withAccount(() => uploader.listProjects()),
		);

		server.registerTool(
			"chooseProject",
			{
				title: "Choose the project for uploads",
				description:
					"Choose the project uploads go into from this computer. It is kept until another is chosen, so later uploads need not name one. When the account sees several projects, ask the person which one before choosing.",
				inputSchema: {
					projectId: z
						.uuid()
						.describe(
							"The id of the project, as the project listing shows it.",
						),
				},
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: true,
				},
			},
			async ({ projectId }) =>
				withAccount(() => uploader.chooseProject(projectId)),
		);

		server.registerTool(
			"uploadFiles",
			{
				title: "Upload files to Giant Context",
				description: `Upload files from the uploads folder on this computer into a Giant Context project's file library, as the signed-in person. Name each file exactly as the uploads folder listing shows it: the server reads the file itself, so never pass a file's contents. Files go into the chosen project unless the call names another, and go up private unless told otherwise. visibility set on the call applies to every file, and any file can set its own. A public file is a fact: any website can load it, and the project's AI may quote and cite it. A private file is context: only the project's members see it, and the AI uses it to shape what it writes and never quotes it. Each file answers on its own, with its file id and address or the reason it was refused, and a file that went up moves to the folder's sent folder. Up to 20 MB per file and ${uploadBatchMax} files per call.`,
				inputSchema: {
					projectId: z
						.uuid()
						.optional()
						.describe(
							"The id of the project whose library receives the files. The chosen project when omitted, or the account's only project when it has one.",
						),
					visibility: visibilityOption.describe(
						"public: a fact any website can load and the project's AI may quote; a picture a page prints goes up public. private (the default): context only the project's members see, which the AI uses and never quotes.",
					),
					files: z
						.array(
							z.object({
								name: z
									.string()
									.describe("The file's name in the uploads folder."),
								visibility: visibilityOption.describe(
									"This file's visibility, over the call's.",
								),
								title: z.string().max(255).optional(),
								description: z
									.string()
									.optional()
									.describe(
										"What the file shows, which helps search find it. It matters most for screenshots.",
									),
							}),
						)
						.min(1)
						.max(uploadBatchMax),
				},
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: true,
				},
			},
			async (input) => withAccount(() => uploader.uploadFiles(input)),
		);

		server.registerTool(
			"replaceFiles",
			{
				title: "Replace files in Giant Context",
				description: `Replace files already in a Giant Context project's file library with files from the uploads folder on this computer (${folder}). Name each waiting file exactly as the uploads folder listing shows it, with the id of the library file it replaces. The library file keeps its id and every reference, so each page, post and article that prints it is republished with the new file, and its address changes so no browser keeps the old one. The new file must be the same type as the one it replaces, a PNG for a PNG. An image is described again, with new alt text, title and caption, a video or recording transcribed again, and a document's text read again. Files go to the chosen project unless the call names another. Each file answers on its own, and a file that went up moves to the folder's sent folder. Up to 20 MB per file and ${uploadBatchMax} files per call.`,
				inputSchema: {
					projectId: z
						.uuid()
						.optional()
						.describe(
							"The id of the project whose library holds the files. The chosen project when omitted, or the account's only project when it has one.",
						),
					files: z
						.array(
							z.object({
								name: z
									.string()
									.describe(
										"The waiting file's name in the uploads folder.",
									),
								fileId: z
									.uuid()
									.describe("The id of the library file it replaces."),
							}),
						)
						.min(1)
						.max(uploadBatchMax),
				},
				annotations: {
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: false,
					openWorldHint: true,
				},
			},
			async (input) => withAccount(() => uploader.replaceFiles(input)),
		);

		server.registerTool(
			"signIn",
			{
				title: "Sign in to Giant Context",
				description:
					"Say who uploads go in as, or sign in to Giant Context when no one is. Signing in opens Giant Context's consent page in the browser.",
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: true,
				},
			},
			async () =>
				withAccount(async () => {
					const me = await api.getMe();
					return {
						signedInAs: me.email,
						with:
							credentials.kind === "apiKey"
								? "an API key"
								: "the browser",
					};
				}),
		);

		server.registerTool(
			"signOut",
			{
				title: "Sign out of Giant Context",
				description:
					"Sign this computer out of Giant Context, revoke its access and forget the chosen project. The next upload asks to sign in again.",
				annotations: {
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: true,
					openWorldHint: true,
				},
			},
			async () => {
				if (credentials.kind === "apiKey") {
					return textResult(
						"This extension uploads with an API key. To stop, remove the key from the extension's settings, or revoke it on the API Keys tab of your profile in the Giant Context console.",
					);
				}
				await credentials.signOut();
				uploader.forgetProject();
				return textResult("Signed out of Giant Context on this computer.");
			},
		);

		return server;
	};

	return { createServer };
};
