#!/usr/bin/env node
/** @format */

/**
 * The command. Over stdio by default, which is how Claude Desktop and most
 * MCP clients run a local server; with --http it serves Streamable HTTP on
 * 127.0.0.1 for a client that connects by address and holds the port token.
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import packageJson from "../package.json" with { type: "json" };
import { defaultPort, readConfig } from "./config";
import {
	clientConfigOf,
	mcpPath,
	portTokenOf,
	portTokenPath,
	serveHttp,
} from "./http";
import { loopbackHost } from "./loopback";
import { describeError, log } from "./log";
import { createFilesService } from "./server";

const usage = `giantcontext-mcp-files ${packageJson.version}

Uploads files from a folder on this computer to Giant Context, as an MCP server.

Usage:
  giantcontext-mcp-files                 Serve over stdio (an MCP client starts it)
  giantcontext-mcp-files --http          Serve Streamable HTTP at http://127.0.0.1:${defaultPort}/mcp
  giantcontext-mcp-files --http --port N Serve Streamable HTTP on port N
  giantcontext-mcp-files --print-client-config [--port N]
                                         Print the address and token an HTTP client connects with

Settings come from the environment: GIANTCONTEXT_API_KEY, GIANTCONTEXT_UPLOADS_FOLDER,
GIANTCONTEXT_TRANSPORT, GIANTCONTEXT_PORT and others listed in the README.
`;

const main = async (): Promise<void> => {
	const argv = process.argv.slice(2);
	if (argv.includes("--help") || argv.includes("-h")) {
		process.stdout.write(usage);
		return;
	}
	const config = readConfig(process.env, argv);
	if (argv.includes("--print-client-config")) {
		const url = `http://${loopbackHost}:${config.port}${mcpPath}`;
		process.stdout.write(
			`${clientConfigOf(url, portTokenOf(config.configDir))}\n`,
		);
		return;
	}
	const service = createFilesService({ config });
	const started = {
		signIn: config.apiKey ? "api key" : "browser",
		uploadsFolder: config.uploadsFolder,
		apiUrl: config.apiUrl,
	};
	if (config.transport === "http") {
		const { url } = await serveHttp({
			service,
			port: config.port,
			portToken: portTokenOf(config.configDir),
		});
		log("info", "Giant Context Files is serving over HTTP", {
			url,
			portTokenFile: portTokenPath(config.configDir),
			...started,
		});
		return;
	}
	await service.createServer().connect(new StdioServerTransport());
	log("info", "Giant Context Files is serving over stdio", started);
};

main().catch((error: unknown) => {
	log("error", "Giant Context Files failed to start", {
		error: describeError(error),
	});
	process.exitCode = 1;
});
