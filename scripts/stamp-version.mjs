/** @format */

/**
 * Copies package.json's version into every manifest that repeats it: the
 * Claude Desktop extension, the MCP Registry entry and the two plugins, whose
 * npx commands pin the npm package to that exact version.
 *
 * Run it after a release sets the version in package.json.
 */

import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL(file, root), "utf8"));
const { name, version } = read("package.json");

const stamp = (file, change) => {
	const text = readFileSync(new URL(file, root), "utf8");
	const next = change(text);
	if (next !== text) writeFileSync(new URL(file, root), next);
};

const versionField = (text) =>
	text.replaceAll(/("version":\s*")[^"]+(")/g, `$1${version}$2`);
const pinnedPackage = (text) =>
	text.replaceAll(
		new RegExp(`(${name}@)[^"]+(")`, "g"),
		(_match, start, end) => `${start}${version}${end}`,
	);

stamp("manifest.json", (text) =>
	text.replace(/(\n\t"version":\s*")[^"]+(")/, `$1${version}$2`),
);
stamp("server.json", versionField);
for (const plugin of [".claude-plugin", ".cursor-plugin"]) {
	stamp(`${plugin}/plugin.json`, (text) => pinnedPackage(versionField(text)));
}
