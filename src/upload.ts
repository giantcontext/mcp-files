/** @format */

/**
 * Puts waiting files into a project's file library.
 *
 * A call goes to the project it names, else the chosen project, else the only
 * project the account sees. Each file answers on its own: one refusal does not
 * stop the rest, and a file stays in the folder until the API has it. Where a
 * file goes and how the project's AI may use it are set for the whole call,
 * and any file can set its own. Unset means the library's root, public and
 * fact, because a private image has no address a website can load.
 */

import { describeError } from "./log";
import { moveToSent, readUpload, UploadRefusedError } from "./folder";
import {
	forgetChosenProject,
	readChosenProject,
	saveChosenProject,
} from "./project";

import type { GiantContextApiType, ProjectType } from "./api";
import type { UploadTargetType } from "./project";

/** The most files one upload call names. */
export const uploadBatchMax = 50;

export type UploadOptionsType = {
	/** A library folder path such as Blog/Covers, created if missing, or a folder id. */
	folder?: string;
	visibility?: "public" | "private";
	grounding?: "fact" | "context";
};

export type UploadFileInputType = UploadOptionsType & {
	name: string;
	title?: string;
	description?: string;
};

export type UploadFilesInputType = UploadOptionsType & {
	/** The chosen project when omitted. */
	projectId?: string;
	files: UploadFileInputType[];
};

export type UploadResultType =
	| {
			name: string;
			ok: true;
			fileId: string;
			url: string;
			isPublic: boolean;
			grounding: "fact" | "context";
			movedTo?: string;
			moveError?: string;
	  }
	| { name: string; ok: false; error: string };

export type OrganizationListingType = {
	organizationId: string;
	organizationName: string;
	projects: Pick<ProjectType, "id" | "name" | "slug">[];
};

export type ProjectListingType = {
	/** The project uploads go into when a call names none. */
	chosen: UploadTargetType | null;
	organizations: OrganizationListingType[];
};

const uuidPattern =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A folder id goes as folderId; anything else is a path the API finds or creates. */
export const folderTarget = (
	folder: string | undefined,
): { folderId?: string; folderPath?: string } => {
	const trimmed = folder?.trim().replaceAll(/^\/+|\/+$/g, "");
	if (!trimmed) return {};
	return uuidPattern.test(trimmed)
		? { folderId: trimmed }
		: { folderPath: trimmed };
};

/** One file's options: its own, else the call's, else public fact. */
export const resolveUploadOptions = (
	call: UploadOptionsType,
	file: UploadOptionsType,
) => {
	const visibility = file.visibility ?? call.visibility ?? "public";
	const grounding = file.grounding ?? call.grounding ?? "fact";
	if (grounding === "context" && visibility === "private") {
		throw new UploadRefusedError(
			"grounding context makes a file public, so it cannot go with visibility private",
		);
	}
	return {
		...folderTarget(file.folder ?? call.folder),
		isPublic: visibility === "public",
		grounding,
	};
};

/** Lists and chooses projects, and uploads waiting files into one. */
export const createUploader = ({
	api,
	folder,
	configDir,
}: {
	api: GiantContextApiType;
	folder: string;
	/** Where the chosen project is kept. */
	configDir: string;
}) => {
	const targets = new Map<string, UploadTargetType>();

	/** Lists every organization's projects, organization by organization, since GET /me leaves out projects an owner reaches without a membership. */
	const listOrganizations = async (): Promise<OrganizationListingType[]> => {
		const organizations = await api.listOrganizations();
		const listing: OrganizationListingType[] = [];
		for (const organization of organizations) {
			const projects = await api.listProjects(organization.id);
			for (const project of projects) {
				targets.set(project.id, {
					organizationId: organization.id,
					organizationName: organization.name,
					projectId: project.id,
					projectName: project.name,
				});
			}
			listing.push({
				organizationId: organization.id,
				organizationName: organization.name,
				projects: projects.map(({ id, name, slug }) => ({
					id,
					name,
					slug,
				})),
			});
		}
		return listing;
	};

	const listProjects = async (): Promise<ProjectListingType> => {
		const organizations = await listOrganizations();
		return { chosen: readChosenProject(configDir) ?? null, organizations };
	};

	const targetOf = async (projectId: string): Promise<UploadTargetType> => {
		if (!targets.has(projectId)) await listOrganizations();
		const target = targets.get(projectId);
		if (!target) {
			throw new UploadRefusedError(
				`No project ${projectId} among the projects this account can see`,
			);
		}
		return target;
	};

	/** The named project, else the chosen one, else the account's only project. */
	const resolveTarget = async (
		projectId: string | undefined,
	): Promise<UploadTargetType> => {
		if (projectId) return targetOf(projectId);
		const chosen = readChosenProject(configDir);
		if (chosen) return chosen;
		await listOrganizations();
		const [only, ...others] = targets.values();
		if (only && others.length === 0) return only;
		throw new UploadRefusedError(
			only
				? `No project is chosen for uploads from this computer, and this account sees ${targets.size}. Ask the person which one, choose it, then upload.`
				: "This account sees no Giant Context projects to upload into",
		);
	};

	const chooseProject = async (
		projectId: string,
	): Promise<UploadTargetType> => {
		const target = await targetOf(projectId);
		saveChosenProject(configDir, target);
		return target;
	};

	const forgetProject = (): void => forgetChosenProject(configDir);

	const uploadOne = async (
		target: UploadTargetType,
		input: UploadFilesInputType,
		file: UploadFileInputType,
	): Promise<UploadResultType> => {
		try {
			const options = resolveUploadOptions(input, file);
			const bytes = await readUpload(folder, file.name);
			const saved = await api.saveFile(
				target.organizationId,
				target.projectId,
				{
					base64Content: bytes.toString("base64"),
					filename: file.name,
					title: file.title,
					description: file.description,
					...options,
				},
			);
			const moved = await moveToSent(folder, file.name, saved.id).then(
				(movedTo) => ({ movedTo }),
				(error: unknown) => ({
					moveError: `Uploaded, but not moved to sent: ${describeError(error)}`,
				}),
			);
			return {
				name: file.name,
				ok: true,
				fileId: saved.id,
				url: saved.url,
				isPublic: saved.isPublic,
				grounding: options.grounding,
				...moved,
			};
		} catch (error: unknown) {
			return { name: file.name, ok: false, error: describeError(error) };
		}
	};

	const uploadFiles = async (input: UploadFilesInputType) => {
		if (input.files.length > uploadBatchMax) {
			throw new UploadRefusedError(
				`At most ${uploadBatchMax} files per call; this one names ${input.files.length}`,
			);
		}
		const target = await resolveTarget(input.projectId);
		const results: UploadResultType[] = [];
		for (const file of input.files) {
			results.push(await uploadOne(target, input, file));
		}
		return {
			project: target,
			uploaded: results.filter((result) => result.ok).length,
			failed: results.filter((result) => !result.ok).length,
			results,
		};
	};

	return { listProjects, chooseProject, forgetProject, uploadFiles };
};

export type UploaderType = ReturnType<typeof createUploader>;
