import {
  disarmSubmitButtons,
  fillCommonProfileFields,
  uploadFiles,
  type FillContext,
  type FillResult,
} from "../common";

/** Lever apply pages live at …/apply. */
export async function fillLever(ctx: FillContext): Promise<FillResult> {
  const filled: string[] = [];
  const uploaded: string[] = [];
  const warnings: string[] = [];
  const { page } = ctx;

  const form = page.locator("form, .application-form, #application-form").first();
  await form.waitFor({ state: "visible", timeout: 20000 }).catch(() => {
    warnings.push("Lever application form not clearly visible — filling best-effort.");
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
