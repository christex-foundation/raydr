import { z } from 'zod';

export const PROJECT_CATEGORIES = [
  'OPEN_SOFTWARE',
  'OPEN_CONTENT',
  'OPEN_DATA',
  'OPEN_AI_MODEL',
  'CLOSED_PRODUCT',
  'NOT_BUILT',
] as const;
export const ProjectCategoryEnum = z.enum(PROJECT_CATEGORIES);
/** Closed products and ideas have no open license to check (#180). Whether the DPG Standard applies is `dpgIntent`. */
export const isOpenCategory = (category: string | null | undefined) =>
  category !== 'CLOSED_PRODUCT' && category !== 'NOT_BUILT';
export const ProjectMaturityEnum = z.enum(['IDEA', 'PROTOTYPE', 'PILOT', 'PRODUCTION', 'SCALING']);
export const ProjectStateEnum = z.enum([
  'DRAFT',
  'SUBMITTED',
  'SCREENING',
  'UNDER_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
  'ARCHIVED',
]);
/** http(s) only: a `javascript:` URL must never reach an href. */
const url = z.url({ protocol: /^https?$/ }).max(500);

export const ProjectCreateBody = z.object({
  name: z.string().trim().min(2).max(120),
  ownerOrgId: z.uuid().optional(),
});
export const ProjectUpdateBody = z
  .object({
    revision: z.number().int().nonnegative(),
    name: z.string().trim().min(2).max(120),
    summary: z.string().trim().max(500).nullable(),
    problem: z.string().trim().max(4000).nullable(),
    intendedUsers: z.string().trim().max(2000).nullable(),
    category: ProjectCategoryEnum.nullable(),
    maturity: ProjectMaturityEnum.nullable(),
    license: z.string().trim().max(100).nullable(),
    dpgIntent: z.boolean().nullable(),
    links: z.object({ website: url, docs: url, demo: url, source: url }).partial().strict(),
    contactPreferences: z.object({ email: z.boolean(), githubIssues: z.boolean() }).partial().strict(),
    visibility: z.enum(['PUBLIC', 'UNLISTED']),
    sdgs: z
      .array(
        z.object({
          sdgId: z.number().int().min(1).max(17),
          rationale: z.string().max(1000).nullable().optional(),
        }),
      )
      .max(5),
  })
  .partial()
  .required({ revision: true })
  .strict();
export const DpgIntentBody = z.object({ intent: z.boolean() }).strict();
export const SupportKindEnum = z.enum(['FUNDING', 'MAINTAINERS', 'DESIGN', 'TRANSLATION', 'OTHER']);
export type SupportKind = z.infer<typeof SupportKindEnum>;
/** What help a project needs (#93). No kinds means it is not asking; the note goes with it. */
export const SupportBody = z
  .object({
    kinds: z.array(SupportKindEnum).max(5),
    note: z.string().trim().max(280).nullish(),
  })
  .strict();
export const AttestationBody = z.object({ textVersion: z.string().min(1).max(40) });
export const ProjectInviteBody = z.object({
  email: z.email().max(254),
  role: z.enum(['MAINTAINER', 'COLLABORATOR']),
});
export const ProjectMemberParams = z.object({ id: z.uuid(), userId: z.uuid() });
export const ProjectRoleBody = z.object({ role: z.enum(['OWNER', 'MAINTAINER', 'COLLABORATOR']) });
export const DecisionBody = z.object({
  decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_CHANGES', 'ESCALATE']),
  rationale: z.string().trim().max(4000).optional(),
});
export const AdmissionQueueQuery = z.object({
  state: z
    .array(ProjectStateEnum)
    .or(ProjectStateEnum.transform((s) => [s]))
    .optional(),
  harmOnly: z.stringbool().optional(),
  olderThanDays: z.coerce.number().int().min(0).max(365).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export const ModerationBody = z.object({
  to: z.enum(['SUSPENDED', 'APPROVED', 'ARCHIVED']),
  reason: z.string().trim().min(10).max(2000),
});

export const GitHubInstallCompleteBody = z.object({
  state: z.string().min(10).max(2000),
  code: z.string().min(1).max(200),
  installationId: z.coerce.number().int().positive(),
});
export const LinkRepositoriesBody = z.object({
  linkToken: z.string().min(10).max(4000),
  repoIds: z.array(z.number().int().positive()).min(1).max(20),
  primaryRepoId: z.number().int().positive().optional(),
});
export const RepositoryParams = z.object({ id: z.uuid(), repositoryId: z.uuid() });

export const RunParams = z.object({ id: z.uuid(), runId: z.uuid() });
export const AnswerParams = z.object({ id: z.uuid(), questionId: z.string().regex(/^[a-z0-9_.]{1,80}$/) });
export const AnswerBody = z.object({
  value: z.union([z.string().max(10_000), z.boolean(), z.array(z.string().max(2000)).max(50)]),
});
export const OverrideBody = z.object({
  status: z.enum(['NOT_MET', 'PARTIAL', 'MET', 'HUMAN_VERIFICATION_REQUIRED']),
  rationale: z.string().trim().min(10).max(4000),
  evidenceIds: z.array(z.uuid()).min(1).max(20),
});

export const PublicProjectsQuery = z.object({
  q: z.string().max(200).optional(),
  sdg: z.coerce.number().int().min(1).max(17).optional(),
  category: ProjectCategoryEnum.optional(),
  readinessMin: z.coerce.number().int().min(0).max(100).optional(),
  readinessMax: z.coerce.number().int().min(0).max(100).optional(),
  sort: z.enum(['recent', 'readiness', 'active']).optional(),
  /** Asking for help (#95): any kind, or one kind. */
  support: z.union([z.literal('ANY'), SupportKindEnum]).optional(),
  page: z.coerce.number().int().min(1).max(500).optional(),
});
export const SlugParams = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,140}$/) });
export const ProjectInvitationParams = z.object({ id: z.uuid(), invitationId: z.uuid() });

// ---- showcase media ----
export const MediaKindEnum = z.enum(['DESKTOP', 'MOBILE', 'PHOTO']);
export const ProjectMediaParams = z.object({ id: z.uuid(), mediaId: z.uuid() });
export const ProjectMediaPatchBody = z
  .object({
    kind: MediaKindEnum.optional(),
    caption: z.string().max(200).optional(),
    position: z.number().int().min(0).max(100).optional(),
  })
  .strict();
export const DemoVideoBody = z.object({ url: z.string().max(500).nullable() }).strict();
