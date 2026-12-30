/** @format */

/**
 * A FILE IS PRIVATE UNLESS IT SAYS PUBLIC.
 *
 * `.edd/active/a-public-bucket-serves-files-and-lists-nothing`, criterion 6.
 * A file the call and the file leave unset went up public, where any website
 * can load it and the AI may quote it.
 */

import { describe, expect, it } from "vitest";

import { resolveUploadOptions } from "../upload";

describe("a file is private unless it says public", () => {
	it("goes up private when neither the call nor the file names a visibility", () => {
		expect(resolveUploadOptions({}, {})).toEqual({ isPublic: false });
	});

	it("goes up public when the call says public", () => {
		expect(resolveUploadOptions({ visibility: "public" }, {})).toEqual({
			isPublic: true,
		});
	});

	it("takes the file's own visibility over the call's", () => {
		expect(
			resolveUploadOptions(
				{ visibility: "public" },
				{ visibility: "private" },
			),
		).toEqual({ isPublic: false });
		expect(
			resolveUploadOptions(
				{ visibility: "private" },
				{ visibility: "public" },
			),
		).toEqual({ isPublic: true });
	});
});
