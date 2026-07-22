import {
  disarmSubmitButtons,
  fillCommonProfileFields,
  uploadFiles,
  type FillContext,
  type FillResult,
} from "../common";

/** Greenhouse job boards typically embed #application_form on the posting page. */
export async function fillGreenhouse(ctx: FillContext): Promise<FillResult> {
  const filled: string[] = [];
  const uploaded: string[] = [];
  const warnings: string[] = [];
  const { page } = ctx;

  // Scroll to application / click Apply if needed
  const applyBtn = page
    .locator(
      "a:has-text('Apply'), button:has-text('Apply'), a:has-text('Submit application')",
    )
    .first();
  if (await applyBtn.count()) {
    try {
      await applyBtn.click({ timeout: 3000 });
    } catch {
      // form may already be visible
    }
  }

  const form = page.locator("#application_form, form#application, form").first();
  await form.waitFor({ state: "visible", timeout: 20000 }).catch(() => {
    warnings.push("Greenhouse application form not clearly visible — filling best-effort.");
  });

  await fillCommonProfileFields(ctx, filled, warnings);
  await uploadFiles(
    page,
    ctx.resumePdfPath,
    ctx.coverPdfPath,
    uploaded,
    warnings,
  );
  await disarmSubmitButtons(page);

  return { filled, uploaded, warnings };
}
