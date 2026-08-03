import { describe, expect, it } from "vitest";
import { detectFormat, normalizeRow, parseTestCaseFile } from "../src/test-case-parser.js";

const validRow = {
  id: "TC-001",
  module: "Employee",
  title: "Create employee as Admin",
  description: "Admin can create an employee",
  preconditions: "Admin user exists",
  steps: [{ order: 1, action: "Open Employee module" }, { order: 2, action: "Click Create" }],
  expected_results: "Employee is created",
  priority: "High",
  role: "Admin",
};

describe("detectFormat", () => {
  it("maps extensions", () => {
    expect(detectFormat("a.xlsx")).toBe("xlsx");
    expect(detectFormat("a.CSV")).toBe("csv");
    expect(detectFormat("a.yml")).toBe("yaml");
    expect(detectFormat("a.yaml")).toBe("yaml");
    expect(detectFormat("a.json")).toBe("json");
    expect(detectFormat("a.txt")).toBeNull();
  });
});

describe("json parsing", () => {
  it("accepts an array of valid rows", async () => {
    const result = await parseTestCaseFile(Buffer.from(JSON.stringify([validRow])), "json");
    expect(result.errors).toHaveLength(0);
    expect(result.ok).toHaveLength(1);
    expect(result.ok[0]!.id).toBe("TC-001");
  });

  it("accepts a { test_cases: [...] } wrapper", async () => {
    const result = await parseTestCaseFile(
      Buffer.from(JSON.stringify({ test_cases: [validRow] })),
      "json"
    );
    expect(result.ok).toHaveLength(1);
  });

  it("reports missing required fields per row", async () => {
    const bad = { ...validRow, id: "", expected_results: "" };
    const result = await parseTestCaseFile(Buffer.from(JSON.stringify([bad])), "json");
    expect(result.ok).toHaveLength(0);
    expect(result.errors[0]!.row).toBe(1);
    expect(result.errors[0]!.message).toContain("id");
    expect(result.errors[0]!.message).toContain("expected_results");
  });

  it("rejects duplicate ids within a file", async () => {
    const result = await parseTestCaseFile(
      Buffer.from(JSON.stringify([validRow, validRow])),
      "json"
    );
    expect(result.ok).toHaveLength(1);
    expect(result.errors[0]!.message).toContain("Duplicate");
  });
});

describe("csv parsing", () => {
  it("parses headers case-insensitively and splits step strings", async () => {
    const csv = [
      "ID,Module,Title,Description,Preconditions,Steps,Expected Results,Priority,Role",
      'TC-1,Auth,Login works,desc,User exists,"1. Open login page\n2. Enter credentials\n3. Click Submit",User is logged in,Medium,Manager',
    ].join("\n");
    const result = await parseTestCaseFile(Buffer.from(csv), "csv");
    expect(result.errors).toHaveLength(0);
    expect(result.ok[0]!.steps).toHaveLength(3);
    expect(result.ok[0]!.steps[1]!.action).toBe("Enter credentials");
  });
});

describe("yaml parsing", () => {
  it("parses a yaml list", async () => {
    const yaml = `
- id: TC-2
  module: Billing
  title: Create invoice
  description: ""
  preconditions: Customer exists
  steps:
    - Open Billing
    - Click New Invoice
  expected_results: Invoice created
  priority: critical
  role: Accountant
`;
    const result = await parseTestCaseFile(Buffer.from(yaml), "yaml");
    expect(result.errors).toHaveLength(0);
    expect(result.ok[0]!.priority).toBe("Critical"); // normalized
    expect(result.ok[0]!.steps).toHaveLength(2);
  });
});

describe("normalizeRow", () => {
  it("accepts expected_result alias and numeric-prefixed step strings", () => {
    const normalized = normalizeRow({
      id: "TC-3",
      module: "M",
      title: "T",
      steps: "1) do a; 2) do b",
      expected_result: "works",
      priority: "med",
      role: "QA",
    });
    expect(normalized.expected_results).toBe("works");
    expect(normalized.priority).toBe("Medium");
    expect((normalized.steps as { action: string }[]).map((s) => s.action)).toEqual(["do a", "do b"]);
  });
});
