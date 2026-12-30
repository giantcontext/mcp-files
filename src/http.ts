/** @format */

/**
 * The Streamable HTTP transport, for an MCP client that connects to a server
 * by address instead of starting it.
 *
 * It listens on 127.0.0.1 only, because the server reads files on this
 * computer and acts as the signed-in person. Each request gets its own
 * McpServer and transport (the SDK's stateless mode) over the one shared
 * account, so there are no sessions to keep or expire. A web page cannot use
 * it: a request whose Host is not this address, or that carries a browser's
 * Origin header, is refused before it reaches a tool. Nor can another program
 * that reaches the port and not this person's files: every request carries the
 * port token, kept 0600 in the config directory, as its bearer.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { listenOnLoopback, loopbackHost } from "./loopback";
import { describeError, log } from "./log";
import { readPrivateJson, writePrivateJson } from "./private-file";

import type { FilesServiceType } from "./server";
import type { IncomingMessage, ServerResponse } from "node:http";

// The one path the HTTP transport answers on.
export const mcpPath = "/mcp";

export type HttpServerHandleType = {
	url: string;
	close: () => Promise<void>;
};

export const portTokenPath = (configDir: string): string =>
	path.join(configDir, "http-token");

// The token a client sends as its bearer, made on the first --http start and kept after.
export const portTokenOf = (configDir: string): string => {
	const file = portTokenPath(configDir);
	const stored = readPrivateJson<{ token?: unknown }>(file)?.token;
	if (typeof stored === "string" && stored.length >= 43) return stored;
	const token = randomBytes(32).toString("base64url");
	writePrivateJson(file, { token });
	return token;
};

// What a client pastes into its config to reach the server, token included.
export const clientConfigOf = (url: string, portToken: string): string =>
	JSON.stringify(
		{
			mcpServers: {
				"giantcontext-files": {
					type: "http",
					url,
					headers: { Authorization: `Bearer ${portToken}` },
				},
			},
		},
		null,
		"\t",
	);

const digest = (text: string): Buffer =>
	createHash("sha256").update(text).digest();

const holdsPortToken = (
	authorization: string | undefined,
	portToken: string,
): boolean =>
	timingSafeEqual(digest(authorization ?? ""), digest(`Bearer ${portToken}`));

const sendJsonRpcError = (
	response: ServerResponse,
	status: number,
	message: string,
	headers: Record<string, string> = {},
): void => {
	response.writeHead(status, {
		"content-type": "application/json",
		...headers,
	});
	response.end(
		JSON.stringify({
			jsonrpc: "2.0",
			error: { code: -32_000, message },
			id: null,
		}),
	);
};

// Why a request is refused before any tool sees it, or undefined to serve it.
export const refusalOf = (
	request: IncomingMessage,
	port: number,
	portToken: string,
): { status: number; message: string } | undefined => {
	const url = new URL(request.url ?? "/", `http://${loopbackHost}`);
	if (url.pathname !== mcpPath) {
		return {
			status: 404,
			message: `Not found. The server answers at ${mcpPath}`,
		};
	}
	const hosts = [`${loopbackHost}:${port}`, `localhost:${port}`];
	if (!hosts.includes(request.headers.host ?? "")) {
		return {
			status: 403,
			message: "This server only answers on this computer",
		};
	}
	if (request.headers.origin !== undefined) {
		return { status: 403, message: "This server does not answer web pages" };
	}
	if (!holdsPortToken(request.headers.authorization, portToken)) {
		return {
			status: 401,
			message:
				"Send this server's token as the bearer. giantcontext-mcp-files --print-client-config prints it",
		};
	}
	if (request.method !== "POST") {
		return {
			status: 405,
			message: "Method not allowed. Send MCP requests as POST",
		};
	}
	return undefined;
};

const serveRequest = async (
	service: FilesServiceType,
	request: IncomingMessage,
	response: ServerResponse,
): Promise<void> => {
	const server = service.createServer();
	const transport = new StreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
	});
	response.on("close", () => {
		void transport.close();
		void server.close();
	});
	await server.connect(transport);
	await transport.handleRequest(request, response);
};

const refusalHeaders: Partial<Record<number, Record<string, string>>> = {
	401: { "www-authenticate": 'Bearer realm="giantcontext-mcp-files"' },
	405: { allow: "POST" },
};

// Serves MCP at http://127.0.0.1:<port>/mcp until closed, to a caller holding portToken. Port 0 picks a free one.
export const serveHttp = async ({
	service,
	port,
	portToken,
}: {
	service: FilesServiceType;
	port: number;
	portToken: string;
}): Promise<HttpServerHandleType> => {
	let boundPort = port;
	const httpServer = createServer((request, response) => {
		const refusal = refusalOf(request, boundPort, portToken);
		if (refusal) {
			sendJsonRpcError(
				response,
				refusal.status,
				refusal.message,
				refusalHeaders[refusal.status] ?? {},
			);
			return;
		}
		serveRequest(service, request, response).catch((error: unknown) => {
			log("error", "An HTTP request failed", {
				error: describeError(error),
			});
			if (!response.headersSent) {
				sendJsonRpcError(response, 500, "Internal server error");
			}
		});
	});
	boundPort = await listenOnLoopback(httpServer, port).catch(
		(error: unknown) => {
			throw new Error(
				(error as NodeJS.ErrnoException).code === "EADDRINUSE"
					? `Port ${port} is in use. Choose another with --port or GIANTCONTEXT_PORT.`
					: `Could not listen on port ${port}: ${describeError(error)}`,
			);
		},
	);
	return {
		url: `http://${loopbackHost}:${boundPort}${mcpPath}`,
		close: () =>
			new Promise((resolve, reject) => {
				httpServer.closeAllConnections();
				httpServer.close((error) => (error ? reject(error) : resolve()));
			}),
	};
};
