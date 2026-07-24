import { z } from "zod";

export const FIT_PERCENT_THRESHOLD = 80;

export const ProfileSchema = z.object({
  fullName: z.string(),
  email: z.string(),
  phone: z.string().optional().default(""),
  location: z.string().optional().default(""),
  links: z
    .array(z.object({ label: z.string(), url: z.string() }))
    .default([]),
  targetRoles: z.array(z.string()).default([]),
  education: z
    .array(
      z.object({
        id: z.string(),
        school: z.string(),
        degree: z.string(),
        field: z.string().optional().default(""),
        start: z.string().optional().default(""),
        end: z.string().optional().default(""),
        details: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  certifications: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        issuer: z.string().optional().default(""),
        year: z.string().optional().default(""),
      }),
    )
    .default([]),
});

export type Profile = z.infer<typeof ProfileSchema>;

export const RoleSchema = z.object({
  id: z.string(),
  company: z.string(),
  title: z.string(),
  location: z.string().optional().default(""),
  start: z.string(),
  end: z.string(),
  summary: z.string().optional().default(""),
  companyDescription: z.string().optional().default(""),
});

export type Role = z.infer<typeof RoleSchema>;

export const BulletAssetSchema = z.object({
  id: z.string(),
  roleId: z.string(),
  text: z.string(),
  themes: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
  metrics: z.array(z.string()).default([]),
  source: z.string().optional().default(""),
  frozen: z.boolean().default(true),
});

export type BulletAsset = z.infer<typeof BulletAssetSchema>;

export const SummaryAssetSchema = z.object({
  id: z.string(),
  text: z.string(),
  themes: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
  frozen: z.boolean().default(true),
});

export type SummaryAsset = z.infer<typeof SummaryAssetSchema>;

export const SkillGroupSchema = z.object({
  id: z.string(),
  label: z.string(),
  items: z.array(z.string()),
  themes: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
});

export type SkillGroup = z.infer<typeof SkillGroupSchema>;

export const CoverLetterBlockSchema = z.object({
  id: z.string(),
  kind: z.enum(["opener", "proof", "closer"]),
  text: z.string(),
  themes: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
  frozen: z.boolean().default(true),
});

export type CoverLetterBlock = z.infer<typeof CoverLetterBlockSchema>;

export const JobSignalsSchema = z.object({
  title: z.string().default(""),
  company: z.string().default(""),
  themes: z.array(z.string()).default([]),
  requiredSkills: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
  seniority: z.string().default(""),
  summary: z.string().default(""),
});

export type JobSignals = z.infer<typeof JobSignalsSchema>;

export const JobProfileSchema = JobSignalsSchema.extend({
  mustHaves: z.array(z.string()).default([]),
  niceToHaves: z.array(z.string()).default([]),
  targetNarrative: z.string().default(""),
});

export type JobProfile = z.infer<typeof JobProfileSchema>;

export const ComponentOriginSchema = z.enum(["library", "authored"]);
export type ComponentOrigin = z.infer<typeof ComponentOriginSchema>;

export const AlternateBulletSchema = z.object({
  bulletId: z.string(),
  text: z.string(),
  fitScore: z.number(),
  fitPercent: z.number().min(0).max(100).default(0),
  whyNotChosen: z.string().optional().default(""),
});

export const SelectedBulletSchema = z.object({
  bulletId: z.string(),
  roleId: z.string(),
  text: z.string(),
  /** Chess skill label shown before the bullet sentence (e.g. "Pipeline Reliability"). */
  label: z.string().default(""),
  whyChosen: z.string(),
  whyNotOthers: z.string().default(""),
  fitScore: z.number(),
  fitPercent: z.number().min(0).max(100).default(0),
  origin: ComponentOriginSchema.default("library"),
  approved: z.boolean().default(false),
  alternates: z.array(AlternateBulletSchema),
  locked: z.boolean().default(false),
  overridden: z.boolean().default(false),
});

export type SelectedBullet = z.infer<typeof SelectedBulletSchema>;

export const AlternateBlockSchema = z.object({
  blockId: z.string(),
  text: z.string(),
  fitScore: z.number(),
  fitPercent: z.number().min(0).max(100).default(0),
});

export const SkillStatementSchema = z.object({
  n: z.number().int().min(1).max(5),
  label: z.string(),
  statement: z.string(),
});

export type SkillStatement = z.infer<typeof SkillStatementSchema>;

export const SelectedBlockSchema = z.object({
  blockId: z.string(),
  kind: z.enum(["opener", "proof", "closer", "summary", "skills"]),
  text: z.string(),
  /** Chess mission line 1: "{Target Role} | {hook}" */
  missionLine1: z.string().optional(),
  /** Chess mission line 2: action + mission + outcome + company */
  missionLine2: z.string().optional(),
  whyChosen: z.string(),
  whyNotOthers: z.string().default(""),
  fitScore: z.number(),
  fitPercent: z.number().min(0).max(100).default(0),
  origin: ComponentOriginSchema.default("library"),
  approved: z.boolean().default(false),
  alternates: z.array(AlternateBlockSchema),
  locked: z.boolean().default(false),
  overridden: z.boolean().default(false),
  skillItems: z.array(z.string()).optional(),
  /** Chess Bishop: exactly 5 numbered skill statements when composed. */
  skillStatements: z.array(SkillStatementSchema).optional(),
});

export type SelectedBlock = z.infer<typeof SelectedBlockSchema>;

export const DraftRoleSchema = z.object({
  roleId: z.string(),
  company: z.string(),
  title: z.string(),
  location: z.string().default(""),
  start: z.string(),
  end: z.string(),
  /** 170-200 char company/practice description (italic under header). */
  companyDescription: z.string().default(""),
  /** 170-200 char role summary; may begin "I was responsible for…". */
  roleSummary: z.string().default(""),
  bullets: z.array(SelectedBulletSchema),
});

export const AgentStepSchema = z.object({
  id: z.string(),
  label: z.string(),
  status: z.enum(["pending", "running", "done", "skipped", "error"]),
  detail: z.string().optional().default(""),
  at: z.string().optional(),
});

export type AgentStep = z.infer<typeof AgentStepSchema>;

export const AgentTraceSchema = z.object({
  steps: z.array(AgentStepSchema).default([]),
  jobProfile: JobProfileSchema.optional(),
  layoutSource: z.string().optional(),
  layoutApplied: z.boolean().default(false),
  gapsFilled: z.array(z.string()).default([]),
  selfReviewNotes: z.array(z.string()).default([]),
  qaNotes: z.array(z.string()).default([]),
  qaAttempts: z.number().int().nonnegative().default(0),
  flags: z.array(z.string()).default([]),
});

export type AgentTrace = z.infer<typeof AgentTraceSchema>;

export const ApplicationDraftSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  sourceUrl: z.string().optional(),
  intakeMethod: z.enum(["paste", "fetch", "browser"]).default("paste"),
  company: z.string().default(""),
  roleTitle: z.string().default(""),
  notes: z.string().default(""),
  postingText: z.string(),
  signals: JobSignalsSchema,
  summary: SelectedBlockSchema,
  skills: SelectedBlockSchema,
  experience: z.array(DraftRoleSchema),
  coverLetter: z.object({
    opener: SelectedBlockSchema,
    proof: z.array(SelectedBlockSchema),
    closer: SelectedBlockSchema,
  }),
  agentTrace: AgentTraceSchema.optional(),
  approved: z.boolean().default(false),
});

export type ApplicationDraft = z.infer<typeof ApplicationDraftSchema>;

export type IntakeResult = {
  text: string;
  title: string;
  company: string;
  method: "fetch" | "browser";
  sourceUrl: string;
  warning?: string;
};
