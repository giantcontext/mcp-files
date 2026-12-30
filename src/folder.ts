/** @format */

/**
 * The one folder on this computer that the server uploads from.
 *
 * A tool call names a file in it and nothing else, so a chat cannot make the
 * server read anything else on the disk. A name that steps out of the folder
 * is refused, and so is a symbolic link inside it, which would pass a name
 * check and point anywhere. The link check compares real paths, which works on
 * every platform, and the open refuses to follow a link where the platform
 * can, so a link swapped in between the check and the open is refused too.
 *
 * A file the API has accepted moves into `sent/`, so the folder shows only
 * what is still waiting and a second upload of the same name is never a
 * duplicate by accident.
 */

import { constants } from "node:fs";
import {
	lstat,
	mkdir,
	open,
	readdir,
	realpath,
	rename,
} from "node:fs/promises";
import path from "node:path";

export const sentFolderName = "sent";

// saveFile takes 30 MB of JSON, which holds 20 MB of file once base64 adds its third.
export const uploadMaxBytes = 20 * 1024 * 1024;

// A refusal decided on this computer, before anything is sent.
export class UploadRefusedError extends Error {
	override name = "UploadRefusedError";
}

// `refused` is why the file cannot go up, absent when it can.
export type WaitingUploadType = {
	name: string;
	sizeBytes: number;
	modifiedAt: string;
	refused?: string;
};

// Windows has no O_NOFOLLOW; the real-path comparison still refuses a link there.
const noFollow = constants.O_NOFOLLOW ?? 0;

const isSamePath = (a: string, b: string): boolean =>
	process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

const hasErrorCode = (error: unknown, code: string): boolean =>
	(error as { code?: string }).code === code;

// Throws when a name could reach outside the folder: a separator, a parent step, a leading dot or the sent folder.
export const checkUploadName = (name: string): void => {
	if (
		!name ||
		name !== path.basename(name) ||
		name.includes("/") ||
		name.includes("\\") ||
		name.startsWith(".") ||
		name === sentFolderName
	) {
		throw new UploadRefusedError(
			`"${name}" is not a file directly in the uploads folder`,
		);
	}
};

// Creates the folder and its sent folder when missing, so a person has somewhere to drop files.
export const ensureUploadsFolder = async (folder: string): Promise<void> => {
	await mkdir(path.join(folder, sentFolderName), { recursive: true });
};

const refusalOf = (isLink: boolean, sizeBytes: number): string | undefined => {
	if (isLink)
		return "a link to another file, and only files in the folder go up";
	if (sizeBytes > uploadMaxBytes) return "over 20 MB";
	if (sizeBytes === 0) return "empty";
	return undefined;
};

// What is waiting, oldest first. Hidden files and the sent folder are left out.
export const listUploads = async (
	folder: string,
): Promise<WaitingUploadType[]> => {
	await ensureUploadsFolder(folder);
	const entries = await readdir(folder, { withFileTypes: true });
	const waiting: (WaitingUploadType & { modifiedMs: number })[] = [];
	for (const entry of entries) {
		if (entry.name.startsWith(".") || entry.name === sentFolderName) continue;
		if (!entry.isFile() && !entry.isSymbolicLink()) continue;
		const stats = await lstat(path.join(folder, entry.name));
		const refused = refusalOf(stats.isSymbolicLink(), stats.size);
		waiting.push({
			name: entry.name,
			sizeBytes: stats.size,
			modifiedAt: stats.mtime.toISOString(),
			modifiedMs: stats.mtimeMs,
			...(refused ? { refused } : {}),
		});
	}
	return waiting
		.sort((a, b) => a.modifiedMs - b.modifiedMs)
		.map(({ modifiedMs: _modifiedMs, ...upload }) => upload);
};

// Read one waiting file, refusing anything that is not a plain file directly in the folder.
export const readUpload = async (
	folder: string,
	name: string,
): Promise<Buffer> => {
	checkUploadName(name);
	const realFolder = await realpath(folder);
	const candidate = path.join(realFolder, name);
	const resolved = await realpath(candidate).catch((error: unknown) => {
		if (hasErrorCode(error, "ENOENT")) {
			throw new UploadRefusedError(
				`No file "${name}" in the uploads folder`,
			);
		}
		throw error;
	});
	if (!isSamePath(resolved, candidate)) {
		throw new UploadRefusedError(
			`"${name}" is a link to another file, and only files in the uploads folder go up`,
		);
	}
	const handle = await open(candidate, constants.O_RDONLY | noFollow).catch(
		(error: unknown) => {
			if (hasErrorCode(error, "ELOOP")) {
				throw new UploadRefusedError(`"${name}" is a symbolic link`);
			}
			throw error;
		},
	);
	try {
		const stats = await handle.stat();
		if (!stats.isFile()) {
			throw new UploadRefusedError(`"${name}" is not a file`);
		}
		const refused = refusalOf(false, stats.size);
		if (refused) throw new UploadRefusedError(`"${name}" is ${refused}`);
		return await handle.readFile();
	} finally {
		await handle.close();
	}
};

const fileIdShape =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Move an uploaded file into sent/, named with its file id. Answers its path inside the folder.
export const moveToSent = async (
	folder: string,
	name: string,
	fileId: string,
): Promise<string> => {
	if (!fileIdShape.test(fileId)) {
		throw new UploadRefusedError(
			`Giant Context answered "${fileId}", which is not a file id`,
		);
	}
	await ensureUploadsFolder(folder);
	const extension = path.extname(name);
	const sentName = `${path.basename(name, extension)}--${fileId}${extension}`;
	await rename(
		path.join(folder, name),
		path.join(folder, sentFolderName, sentName),
	);
	return path.join(sentFolderName, sentName);
};
