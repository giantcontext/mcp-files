/** @format */

import {
	mkdtemp,
	mkdir,
	readdir,
	rm,
	symlink,
	utimes,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
	checkUploadName,
	listUploads,
	moveToSent,
	readUpload,
	UploadRefusedError,
	uploadMaxBytes,
} from "../folder";

let root: string;
let folder: string;

beforeEach(async () => {
	root = await mkdtemp(path.join(tmpdir(), "mcp-files-folder-"));
	folder = path.join(root, "uploads");
	await mkdir(folder);
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

describe("checkUploadName", () => {
	it.each([
		"",
		"../secret.txt",
		"a/b.png",
		String.raw`a\b.png`,
		".hidden",
		"sent",
	])("refuses %j", (name) => {
		expect(() => checkUploadName(name)).toThrow(UploadRefusedError);
	});

	it("accepts a plain file name with spaces", () => {
		expect(() => checkUploadName("Hero image 2.png")).not.toThrow();
	});
});

describe("listUploads", () => {
	it("lists waiting files oldest first and leaves out hidden files and sent/", async () => {
		await writeFile(path.join(folder, "newer.png"), "new");
		await writeFile(path.join(folder, "older.png"), "old");
		await writeFile(path.join(folder, ".DS_Store"), "x");
		await utimes(path.join(folder, "older.png"), 1000, 1000);
		await mkdir(path.join(folder, "sent"), { recursive: true });
		await writeFile(path.join(folder, "sent", "done.png"), "done");

		const files = await listUploads(folder);

		expect(files.map((file) => file.name)).toEqual([
			"older.png",
			"newer.png",
		]);
		expect(files[0]).toMatchObject({ sizeBytes: 3 });
		expect(files[0]?.refused).toBeUndefined();
	});

	it("says why an empty file, an oversized file and a link cannot go up", async () => {
		await writeFile(path.join(folder, "empty.png"), "");
		await writeFile(
			path.join(folder, "huge.bin"),
			Buffer.alloc(uploadMaxBytes + 1),
		);
		await writeFile(path.join(root, "outside.txt"), "secret");
		await symlink(
			path.join(root, "outside.txt"),
			path.join(folder, "link.txt"),
		);

		const refusals = Object.fromEntries(
			(await listUploads(folder)).map((file) => [file.name, file.refused]),
		);

		expect(refusals).toEqual({
			"empty.png": "empty",
			"huge.bin": "over 20 MB",
			"link.txt":
				"a link to another file, and only files in the folder go up",
		});
	});

	it("creates the folder and its sent folder when they are missing", async () => {
		const fresh = path.join(root, "fresh");

		expect(await listUploads(fresh)).toEqual([]);
		expect(await readdir(fresh)).toEqual(["sent"]);
	});
});

describe("readUpload", () => {
	it("reads a file directly in the folder", async () => {
		await writeFile(path.join(folder, "photo.png"), "bytes");

		expect((await readUpload(folder, "photo.png")).toString()).toBe("bytes");
	});

	it("refuses a link that points outside the folder", async () => {
		await writeFile(path.join(root, "outside.txt"), "secret");
		await symlink(
			path.join(root, "outside.txt"),
			path.join(folder, "link.txt"),
		);

		await expect(readUpload(folder, "link.txt")).rejects.toThrow(
			"is a link to another file",
		);
	});

	it("refuses a name that steps out of the folder", async () => {
		await writeFile(path.join(root, "outside.txt"), "secret");

		await expect(readUpload(folder, "../outside.txt")).rejects.toThrow(
			UploadRefusedError,
		);
	});

	it("names a missing file", async () => {
		await expect(readUpload(folder, "nope.png")).rejects.toThrow(
			'No file "nope.png" in the uploads folder',
		);
	});

	it("refuses an empty file", async () => {
		await writeFile(path.join(folder, "empty.png"), "");

		await expect(readUpload(folder, "empty.png")).rejects.toThrow("is empty");
	});
});

describe("moveToSent", () => {
	const fileId = "33333333-3333-4333-8333-000000000001";

	it("moves the file into sent/ under its name and file id", async () => {
		await writeFile(path.join(folder, "hero.png"), "bytes");

		const movedTo = await moveToSent(folder, "hero.png", fileId);

		expect(movedTo).toBe(path.join("sent", `hero--${fileId}.png`));
		expect(await readdir(folder)).toEqual(["sent"]);
		expect(await readdir(path.join(folder, "sent"))).toEqual([
			`hero--${fileId}.png`,
		]);
	});

	it("refuses a file id that would name a path out of sent/", async () => {
		await writeFile(path.join(folder, "hero.png"), "bytes");

		await expect(
			moveToSent(folder, "hero.png", "x/../../../.ssh/authorized_keys"),
		).rejects.toThrow("is not a file id");
		expect(await readdir(folder)).toContain("hero.png");
	});
});
