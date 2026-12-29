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
 * Four vitest versions run here. Vitest 2 reports through onFinished, 4
 * through onTestRunEnd, and 3 calls both, so onInit reads the version and
 * onFinished acts only under 2. The types are this file's own, because each
 * version's Reporter type differs and one config may run any of them.
 * (2026-12-26)
 */

import { relative } from "node:path";

type RunnerTask = {
	name: string;
	mode: string;
	result?: { state?: string };
	tasks?: readonly RunnerTask[];
};

type ReportedCase = {
	fullName: string;
	module: { moduleId: string };
	result: () => { state: string };
};

type ReportedModule = {
	children: { allTests: () => Iterable<ReportedCase> };
};

const isSkipped = (task: RunnerTask): boolean =>
	task.mode === "skip" ||
	task.mode === "todo" ||
	task.result?.state === "skip" ||
	task.result?.state === "todo";

const hasFailed = (task: RunnerTask): boolean =>
	task.result?.state === "fail" || (task.tasks ?? []).some(hasFailed);

const skippedIn = (task: RunnerTask, trail: string[]): string[] => {
	const here = [...trail, task.name];
	if (isSkipped(task)) return [here.join(" > ")];
	return (task.tasks ?? []).flatMap((child) => skippedIn(child, here));
};

let filteredByName = false;
let reportsAtEnd = false;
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
		version: string;
		config: { root: string; testNamePattern?: unknown };
	}): void => {
		root = host.config.root;
		filteredByName = host.config.testNamePattern !== undefined;
		reportsAtEnd = !host.version.startsWith("2.");
	},
	onFinished: (
		files: readonly RunnerTask[],
		errors: readonly unknown[],
	): void => {
		if (reportsAtEnd || filteredByName) return;
		if (errors.length > 0 || files.some(hasFailed)) return;
		refuse(
			files.flatMap((file) =>
				isSkipped(file)
					? [file.name]
					: (file.tasks ?? []).flatMap((task) =>
							skippedIn(task, [file.name]),
						),
			),
		);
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
