import type { TestStep } from "@ai-qa/shared";

/**
 * A test "drives its own login" when its steps interact with username/password
 * fields or a login/sign-in control. Auto-logging in as a persona first would
 * conflict with such tests (the login form is gone), so persona login is skipped.
 */
export function testDrivesOwnLogin(tc: { title: string; steps: TestStep[] }): boolean {
  const haystack = [tc.title, ...(tc.steps ?? []).map((s) => `${s.action} ${s.data ?? ""}`)]
    .join(" ")
    .toLowerCase();
  return /\b(log ?in|sign ?in|log ?on)\b/.test(haystack) || /"?(username|user name|e-?mail|password)"?/.test(haystack);
}
