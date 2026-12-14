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
 * Origin header, is refused before it reaches a tool.
 */

import { createServer } from "node:http";

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { listenOnLoopback, loopbackHost } from "./loopback";
import { describeError, log } from "./log";

import type { FilesServiceType } from "./server";
import type { IncomingMessage, ServerResponse } from "node:http";

/** The one path the HTTP transport answers on. */
export const mcpPath = "/mcp";

export type HttpServerHandleType = {
	/** The address an MCP client connects to. */
	url: string;
	close: () => Promise<void>;
};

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

/** Why a request is refused before any tool sees it, or undefined to serve it. */
export const refusalOf = (
	request: IncomingMessage,
	port: number,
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

/** Serves MCP at http://127.0.0.1:<port>/mcp until closed. Port 0 picks a free one. */
export const serveHttp = async ({
	service,
	port,
}: {
	service: FilesServiceType;
	port: number;
}): Promise<HttpServerHandleType> => {
	let boundPort = port;
	const httpServer = createServer((request, response) => {
		const refusal = refusalOf(request, boundPort);
		if (refusal) {
			sendJsonRpcError(
				response,
				refusal.status,
				refusal.message,
				refusal.status === 405 ? { allow: "POST" } : {},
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
