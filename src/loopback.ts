/** @format */

/**
 * Listening on 127.0.0.1, the only address the server ever binds. The browser
 * sign-in catches its redirect there, and the HTTP transport serves there, so
 * nothing on the network can reach either.
 */

import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

export const loopbackHost = "127.0.0.1";

/** Starts listening and answers the bound port, which differs from the one asked for when that was 0. */
export const listenOnLoopback = (
	server: Server,
	port: number,
): Promise<number> =>
	new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, loopbackHost, () => {
			server.off("error", reject);
			resolve((server.address() as AddressInfo).port);
		});
	});
