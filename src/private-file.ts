/** @format */

/**
 * Small JSON files that only this user can read. The browser sign-in and the
 * chosen project are kept this way in the config directory.
 */

import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";

/** The file's value; a missing or unreadable file counts as none. */
export const readPrivateJson = <T>(file: string): T | undefined => {
	if (!existsSync(file)) return undefined;
	try {
		return JSON.parse(readFileSync(file, "utf8")) as T;
	} catch {
		return undefined;
	}
};

/** Writes the value 0600 inside a 0700 directory, tightening a file that already existed. */
export const writePrivateJson = (file: string, value: unknown): void => {
	mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	writeFileSync(file, `${JSON.stringify(value, null, "\t")}\n`, {
		mode: 0o600,
	});
	chmodSync(file, 0o600);
};
