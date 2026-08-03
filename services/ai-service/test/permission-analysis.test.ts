import { describe, expect, it, vi } from "vitest";

// review.ts imports db/openai at module load; stub their env-dependent configs.
vi.mock("../src/db.js", () => ({ db: {} }));
vi.mock("../src/openai.js", () => ({ jsonCompletion: vi.fn(), openai: {} }));

const { detectPermissionConflicts } = await import("../src/review.js");

const baseTc = {
  id: "t1",
  project_id: "p1",
  module: "Employee",
  title: "Create employee as Manager",
  description: "Manager creates a new employee",
  preconditions: null,
  steps: [
    { order: 1, action: "Open Employee module" },
    { order: 2, action: "Click Create Employee" },
  ],
  expected_results: "Employee is created successfully",
  role: "Manager",
};

const managerProfile = {
  name: "Manager User",
  role: "Manager",
  permissions: ["view_employees"],
  restrictions: ["create_employee"],
};

describe("detectPermissionConflicts", () => {
  it("blocks when the role's restriction matches the attempted action expecting success", () => {
    const findings = detectPermissionConflicts(baseTc, [managerProfile]);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe("blocking");
    expect(findings[0]!.message).toContain('restriction "create_employee"');
  });

  it("treats a denial-expecting test as a valid negative test (info, not blocking)", () => {
    const negative = {
      ...baseTc,
      title: "Manager cannot create employee",
      expected_results: "Create action is blocked with a permission error",
    };
    const findings = detectPermissionConflicts(negative, [managerProfile]);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe("info");
    expect(findings[0]!.message).toContain("Negative test");
  });

  it("blocks when no profile exists for the test's role", () => {
    const findings = detectPermissionConflicts(baseTc, []);
    expect(findings[0]!.severity).toBe("blocking");
    expect(findings[0]!.message).toContain('No test user profile exists for role "Manager"');
  });

  it("blocks when the test has no role at all", () => {
    const findings = detectPermissionConflicts({ ...baseTc, role: null }, [managerProfile]);
    expect(findings[0]!.severity).toBe("blocking");
    expect(findings[0]!.message).toContain("no role assigned");
  });

  it("passes cleanly when the action is not restricted", () => {
    const viewTest = {
      ...baseTc,
      title: "View employee list as Manager",
      description: "Manager opens the employee list",
      steps: [{ order: 1, action: "Open Employee module" }],
      expected_results: "List is visible",
    };
    const findings = detectPermissionConflicts(viewTest, [managerProfile]);
    expect(findings).toHaveLength(0);
  });

  it("matches roles case-insensitively and across underscores", () => {
    const findings = detectPermissionConflicts({ ...baseTc, role: "manager" }, [managerProfile]);
    expect(findings.some((f) => f.message.includes("No test user profile"))).toBe(false);
  });
});
