/** @format */

/**
 * Opens a folder or a web address the way a double-click would: Finder or the
 * browser on macOS, Explorer on Windows, the desktop's handler on Linux. The
 * target is passed as an argument, never through a shell, so a URL's `&` and a
 * folder's spaces arrive intact.
 */

import { spawn } from "node:child_process";

export type OpenTargetType = (target: string) => Promise<void>;

const openerFor = (target: string): [string, string[]] => {
	if (process.platform === "darwin") return ["open", [target]];
	if (process.platform === "win32") return ["explorer.exe", [target]];
	return ["xdg-open", [target]];
};

/** Opens the target and returns once the opener has started, without waiting for it to exit. */
export const openOnDesktop: OpenTargetType = (target) =>
	new Promise((resolve, reject) => {
		const [command, args] = openerFor(target);
		const child = spawn(command, args, { detached: true, stdio: "ignore" });
		child.once("error", reject);
		child.once("spawn", () => {
			child.unref();
			resolve();
		});
	});
