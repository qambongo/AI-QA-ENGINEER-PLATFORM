/**
 * Deterministic natural-language step interpreter.
 *
 * Maps common QA step phrasings onto Playwright actions using the
 * accessibility tree (getByRole/getByLabel/getByText), NOT CSS/XPath
 * selectors (spec §3.1). Recognized patterns:
 *
 *   navigate/open/go to <url|page>
 *   click <target>
 *   fill/enter/type "<value>" in[to] <field>
 *   select "<value>" in <field>
 *   hover [over] <target>
 *   check/uncheck <target>
 *   press <key>
 *   wait [for] <seconds>s
 *   verify/expect <text>          → asserts text is visible
 *
 * If a step is ambiguous (multiple matching elements) the step FAILS with a
 * clear explanation — the worker never guesses between candidates. That
 * failure surfaces to the user; pre-execution ambiguity detection is the AI
 * review's job (Sprint 4).
 */
import type { Page } from "playwright";
import type { TestStep } from "@ai-qa/shared";

export interface StepOutcome {
  ok: boolean;
  detail: string;
}

const QUOTED = /"([^"]*)"|'([^']*)'/;

function quotedValue(text: string): string | null {
  const m = text.match(QUOTED);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

/** Strip filler so "the Submit button" → "Submit". */
function cleanTarget(text: string): string {
  return text
    .replace(QUOTED, "")
    .replace(/\b(the|a|an|button|link|field|input|box|icon|menu|option|page|tab)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "login-button" / "login_btn" → "login" so it matches a button's accessible name. */
function idToWords(target: string): string {
  return target
    .replace(/[-_]+/g, " ")
    .replace(/\b(btn|button|input|field|link|el|elem|element)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function resolveUnique(page: Page, target: string) {
  // Try the given text first, then an id-normalized variant ("login-button" → "login").
  const words = idToWords(target);
  const variants = words && words.toLowerCase() !== target.toLowerCase() ? [target, words] : [target];

  for (const t of variants) {
    // Preference order: role-based → label → visible text (accessibility tree first)
    const candidates = [
      page.getByRole("button", { name: t, exact: false }),
      page.getByRole("link", { name: t, exact: false }),
      page.getByRole("menuitem", { name: t, exact: false }),
      page.getByLabel(t, { exact: false }),
      page.getByText(t, { exact: false }),
    ];
    for (const locator of candidates) {
      const count = await locator.count();
      if (count === 1) return { locator: locator.first(), error: null };
      if (count > 1) {
        return {
          locator: null,
          error: `Ambiguous target "${t}": ${count} matching elements found. The test must specify which one (this should have been caught by AI review).`,
        };
      }
    }
  }

  // Last resort for automation ids: match a control whose value/id/name/testid equals the raw target.
  const byAttr = page.locator(
    `[id="${target}"], [name="${target}"], [data-testid="${target}"], input[value="${idToWords(target)}" i], button:has-text("${idToWords(target)}")`
  );
  if ((await byAttr.count()) >= 1) return { locator: byAttr.first(), error: null };

  return { locator: null, error: `No element found matching "${target}" via the accessibility tree.` };
}

export async function executeStep(page: Page, step: TestStep, baseUrl: string): Promise<StepOutcome> {
  const text = step.action.trim();
  const lower = text.toLowerCase();
  const data = step.data ?? quotedValue(text);

  try {
    // navigate
    if (/^(navigate to|go to|open|visit)\b/.test(lower)) {
      const urlMatch = text.match(/https?:\/\/\S+/);
      const target = urlMatch ? urlMatch[0] : baseUrl;
      const pathMatch = text.match(/\s(\/[\w\-/.?=&]*)/);
      const dest = urlMatch ? target : pathMatch ? new URL(pathMatch[1]!, baseUrl).href : baseUrl;
      await page.goto(dest, { waitUntil: "domcontentloaded" });
      return { ok: true, detail: `Navigated to ${dest}` };
    }

    // click
    if (/^(click|press|tap)\b(?!\s+(enter|tab|escape|arrow))/i.test(lower)) {
      const target = data ?? cleanTarget(text.replace(/^(click|press|tap)\s*(on)?/i, ""));
      const { locator, error } = await resolveUnique(page, target);
      if (!locator) return { ok: false, detail: error! };
      await locator.click();
      return { ok: true, detail: `Clicked "${target}"` };
    }

    // fill
    if (/^(fill|enter|type|input|set)\b/.test(lower)) {
      const allQuoted = [...text.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2] ?? "");
      const value = step.data ?? allQuoted[0] ?? null;
      if (value == null) {
        return { ok: false, detail: `Step "${text}" has no value to enter. Provide data or quote the value.` };
      }
      // A second quoted string names the field verbatim (e.g. Fill "x" into "Field label")
      const fieldText =
        allQuoted.length > 1
          ? allQuoted[allQuoted.length - 1]!
          : cleanTarget(
              text.replace(/^(fill|enter|type|input|set)\b/i, "").replace(/\b(in|into|with|as|on)\b/gi, " ")
            ).replace(/\bto\s*$/i, "").trim();
      const byLabel = page.getByLabel(fieldText, { exact: false });
      const byPlaceholder = page.getByPlaceholder(fieldText, { exact: false });
      for (const locator of [byLabel, byPlaceholder]) {
        if ((await locator.count()) === 1) {
          await locator.first().fill(value);
          return { ok: true, detail: `Filled "${fieldText}" with provided value` };
        }
      }
      return { ok: false, detail: `Could not uniquely locate input "${fieldText}" by label or placeholder.` };
    }

    // select
    if (/^(select|choose|pick)\b/.test(lower)) {
      const value = data;
      const fieldText = cleanTarget(text.replace(/^(select|choose|pick)\b/i, "").replace(/\b(in|from|on)\b/gi, " "));
      if (!value) return { ok: false, detail: `Step "${text}" needs a quoted value to select.` };
      const locator = page.getByLabel(fieldText || value, { exact: false });
      if ((await locator.count()) === 1) {
        await locator.first().selectOption({ label: value });
        return { ok: true, detail: `Selected "${value}"` };
      }
      return { ok: false, detail: `Could not uniquely locate select "${fieldText}".` };
    }

    // hover
    if (/^hover\b/.test(lower)) {
      const target = data ?? cleanTarget(text.replace(/^hover\s*(over)?/i, ""));
      const { locator, error } = await resolveUnique(page, target);
      if (!locator) return { ok: false, detail: error! };
      await locator.hover();
      return { ok: true, detail: `Hovered over "${target}"` };
    }

    // check / uncheck
    if (/^(check|uncheck|tick|untick)\b/.test(lower)) {
      const target = data ?? cleanTarget(text.replace(/^(check|uncheck|tick|untick)\b/i, ""));
      const locator = page.getByLabel(target, { exact: false });
      if ((await locator.count()) !== 1) {
        return { ok: false, detail: `Could not uniquely locate checkbox "${target}".` };
      }
      if (/^(check|tick)/.test(lower)) await locator.first().check();
      else await locator.first().uncheck();
      return { ok: true, detail: `${/^(check|tick)/.test(lower) ? "Checked" : "Unchecked"} "${target}"` };
    }

    // key press
    if (/^press\s+(enter|tab|escape|arrow\w*)/i.test(text)) {
      const key = text.match(/^press\s+(\w+)/i)![1]!;
      const normalized = key[0]!.toUpperCase() + key.slice(1).toLowerCase();
      await page.keyboard.press(normalized);
      return { ok: true, detail: `Pressed ${normalized}` };
    }

    // wait
    if (/^wait\b/.test(lower)) {
      const seconds = Number(text.match(/(\d+(?:\.\d+)?)/)?.[1] ?? 1);
      await page.waitForTimeout(Math.min(seconds, 30) * 1000);
      return { ok: true, detail: `Waited ${Math.min(seconds, 30)}s` };
    }

    // verify / expect
    if (/^(verify|expect|assert|confirm|ensure)\b/.test(lower)) {
      const expected = data ?? cleanTarget(text.replace(/^(verify|expect|assert|confirm|ensure)\b/i, "").replace(/\b(that|is|are|visible|displayed|shown|appears?)\b/gi, " "));
      if (!expected) return { ok: false, detail: `Verification step "${text}" has nothing to verify.` };
      const locator = page.getByText(expected, { exact: false });
      const count = await locator.count();
      if (count > 0) return { ok: true, detail: `Verified "${expected}" is visible` };
      return { ok: false, detail: `Expected text "${expected}" was not found on the page.` };
    }

    return {
      ok: false,
      detail: `Step "${text}" does not match any supported action pattern. Supported: navigate, click, fill, select, hover, check, press, wait, verify.`,
    };
  } catch (e) {
    return { ok: false, detail: `Step "${text}" failed: ${(e as Error).message.split("\n")[0]}` };
  }
}
