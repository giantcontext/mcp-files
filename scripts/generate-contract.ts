/** @format */

/**
 * Writes src/__unit__/api-contract.generated.ts from the API's OpenAPI spec.
 *
 * For each operation the server calls, it records the method, the path, the
 * parameters, the body fields the route accepts and requires, and the response
 * fields the route always returns. The contract test drives the real client
 * against that record, so a route that changes shape fails the test here and
 * in the public repository, which does not hold the API's source.
 *
 * The spec comes from OPENAPI_SPEC_FILE when ./generate.sh has fetched it,
 * and otherwise from <GIANTCONTEXT_API_URL or http://127.0.0.1:5175>/docs/json.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const operationIds = [
	"exchangeToken",
	"getMe",
	"listMyOrganizations",
	"listProjects",
	"saveFile",
	"replaceFileContent",
];

const outputFile = path.join(
	import.meta.dirname,
	"../src/__unit__/api-contract.generated.ts",
);

/** Nested objects deeper than this are recorded by type alone. */
const fieldDepth = 2;

type SchemaType = {
	$ref?: string;
	type?: string | string[];
	format?: string;
	properties?: Record<string, SchemaType>;
	required?: string[];
	items?: SchemaType;
	allOf?: SchemaType[];
	anyOf?: SchemaType[];
	oneOf?: SchemaType[];
};

type ParameterType = { name: string; in: string };

type MediaType = { content?: Record<string, { schema?: SchemaType }> };

type OperationType = {
	operationId?: string;
	parameters?: ParameterType[];
	requestBody?: MediaType;
	responses?: Record<string, MediaType>;
};

type SpecType = {
	paths: Record<string, Record<string, OperationType>>;
	components?: { schemas?: Record<string, SchemaType> };
};

type FieldType = {
	type: string;
	format?: string;
	fields?: Record<string, FieldType>;
	items?: Record<string, FieldType>;
};

const loadSpec = async (): Promise<SpecType> => {
	const specFile = process.env.OPENAPI_SPEC_FILE;
	if (specFile && existsSync(specFile)) {
		return JSON.parse(readFileSync(specFile, "utf8")) as SpecType;
	}
	const apiUrl = process.env.GIANTCONTEXT_API_URL ?? "http://127.0.0.1:5175";
	const response = await fetch(`${apiUrl}/docs/json`);
	if (!response.ok) {
		throw new Error(
			`Could not fetch the OpenAPI spec from ${apiUrl}/docs/json: HTTP ${response.status}`,
		);
	}
	return (await response.json()) as SpecType;
};

/** A schema with its $ref followed, its allOf merged and a nullable anyOf reduced to its value. */
const resolveSchema = (spec: SpecType, schema: SchemaType): SchemaType => {
	if (schema.$ref) {
		const name = schema.$ref.split("/").pop() ?? "";
		const target = spec.components?.schemas?.[name];
		if (!target) throw new Error(`Unresolvable $ref ${schema.$ref}`);
		return resolveSchema(spec, target);
	}
	if (schema.allOf) {
		const parts = schema.allOf.map((part) => resolveSchema(spec, part));
		return {
			type: "object",
			properties: Object.assign(
				{},
				...parts.map((part) => part.properties),
				schema.properties,
			),
			required: [
				...parts.flatMap((part) => part.required ?? []),
				...(schema.required ?? []),
			],
		};
	}
	const variants = schema.anyOf ?? schema.oneOf;
	if (variants) {
		const value = variants
			.map((variant) => resolveSchema(spec, variant))
			.find((variant) => variant.type !== "null");
		return value ?? { type: "null" };
	}
	return schema;
};

const typeOf = (schema: SchemaType): string => {
	if (Array.isArray(schema.type)) {
		return schema.type.find((type) => type !== "null") ?? "null";
	}
	return schema.type ?? (schema.properties ? "object" : "unknown");
};

/** The fields a schema always carries, each with its type and, one level down, its own. */
const requiredFields = (
	spec: SpecType,
	schema: SchemaType,
	depth: number,
): Record<string, FieldType> => {
	const resolved = resolveSchema(spec, schema);
	const fields: Record<string, FieldType> = {};
	for (const name of [...new Set(resolved.required ?? [])].sort()) {
		const property = resolved.properties?.[name];
		if (!property) continue;
		const value = resolveSchema(spec, property);
		const field: FieldType = { type: typeOf(value) };
		if (value.format) field.format = value.format;
		if (depth < fieldDepth && field.type === "object" && value.properties) {
			field.fields = requiredFields(spec, value, depth + 1);
		}
		if (depth < fieldDepth && field.type === "array" && value.items) {
			const item = resolveSchema(spec, value.items);
			if (item.properties)
				field.items = requiredFields(spec, item, depth + 1);
		}
		fields[name] = field;
	}
	return fields;
};

const jsonSchemaOf = (media: MediaType | undefined): SchemaType | undefined =>
	media?.content?.["application/json"]?.schema;

const findOperation = (
	spec: SpecType,
	operationId: string,
): { method: string; path: string; operation: OperationType } => {
	for (const [routePath, methods] of Object.entries(spec.paths)) {
		for (const [method, operation] of Object.entries(methods)) {
			if (operation.operationId === operationId) {
				return { method: method.toUpperCase(), path: routePath, operation };
			}
		}
	}
	throw new Error(`The spec has no operation ${operationId}`);
};

const contractOf = (spec: SpecType, operationId: string) => {
	const {
		method,
		path: routePath,
		operation,
	} = findOperation(spec, operationId);
	const parameters = operation.parameters ?? [];
	const body = jsonSchemaOf(operation.requestBody);
	const resolvedBody = body ? resolveSchema(spec, body) : undefined;
	const success = Object.keys(operation.responses ?? {})
		.filter((status) => status.startsWith("2"))
		.sort()[0];
	const response = jsonSchemaOf(
		success ? operation.responses?.[success] : undefined,
	);
	return {
		method,
		path: routePath,
		pathParams: parameters
			.filter((parameter) => parameter.in === "path")
			.map((parameter) => parameter.name),
		queryParams: parameters
			.filter((parameter) => parameter.in === "query")
			.map((parameter) => parameter.name),
		bodyFields: Object.keys(resolvedBody?.properties ?? {}).sort(),
		requiredBodyFields: [...(resolvedBody?.required ?? [])].sort(),
		response: response ? requiredFields(spec, response, 0) : {},
	};
};

const main = async (): Promise<void> => {
	const spec = await loadSpec();
	const contract = Object.fromEntries(
		operationIds.map((operationId) => [
			operationId,
			contractOf(spec, operationId),
		]),
	);
	writeFileSync(
		outputFile,
		`/** @format */

/**
 * Written by scripts/generate-contract.ts from the API's OpenAPI spec. Do not
 * edit; run \`pnpm --filter @giantcontext/mcp-files generate:contract\`.
 */

export const apiContract = ${JSON.stringify(contract, null, "\t")} as const;
`,
	);
	process.stdout.write(
		`Wrote the contract for ${operationIds.length} operations to ${path.relative(process.cwd(), outputFile)}\n`,
	);
};

main().catch((error: unknown) => {
	process.stderr.write(
		`${error instanceof Error ? error.message : String(error)}\n`,
	);
	process.exitCode = 1;
});
