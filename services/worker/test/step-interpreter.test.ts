import { describe, expect, it, vi } from "vitest";
import { executeStep } from "../src/step-interpreter.js";
import type { Page } from "playwright";

/** Minimal Page mock: locator factories return objects with a count() and actions. */
function mockPage(counts: Record<string, number>) {
  const locator = (name: string) => ({
    count: vi.fn(async () => counts[name] ?? 0),
    first: () => ({
      click: vi.fn(async () => {}),
      fill: vi.fn(async () => {}),
      hover: vi.fn(async () => {}),
      check: vi.fn(async () => {}),
      uncheck: vi.fn(async () => {}),
      selectOption: vi.fn(async () => {}),
    }),
  });
  return {
    goto: vi.fn(async () => {}),
    keyboard: { press: vi.fn(async () => {}) },
    waitForTimeout: vi.fn(async () => {}),
    getByRole: vi.fn((role: string) => locator(`role:${role}`)),
    getByLabel: vi.fn(() => locator("label")),
    getByText: vi.fn(() => locator("text")),
    getByPlaceholder: vi.fn(() => locator("placeholder")),
    locator: vi.fn(() => locator("attr")), // attribute/text fallback
  } as unknown as Page;
}

const BASE = "https://app.example.com";

describe("executeStep", () => {
  it("clicks a uniquely-matched button", async () => {
    const page = mockPage({ "role:button": 1 });
    const result = await executeStep(page, { order: 1, action: "Click the Submit button" }, BASE);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain("Submit");
  });

  it("fails with a clear message when the target is ambiguous", async () => {
    const page = mockPage({ "role:button": 2 });
    const result = await executeStep(page, { order: 1, action: "Click Submit" }, BASE);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("Ambiguous");
    expect(result.detail).toContain("2 matching");
  });

  it("fails when no element matches", async () => {
    const page = mockPage({});
    const result = await executeStep(page, { order: 1, action: "Click Nonexistent" }, BASE);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("No element found");
  });

  it("resolves an id-like target via the id-normalized variant", async () => {
    // getByRole('button', {name}) only matches when name is the humanized "login" —
    // exercised by counting matches based on the requested accessible name.
    const seen: string[] = [];
    const nameAware = (n: string) => ({
      count: vi.fn(async () => {
        seen.push(n);
        return /^login$/i.test(n) ? 1 : 0;
      }),
      first: () => ({ click: vi.fn(async () => {}) }),
    });
    const page = {
      getByRole: vi.fn((_role: string, opts?: { name?: string }) => nameAware(String(opts?.name ?? ""))),
      getByLabel: vi.fn((n: string) => nameAware(n)),
      getByText: vi.fn((n: string) => nameAware(n)),
      locator: vi.fn(() => ({ count: vi.fn(async () => 0), first: () => ({ click: vi.fn(async () => {}) }) })),
    } as unknown as Page;
    const result = await executeStep(page, { order: 1, action: 'Click "login-button"' }, BASE);
    expect(result.ok).toBe(true);
    expect(seen).toContain("login"); // normalized variant was tried
  });

  it("navigates to a relative path against the base URL", async () => {
    const page = mockPage({});
    const result = await executeStep(page, { order: 1, action: "Go to /settings" }, BASE);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain("https://app.example.com/settings");
  });

  it("fills a field using quoted value", async () => {
    const page = mockPage({ label: 1 });
    const result = await executeStep(page, { order: 1, action: 'Enter "jane@x.com" into Email' }, BASE);
    expect(result.ok).toBe(true);
  });

  it("uses step.data when no quoted value present", async () => {
    const page = mockPage({ label: 1 });
    const result = await executeStep(page, { order: 1, action: "Fill Email", data: "jane@x.com" }, BASE);
    expect(result.ok).toBe(true);
  });

  it("rejects fill steps with no value", async () => {
    const page = mockPage({ label: 1 });
    const result = await executeStep(page, { order: 1, action: "Enter the Email" }, BASE);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("no value");
  });

  it("verifies visible text", async () => {
    const page = mockPage({ text: 1 });
    const result = await executeStep(page, { order: 1, action: 'Verify "Welcome back" is displayed' }, BASE);
    expect(result.ok).toBe(true);
  });

  it("fails verification when text missing", async () => {
    const page = mockPage({});
    const result = await executeStep(page, { order: 1, action: 'Verify "Welcome" is shown' }, BASE);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("not found");
  });

  it("reports unsupported steps explicitly instead of guessing", async () => {
    const page = mockPage({});
    const result = await executeStep(page, { order: 1, action: "Do something vague" }, BASE);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("does not match any supported action");
  });

  it("presses keys", async () => {
    const page = mockPage({});
    const result = await executeStep(page, { order: 1, action: "Press Enter" }, BASE);
    expect(result.ok).toBe(true);
    expect(result.detail).toBe("Pressed Enter");
  });
});
