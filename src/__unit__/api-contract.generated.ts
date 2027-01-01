/** @format */

/**
 * Written by scripts/generate-contract.ts from the API's OpenAPI spec. Do not
 * edit; run `pnpm --filter @giantcontext/mcp-files generate:contract`.
 */

export const apiContract = {
	exchangeToken: {
		method: "POST",
		path: "/auth/token",
		pathParams: [],
		queryParams: [],
		bodyFields: ["apiKey"],
		requiredBodyFields: ["apiKey"],
		response: {
			expiresAt: {
				type: "string",
				format: "date-time",
			},
			expiresIn: {
				type: "number",
			},
			token: {
				type: "string",
			},
		},
	},
	getMe: {
		method: "GET",
		path: "/me",
		pathParams: [],
		queryParams: [],
		bodyFields: [],
		requiredBodyFields: [],
		response: {
			apps: {
				type: "array",
				items: {
					appType: {
						type: "string",
					},
					id: {
						type: "string",
						format: "uuid",
					},
					organizationSlug: {
						type: "string",
					},
					projectSlug: {
						type: "string",
					},
					role: {
						type: "string",
					},
					slug: {
						type: "string",
					},
				},
			},
			createdAt: {
				type: "string",
				format: "date-time",
			},
			email: {
				type: "string",
				format: "email",
			},
			emailNotifications: {
				type: "boolean",
			},
			firebaseUid: {
				type: "string",
			},
			id: {
				type: "string",
				format: "uuid",
			},
			isActive: {
				type: "boolean",
			},
			isPlatformAdmin: {
				type: "boolean",
			},
			legalAcceptanceRequired: {
				type: "boolean",
			},
			marketingEmails: {
				type: "boolean",
			},
			name: {
				type: "string",
			},
			organizations: {
				type: "array",
				items: {
					id: {
						type: "string",
						format: "uuid",
					},
					memberRole: {
						type: "string",
					},
					name: {
						type: "string",
					},
					slug: {
						type: "string",
					},
				},
			},
			permissions: {
				type: "array",
			},
			projects: {
				type: "array",
				items: {
					id: {
						type: "string",
						format: "uuid",
					},
					name: {
						type: "string",
					},
					organizationId: {
						type: "string",
						format: "uuid",
					},
					organizationSlug: {
						type: "string",
					},
					role: {
						type: "string",
					},
					slug: {
						type: "string",
					},
				},
			},
			pushNotifications: {
				type: "boolean",
			},
			updatedAt: {
				type: "string",
				format: "date-time",
			},
		},
	},
	listMyOrganizations: {
		method: "GET",
		path: "/me/organizations",
		pathParams: [],
		queryParams: [
			"page",
			"pageSize",
			"lite",
			"sort",
			"search",
			"name",
			"slug",
			"createdAt",
			"updatedAt",
		],
		bodyFields: [],
		requiredBodyFields: [],
		response: {
			data: {
				type: "array",
				items: {
					createdAt: {
						type: "string",
						format: "date-time",
					},
					features: {
						type: "array",
					},
					id: {
						type: "string",
						format: "uuid",
					},
					isActive: {
						type: "boolean",
					},
					memberRole: {
						type: "string",
					},
					name: {
						type: "string",
					},
					slug: {
						type: "string",
					},
					updatedAt: {
						type: "string",
						format: "date-time",
					},
				},
			},
			meta: {
				type: "object",
				fields: {
					page: {
						type: "number",
					},
					pageCount: {
						type: "number",
					},
					pageSize: {
						type: "number",
					},
					total: {
						type: "number",
					},
				},
			},
		},
	},
	listProjects: {
		method: "GET",
		path: "/organizations/{organizationId}/projects",
		pathParams: ["organizationId"],
		queryParams: [
			"page",
			"pageSize",
			"lite",
			"sort",
			"search",
			"name",
			"slug",
			"createdAt",
			"updatedAt",
		],
		bodyFields: [],
		requiredBodyFields: [],
		response: {
			data: {
				type: "array",
				items: {
					canAddFiles: {
						type: "boolean",
					},
					createdAt: {
						type: "string",
						format: "date-time",
					},
					defaultLocale: {
						type: "string",
					},
					enabledLocales: {
						type: "array",
					},
					id: {
						type: "string",
						format: "uuid",
					},
					isActive: {
						type: "boolean",
					},
					mindCleanup: {
						type: "string",
					},
					mindEnabled: {
						type: "boolean",
					},
					mindMonthlyBudgetCents: {
						type: "integer",
					},
					name: {
						type: "string",
					},
					namesNeverTranslated: {
						type: "array",
					},
					organizationId: {
						type: "string",
						format: "uuid",
					},
					slug: {
						type: "string",
					},
					updatedAt: {
						type: "string",
						format: "date-time",
					},
				},
			},
			meta: {
				type: "object",
				fields: {
					page: {
						type: "number",
					},
					pageCount: {
						type: "number",
					},
					pageSize: {
						type: "number",
					},
					total: {
						type: "number",
					},
				},
			},
		},
	},
	saveFile: {
		method: "POST",
		path: "/organizations/{organizationId}/projects/{projectId}/files/save",
		pathParams: ["organizationId", "projectId"],
		queryParams: [],
		bodyFields: [
			"base64Content",
			"content",
			"description",
			"filename",
			"isPublic",
			"mimeType",
			"savedBy",
			"sourceUrl",
			"title",
		],
		requiredBodyFields: ["filename"],
		response: {
			filename: {
				type: "string",
			},
			grounding: {
				type: "string",
			},
			id: {
				type: "string",
				format: "uuid",
			},
			isPublic: {
				type: "boolean",
			},
			mimeType: {
				type: "string",
			},
			originalFilename: {
				type: "string",
			},
			projectId: {
				type: "string",
				format: "uuid",
			},
			sizeBytes: {
				type: "integer",
			},
			updatedAt: {
				type: "string",
				format: "date-time",
			},
			uploadedAt: {
				type: "string",
				format: "date-time",
			},
			uploadedBy: {
				type: "string",
				format: "uuid",
			},
			url: {
				type: "string",
				format: "uri",
			},
		},
	},
	replaceFileContent: {
		method: "PUT",
		path: "/organizations/{organizationId}/projects/{projectId}/files/{fileId}/content",
		pathParams: ["organizationId", "projectId", "fileId"],
		queryParams: [],
		bodyFields: ["base64Content", "content", "description"],
		requiredBodyFields: [],
		response: {
			filename: {
				type: "string",
			},
			grounding: {
				type: "string",
			},
			id: {
				type: "string",
				format: "uuid",
			},
			isPublic: {
				type: "boolean",
			},
			mimeType: {
				type: "string",
			},
			originalFilename: {
				type: "string",
			},
			projectId: {
				type: "string",
				format: "uuid",
			},
			sizeBytes: {
				type: "integer",
			},
			updatedAt: {
				type: "string",
				format: "date-time",
			},
			uploadedAt: {
				type: "string",
				format: "date-time",
			},
			uploadedBy: {
				type: "string",
				format: "uuid",
			},
			url: {
				type: "string",
				format: "uri",
			},
		},
	},
} as const;
