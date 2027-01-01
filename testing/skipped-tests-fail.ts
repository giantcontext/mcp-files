/* eslint-disable -- a test reporter, run by vitest and never published */
/** @format */

/**
 * A SKIPPED TEST FAILS THE RUN. A suite that reports green while a test did
 * not run says something untrue, so a test that ends skipped or todo sets the
 * exit code, however it got there: `.skip`, `.todo`, a `.skipIf` that fired,
 * or `ctx.skip()` at runtime. A test that needs what this run lacks belongs
 * in a tier that runs on purpose, not in one that skips it quietly.
 *
 * Two runs are left alone. One that already failed, because `--bail` skips
 * every file after the first failure and the failure is the news. And one
 * filtered with `-t`, which skips the rest on purpose.
 *
 * The types are this file's own: every package imports this file, and each
 * resolves its own copy of vitest, whose classes one another's do not accept.
 */

import { relative } from "node:path";

type ReportedCase = {
	fullName: string;
	module: { moduleId: string };
	result: () => { state: string };
};

type ReportedModule = {
	children: { allTests: () => Iterable<ReportedCase> };
};

let filteredByName = false;
let root = "";

const refuse = (skipped: string[]): void => {
	if (skipped.length === 0) return;
	process.exitCode = 1;
	const names = skipped.map((name) => `  - ${name}\n`).join("");
	process.stderr.write(
		`\n${skipped.length} test(s) did not run, and a run that skips a test fails:\n${names}Make each one run here, or move it to a tier that runs on purpose.\n`,
	);
};

export const skippedTestsFail = {
	onInit: (host: {
		config: { root: string; testNamePattern?: unknown };
	}): void => {
		root = host.config.root;
		filteredByName = host.config.testNamePattern !== undefined;
	},
	onTestRunEnd: (
		modules: readonly ReportedModule[],
		errors: readonly unknown[],
	): void => {
		const tests = modules.flatMap((module) => [
			...module.children.allTests(),
		]);
		const failed = tests.some((test) => test.result().state === "failed");
		if (filteredByName || errors.length > 0 || failed) return;
		refuse(
			tests
				.filter((test) => test.result().state === "skipped")
				.map(
					(test) =>
						`${relative(root, test.module.moduleId)} > ${test.fullName}`,
				),
		);
	},
};
