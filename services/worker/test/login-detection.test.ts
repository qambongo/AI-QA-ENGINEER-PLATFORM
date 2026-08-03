import { describe, expect, it } from "vitest";
import { testDrivesOwnLogin } from "../src/login-detection.js";

describe("testDrivesOwnLogin", () => {
  it("detects a title mentioning login", () => {
    expect(testDrivesOwnLogin({ title: "Valid Login", steps: [] })).toBe(true);
  });

  it("detects username/password steps", () => {
    expect(
      testDrivesOwnLogin({
        title: "Auth check",
        steps: [
          { order: 1, action: 'Fill "standard_user" into "Username"' },
          { order: 2, action: 'Fill "secret" into "Password"' },
        ],
      })
    ).toBe(true);
  });

  it("detects a sign-in click", () => {
    expect(
      testDrivesOwnLogin({ title: "Access", steps: [{ order: 1, action: 'Click "Sign In"' }] })
    ).toBe(true);
  });

  it("returns false for a normal post-login test", () => {
    expect(
      testDrivesOwnLogin({
        title: "Add product to cart",
        steps: [
          { order: 1, action: 'Click "Add to cart"' },
          { order: 2, action: 'Verify "1" is visible' },
        ],
      })
    ).toBe(false);
  });
});
