/** @format */

import { describe, expect, it } from "vitest";

import { readConfig } from "../config";

describe("the addresses the tool sends a person's files and sign-in to", () => {
	it("refuses plain http to another computer, naming the setting", () => {
		expect(() =>
			readConfig({ GIANTCONTEXT_API_URL: "http://example.org" }),
		).toThrow(
			'GIANTCONTEXT_API_URL must be an https address, or http on this computer, not "http://example.org"',
		);
		expect(() =>
			readConfig({ GIANTCONTEXT_SIGN_IN_URL: "http://example.org" }),
		).toThrow("GIANTCONTEXT_SIGN_IN_URL must be an https address");
	});

	it("refuses a setting that is not an address", () => {
		expect(() =>
			readConfig({ GIANTCONTEXT_API_URL: "api.giantcontext.com" }),
		).toThrow(
			'GIANTCONTEXT_API_URL must be an address, not "api.giantcontext.com"',
		);
	});

	it("takes https anywhere and http on this computer", () => {
		expect(
			readConfig({
				GIANTCONTEXT_API_URL: "https://api.example.test/",
				GIANTCONTEXT_SIGN_IN_URL: "http://127.0.0.1:8080",
			}),
		).toMatchObject({
			apiUrl: "https://api.example.test",
			signInUrl: "http://127.0.0.1:8080",
		});
		expect(
			readConfig({ GIANTCONTEXT_API_URL: "http://localhost:5175" }).apiUrl,
		).toBe("http://localhost:5175");
		expect(
			readConfig({ GIANTCONTEXT_API_URL: "http://[::1]:5175" }).apiUrl,
		).toBe("http://[::1]:5175");
	});

	it("defaults to Giant Context's own https addresses", () => {
		expect(readConfig({})).toMatchObject({
			apiUrl: "https://api.giantcontext.com",
			signInUrl: "https://mcp.giantcontext.com",
		});
	});
});
