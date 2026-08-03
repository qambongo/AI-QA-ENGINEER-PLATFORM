import { describe, expect, it, vi } from "vitest";

vi.mock("../src/db.js", () => ({ db: {} }));
vi.mock("../src/openai.js", () => ({ jsonCompletion: vi.fn(), getLlm: vi.fn(), openai: {} }));
vi.mock("../src/config.js", () => ({ config: { redisUrl: "redis://x" } }));
vi.mock("../src/review.js", () => ({ reviewTestCase: vi.fn() }));
vi.mock("../src/project-llm.js", () => ({ getProjectLlm: vi.fn() }));

const { normalizeGeneratedStep } = await import("../src/exploration.js");

describe("normalizeGeneratedStep", () => {
  it("rewrites structured fill steps into sentences", () => {
    const step = normalizeGeneratedStep(
      { order: 1, action: "fill", data: { field: "Username", value: "standard_user" } },
      0
    );
    expect(step.action).toBe('Fill "standard_user" into "Username"');
    expect(step.data).toBeUndefined();
  });

  it("rewrites structured click steps and humanizes identifiers", () => {
    const step = normalizeGeneratedStep({ order: 3, action: "click", data: { element: "login-button" } }, 2);
    expect(step.action).toBe('Click "login"');
  });

  it("rewrites verify steps", () => {
    const step = normalizeGeneratedStep({ action: "verify", data: { text: "Products" } }, 0);
    expect(step.action).toBe('Verify "Products" is visible');
  });

  it("passes through natural-language steps with string data", () => {
    const step = normalizeGeneratedStep({ order: 1, action: 'Fill "x" into "Email"', data: "x" }, 0);
    expect(step.action).toBe('Fill "x" into "Email"');
    expect(step.data).toBe("x");
  });

  it("fills in missing order from index", () => {
    expect(normalizeGeneratedStep({ action: "Press Enter" }, 4).order).toBe(5);
  });
});
