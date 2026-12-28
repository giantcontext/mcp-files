/** @format */

import { defineConfig } from "vitest/config";
import { skippedTestsFail } from "./testing/skipped-tests-fail";

export default defineConfig({
	test: {
		reporters: ["default", skippedTestsFail],
		globals: true,
		environment: "node",
		include: ["src/**/__unit__/**/*.test.ts"],
	},
});
