import { readFile } from "fs/promises";
import {
  buildOverrideCss,
  loadActiveLayout,
  loadLayoutOverrideCss,
  loadResumeTemplate,
  type LayoutSpec,
} from "./agent/layout";
import { loadProfile } from "./profile";
import { templatesPath } from "./paths";
import type { ApplicationDraft, Profile } from "./types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatMonth(value: string): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}$/.test(value)) {
    const [y, m] = value.split("-");
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    return `${months[Number(m) - 1]} ${y}`;
  }
  return value;
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? "");
}

async function loadFallbackTemplate(name: string): Promise<string> {
  return readFile(templatesPath(name), "utf8");
}

async function loadStyles(layout: LayoutSpec | null): Promise<string> {
  if (layout) {
    // Always rebuild from tokens so font remaps / spacing fixes apply without re-capture.
    return buildOverrideCss({ ...layout, overrideCss: "" });
  }
  const overrides = await loadLayoutOverrideCss();
  if (overrides.trim()) return overrides;
  return readFile(templatesPath("styles.css"), "utf8");
}

function contactLine(profile: Profile): string {
  const parts = [
    profile.email,
    profile.phone,
    profile.location,
    ...profile.links.map((l) => `${l.label}: ${l.url}`),
  ].filter(Boolean);
  return parts.map(escapeHtml).join(" · ");
}

function renderSkillsHtml(draft: ApplicationDraft): string {
  const items =
    draft.skills.skillItems && draft.skills.skillItems.length > 0
      ? draft.skills.skillItems
      : draft.skills.text
          .split(/\n|·|,/)
          .map((s) => s.replace(/^[^:]+:\s*/, "").trim())
          .filter(Boolean);

  if (items.length === 0) {
    return `<p class="skills-line">${escapeHtml(draft.skills.text)}</p>`;
  }

  return `<ul class="skills">
${items.map((item) => `  <li>${escapeHtml(item)}</li>`).join("\n")}
</ul>`;
}

function renderExperienceHtml(draft: ApplicationDraft): string {
  return draft.experience
    .filter((role) => role.bullets.length > 0)
    .map((role) => {
      const bullets = role.bullets
        .map((b) => `<li>${escapeHtml(b.text)}</li>`)
        .join("\n");
      const loc = role.location ? ` · ${escapeHtml(role.location)}` : "";
      return `<section class="role job">
  <div class="role-header job-header">
    <div>
      <h3 class="job-title">${escapeHtml(role.title)}</h3>
      <p class="company">${escapeHtml(role.company)}${loc}</p>
    </div>
    <p class="dates job-meta">${escapeHtml(formatMonth(role.start))} – ${escapeHtml(formatMonth(role.end))}</p>
  </div>
  <ul class="bullets">
    ${bullets}
  </ul>
</section>`;
    })
    .join("\n");
}

function renderEducationItems(profile: Profile): string {
  return profile.education
    .map((edu) => {
      const field = edu.field ? `, ${escapeHtml(edu.field)}` : "";
      const years =
        edu.start || edu.end
          ? `<span class="dates job-meta">${escapeHtml(edu.start)}${
              edu.end ? ` – ${escapeHtml(edu.end)}` : ""
            }</span>`
          : "";
      const details = edu.details.length
        ? `<p class="muted">${escapeHtml(edu.details.join(" · "))}</p>`
        : "";
      return `<div class="edu-item role job">
  <div class="role-header job-header">
    <div>
      <h3>${escapeHtml(edu.school)}</h3>
      <p class="company">${escapeHtml(edu.degree)}${field}</p>
    </div>
    ${years}
  </div>
  ${details}
</div>`;
    })
    .join("\n");
}

function renderEducationHtml(profile: Profile, bare: boolean): string {
  if (!profile.education.length) return "";
  const items = renderEducationItems(profile);
  if (bare) return items;
  return `<section class="block">
  <h2>Education</h2>
  ${items}
</section>`;
}

function renderCertsHtml(profile: Profile, bare: boolean): string {
  if (!profile.certifications.length) return "";
  const items = profile.certifications
    .map((c) => {
      const meta = [c.issuer, c.year].filter(Boolean).join(", ");
      return `<li><strong>${escapeHtml(c.name)}</strong>${
        meta ? ` — ${escapeHtml(meta)}` : ""
      }</li>`;
    })
    .join("\n");
  if (bare) return `<ul class="certs">${items}</ul>`;
  return `<section class="block">
  <h2>Certifications</h2>
  <ul class="certs">${items}</ul>
</section>`;
}

function templateHasSectionHeading(
  template: string,
  heading: string,
  placeholder: string,
): boolean {
  const re = new RegExp(
    `<h2[^>]*>\\s*${heading}\\s*<\\/h2>[\\s\\S]{0,160}${placeholder.replace(/[{}]/g, "\\$&")}`,
    "i",
  );
  return re.test(template);
}

function orderSections(
  template: string,
  order: string[] | undefined,
): string {
  if (!order?.length) return template;
  // Template already encodes order from Claude; no rewrite needed when placeholders are inline.
  return template;
}

export async function renderResumeHtml(
  draft: ApplicationDraft,
  profile?: Profile,
): Promise<string> {
  const [capturedTemplate, layout, loadedProfile] = await Promise.all([
    loadResumeTemplate(),
    loadActiveLayout(),
    profile ? Promise.resolve(profile) : loadProfile(),
  ]);

  const template = orderSections(
    capturedTemplate || (await loadFallbackTemplate("resume.html")),
    layout?.sectionOrder,
  );
  const styles = await loadStyles(layout);
  const educationBare = templateHasSectionHeading(
    template,
    "Education",
    "{{educationHtml}}",
  );
  const certsBare = templateHasSectionHeading(
    template,
    "Certifications",
    "{{certificationsHtml}}",
  );
  const summaryAlreadyWrapped = /<p[^>]*>\s*\{\{summary\}\}\s*<\/p>/i.test(
    template,
  );

  return fill(template, {
    styles,
    fullName: escapeHtml(loadedProfile.fullName),
    contactLine: contactLine(loadedProfile),
    summary: summaryAlreadyWrapped
      ? escapeHtml(draft.summary.text)
      : `<p class="summary">${escapeHtml(draft.summary.text)}</p>`,
    skillsHtml: renderSkillsHtml(draft),
    experienceHtml: renderExperienceHtml(draft),
    educationHtml: renderEducationHtml(loadedProfile, educationBare),
    certificationsHtml: renderCertsHtml(loadedProfile, certsBare),
    company: escapeHtml(draft.company),
    roleTitle: escapeHtml(draft.roleTitle),
  });
}

export async function renderCoverLetterHtml(
  draft: ApplicationDraft,
  profile?: Profile,
): Promise<string> {
  const [template, layout, loadedProfile] = await Promise.all([
    loadFallbackTemplate("cover-letter.html"),
    loadActiveLayout(),
    profile ? Promise.resolve(profile) : loadProfile(),
  ]);
  const styles = await loadStyles(layout);

  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const paragraphs = [
    draft.coverLetter.opener.text,
    ...draft.coverLetter.proof.map((p) => p.text),
    draft.coverLetter.closer.text,
  ]
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join("\n");

  return fill(template, {
    styles,
    fullName: escapeHtml(loadedProfile.fullName),
    contactLine: contactLine(loadedProfile),
    date: escapeHtml(today),
    company: escapeHtml(draft.company || "Hiring Team"),
    roleTitle: escapeHtml(draft.roleTitle || "the open role"),
    bodyHtml: paragraphs,
  });
}
