/** @format */

/**
 * The server's settings, read from its environment and command line. Claude
 * Desktop fills the environment from the extension's settings form
 * (manifest.json), and any other MCP client sets the same variables in its
 * own server config.
 *
 * Every setting has a default, so an extension installed with an empty form
 * still runs: it serves over stdio, signs in through the browser and uploads
 * from a folder in the home directory.
 */

import { homedir } from "node:os";
import path from "node:path";

export const defaultApiUrl = "https://api.giantcontext.com";

/** The OAuth server, which is the hosted MCP server's origin. */
export const defaultSignInUrl = "https://mcp.giantcontext.com";

export const defaultUploadsFolder = path.join(
	homedir(),
	"Giant Context Uploads",
);

export const defaultConfigDir = path.join(
	homedir(),
	".config",
	"giantcontext-mcp-files",
);

/** The Streamable HTTP port when none is set. */
export const defaultPort = 8740;

export type TransportType = "stdio" | "http";

export type ServerConfigType = {
	/** stdio for a client that starts the server; http for one that connects to it on this computer. */
	transport: TransportType;
	/** The loopback port the http transport listens on. */
	port: number;
	apiUrl: string;
	signInUrl: string;
	/** A gct_ key. Without one the server signs in with OAuth. */
	apiKey?: string;
	uploadsFolder: string;
	/** Where the OAuth session is kept, readable only by this user. */
	configDir: string;
};

/** Claude Desktop passes an optional field left empty as its unreplaced placeholder. */
const settingOf = (value: string | undefined): string | undefined => {
	const trimmed = value?.trim();
	if (!trimmed || trimmed.startsWith("${")) return undefined;
	return trimmed;
};

const withoutTrailingSlash = (url: string): string => url.replace(/\/+$/, "");

const flagValue = (argv: string[], flag: string): string | undefined => {
	const index = argv.indexOf(flag);
	return index === -1 ? undefined : argv[index + 1];
};

const transportOf = (value: string | undefined): TransportType => {
	if (value === undefined || value === "stdio") return "stdio";
	if (value === "http") return "http";
	throw new Error(`The transport must be stdio or http, not "${value}"`);
};

const portOf = (value: string | undefined): number => {
	if (value === undefined) return defaultPort;
	const port = Number(value);
	if (!Number.isInteger(port) || port < 1 || port > 65_535) {
		throw new Error(
			`The port must be a whole number from 1 to 65535, not "${value}"`,
		);
	}
	return port;
};

/** The settings, with `--http` and `--port <n>` on the command line over the environment. */
export const readConfig = (
	env: NodeJS.ProcessEnv = process.env,
	argv: string[] = [],
): ServerConfigType => ({
	transport: argv.includes("--http")
		? "http"
		: transportOf(settingOf(env.GIANTCONTEXT_TRANSPORT)),
	port: portOf(flagValue(argv, "--port") ?? settingOf(env.GIANTCONTEXT_PORT)),
	apiUrl: withoutTrailingSlash(
		settingOf(env.GIANTCONTEXT_API_URL) ?? defaultApiUrl,
	),
	signInUrl: withoutTrailingSlash(
		settingOf(env.GIANTCONTEXT_SIGN_IN_URL) ?? defaultSignInUrl,
	),
	apiKey: settingOf(env.GIANTCONTEXT_API_KEY),
	uploadsFolder:
		settingOf(env.GIANTCONTEXT_UPLOADS_FOLDER) ?? defaultUploadsFolder,
	configDir: settingOf(env.GIANTCONTEXT_CONFIG_DIR) ?? defaultConfigDir,
});
