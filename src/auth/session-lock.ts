/** @format */

/**
 * One refresh at a time across every copy of this tool on the computer.
 *
 * Two copies share one session file, and the authorization server ends a
 * person's whole grant when a refresh token it already spent comes back. So a
 * refresh takes a lock file beside the session, created with the exclusive
 * flag, and reads the session again once it holds it: the copy that waited
 * finds the token the first one saved and spends nothing. A lock older than
 * any refresh can take belongs to a copy that died holding it and is taken
 * back.
 */

import { closeSync, openSync, rmSync, statSync } from "node:fs";
import path from "node:path";

// A refresh gives up after 15 seconds, so a lock twice that old has no holder left.
export const lockStaleMs = 30_000;
const lockWaitMs = 100;
const lockGiveUpMs = 20_000;

export const sessionLockPath = (configDir: string): string =>
	path.join(configDir, "oauth-session.lock");

const tryLock = (file: string): boolean => {
	try {
		closeSync(openSync(file, "wx", 0o600));
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
		throw error;
	}
};

// A lock that vanished between the open and the stat was released, which is what the caller waits for.
const clearStaleLock = (file: string, now: number): void => {
	const held = statSync(file, { throwIfNoEntry: false });
	if (held && now - held.mtimeMs > lockStaleMs) rmSync(file, { force: true });
};

export const withSessionLock = async <T>(
	configDir: string,
	work: () => Promise<T>,
): Promise<T> => {
	const file = sessionLockPath(configDir);
	const giveUpAt = Date.now() + lockGiveUpMs;
	while (!tryLock(file)) {
		if (Date.now() > giveUpAt)
			throw new Error(
				"Another copy of Giant Context Files is renewing the sign-in. Try again shortly.",
			);
		clearStaleLock(file, Date.now());
		await new Promise((resolve) => setTimeout(resolve, lockWaitMs));
	}
	try {
		return await work();
	} finally {
		rmSync(file, { force: true });
	}
};
