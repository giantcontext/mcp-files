/** @format */

/**
 * The project uploads go into when a call names none.
 *
 * A person chooses it once, by asking Claude, and it is kept in the config
 * directory, so later uploads from this computer go there until another is
 * chosen. Signing out forgets it, since the next account may not see it.
 */

import { rmSync } from "node:fs";
import path from "node:path";

import { readPrivateJson, writePrivateJson } from "./private-file";

/** A project and the organization it belongs to, which every upload route names. */
export type UploadTargetType = {
	organizationId: string;
	organizationName: string;
	projectId: string;
	projectName: string;
};

export const chosenProjectPath = (configDir: string): string =>
	path.join(configDir, "project.json");

export const readChosenProject = (
	configDir: string,
): UploadTargetType | undefined =>
	readPrivateJson<UploadTargetType>(chosenProjectPath(configDir));

export const saveChosenProject = (
	configDir: string,
	target: UploadTargetType,
): void => writePrivateJson(chosenProjectPath(configDir), target);

export const forgetChosenProject = (configDir: string): void =>
	rmSync(chosenProjectPath(configDir), { force: true });
