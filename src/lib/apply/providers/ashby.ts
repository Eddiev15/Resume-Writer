import {
  disarmSubmitButtons,
  fillCommonProfileFields,
  uploadFiles,
  type FillContext,
  type FillResult,
} from "../common";

/** Ashby forms are often client-rendered on the job page. */
export async function fillAshby(ctx: FillContext): Promise<FillResult> {
  const filled: string[] = [];
  const uploaded: string[] = [];
  const warnings: string[] = [];
  const { page } = ctx;

  const applyBtn = page
    .locator(
      "button:has-text('Apply'), a:has-text('Apply for this Job'), button:has-text('Apply for this job')",
    )
    .first();
  if (await applyBtn.count()) {
    try {
      await applyBtn.click({ timeout: 4000 });
      await new Promise((r) => setTimeout(r, 800));
    } catch {
      // continue
    }
  }

  const form = page.locator("form, [class*='ApplicationForm'], [class*='application']").first();
  await form.waitFor({ state: "visible", timeout: 25000 }).catch(() => {
    warnings.push("Ashby application form not clearly visible — filling best-effort.");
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
