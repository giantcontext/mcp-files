/** @format */

/**
 * Diagnostics for the person running the server. Over stdio, standard output
 * carries the MCP protocol, so every line goes to standard error, where Claude
 * Desktop keeps it in the extension's log. Nothing logged here may hold a key, a
 * token or a file's contents.
 */

type LogLevelType = "info" | "warn" | "error";

/** Writes one JSON line to standard error. */
export const log = (
	level: LogLevelType,
	message: string,
	fields: Record<string, unknown> = {},
): void => {
	process.stderr.write(
		`${JSON.stringify({ time: new Date().toISOString(), level, message, ...fields })}\n`,
	);
};

/** An unknown thrown value as a sentence a person can read. */
export const describeError = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);
