import type { Page } from "playwright";
import type { Profile } from "../types";
import type { ApplicationDraft } from "../types";

export type FillContext = {
  page: Page;
  profile: Profile;
  draft: ApplicationDraft;
  resumePdfPath: string;
  coverPdfPath: string;
};

export type FillResult = {
  filled: string[];
  uploaded: string[];
  warnings: string[];
};

export function coverLetterText(draft: ApplicationDraft): string {
  return [
    draft.coverLetter.opener.text,
    ...draft.coverLetter.proof.map((p) => p.text),
    draft.coverLetter.closer.text,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function splitName(fullName: string): { first: string; last: string } {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0]!, last: "" };
  return { first: parts[0]!, last: parts.slice(1).join(" ") };
}

export function linkByLabel(profile: Profile, re: RegExp): string {
  const hit = profile.links.find((l) => re.test(l.label) || re.test(l.url));
  return hit?.url ?? "";
}

/** Never click submit; soft-disable matching buttons so automation cannot fire them. */
export async function disarmSubmitButtons(page: Page): Promise<void> {
  await page.evaluate(() => {
    const re = /submit|apply now|send application|send appl/i;
    const nodes = Array.from(
      document.querySelectorAll("button, input[type='submit'], a[role='button']"),
    );
    for (const el of nodes) {
      const text = `${(el as HTMLElement).innerText || ""} ${
        (el as HTMLInputElement).value || ""
      } ${(el as HTMLElement).getAttribute("aria-label") || ""}`;
      if (re.test(text)) {
        (el as HTMLElement).setAttribute("data-resume-tailor-disarmed", "1");
        (el as HTMLButtonElement).disabled = true;
        (el as HTMLElement).style.outline = "2px dashed #b45309";
        (el as HTMLElement).title =
          "Disarmed by Resume Tailor — review the form, then enable/submit yourself if needed.";
      }
    }
  });
}

export async function fillByLabel(
  page: Page,
  labelPatterns: RegExp[],
  value: string,
  filled: string[],
  label: string,
): Promise<boolean> {
  if (!value.trim()) return false;

  for (const pattern of labelPatterns) {
    // Prefer accessible label association
    const byLabel = page.getByLabel(pattern).first();
    const n = await byLabel.count().catch(() => 0);
    if (n > 0) {
      try {
        await byLabel.fill(value, { timeout: 2500 });
        filled.push(label);
        return true;
      } catch {
        // try next
      }
    }
  }

  // Fallback: scan inputs by placeholder / name / id
  const inputs = page.locator(
    "input:not([type='hidden']):not([type='file']):not([type='checkbox']):not([type='radio']), textarea",
  );
  const count = await inputs.count();
  for (let i = 0; i < count; i++) {
    const input = inputs.nth(i);
    const meta = await input.evaluate((el) => {
      const id = el.id;
      let labelText = "";
      if (id) {
        const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        labelText = lab?.textContent || "";
      }
      const parentLabel = el.closest("label")?.textContent || "";
      return {
        placeholder: (el as HTMLInputElement).placeholder || "",
        name: (el as HTMLInputElement).name || "",
        id,
        aria: el.getAttribute("aria-label") || "",
        labelText: `${labelText} ${parentLabel}`,
      };
    });
    const hay = `${meta.placeholder} ${meta.name} ${meta.id} ${meta.aria} ${meta.labelText}`;
    if (labelPatterns.some((p) => p.test(hay))) {
      try {
        await input.fill(value, { timeout: 2000 });
        filled.push(label);
        return true;
      } catch {
        // continue
      }
    }
  }
  return false;
}

export async function uploadFiles(
  page: Page,
  resumePdfPath: string,
  coverPdfPath: string,
  uploaded: string[],
  warnings: string[],
): Promise<void> {
  const fileInputs = page.locator("input[type='file']");
  const count = await fileInputs.count();
  if (count === 0) {
    warnings.push("No file upload inputs found — attach PDFs manually.");
    return;
  }

  let resumeDone = false;
  let coverDone = false;

  for (let i = 0; i < count; i++) {
    const input = fileInputs.nth(i);
    const meta = await input.evaluate((el) => {
      const id = el.id;
      let labelText = "";
      if (id) {
        const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        labelText = lab?.textContent || "";
      }
      return {
        name: (el as HTMLInputElement).name || "",
        id,
        aria: el.getAttribute("aria-label") || "",
        labelText,
        multiple: (el as HTMLInputElement).multiple,
      };
    });
    const hay = `${meta.name} ${meta.id} ${meta.aria} ${meta.labelText}`.toLowerCase();

    try {
      if (!coverDone && /cover/.test(hay)) {
        await input.setInputFiles(coverPdfPath);
        uploaded.push("cover-letter.pdf");
        coverDone = true;
        continue;
      }
      if (!resumeDone && (/resume|cv|curriculum/.test(hay) || i === 0)) {
        await input.setInputFiles(resumePdfPath);
        uploaded.push("resume.pdf");
        resumeDone = true;
        continue;
      }
      if (meta.multiple && resumeDone && !coverDone) {
        await input.setInputFiles([resumePdfPath, coverPdfPath]);
        uploaded.push("resume.pdf", "cover-letter.pdf");
        resumeDone = true;
        coverDone = true;
      }
    } catch (err) {
      warnings.push(
        `File upload failed on input ${i}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  if (!resumeDone) warnings.push("Could not attach resume.pdf automatically.");
  if (!coverDone) {
    warnings.push(
      "Could not attach cover-letter.pdf automatically — upload it manually if the form has a field.",
    );
  }
}

export async function fillCommonProfileFields(
  ctx: FillContext,
  filled: string[],
  warnings: string[],
): Promise<void> {
  const { page, profile, draft } = ctx;
  const { first, last } = splitName(profile.fullName);

  const attempts: Array<[string, RegExp[], string]> = [
    ["first name", [/first\s*name/i, /^first$/i, /given\s*name/i], first],
    ["last name", [/last\s*name/i, /^last$/i, /family\s*name/i, /surname/i], last],
    ["full name", [/full\s*name/i, /^name$/i, /your\s*name/i], profile.fullName],
    ["email", [/e-?mail/i], profile.email],
    ["phone", [/phone/i, /mobile/i, /tel/i], profile.phone || ""],
    ["location", [/location/i, /city/i, /address/i], profile.location || ""],
    [
      "linkedin",
      [/linkedin/i],
      linkByLabel(profile, /linkedin/i),
    ],
    [
      "github",
      [/github/i],
      linkByLabel(profile, /github/i),
    ],
    [
      "portfolio / website",
      [/portfolio/i, /website/i, /personal\s*site/i, /homepage/i],
      linkByLabel(profile, /portfolio|website|site/i),
    ],
  ];

  for (const [label, patterns, value] of attempts) {
    const ok = await fillByLabel(page, patterns, value, filled, label);
    if (!ok && value) {
      // only warn for core fields
      if (/name|email|phone/i.test(label)) {
        warnings.push(`Could not fill “${label}” — complete manually.`);
      }
    }
  }

  const cover = coverLetterText(draft);
  if (cover) {
    const ok = await fillByLabel(
      page,
      [/cover\s*letter/i, /additional\s*info/i, /message/i, /comments/i],
      cover,
      filled,
      "cover letter text",
    );
    if (!ok) {
      warnings.push(
        "No cover-letter textarea found — paste from Export if the form asks for one.",
      );
    }
  }

  warnings.push(
    "EEO / work authorization / custom screening questions were left blank for you to answer.",
  );
}
