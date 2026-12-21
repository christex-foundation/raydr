import { z } from 'zod';

const Slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
const ContributionTypeEnum = z.enum([
  'CODE',
  'DOCS',
  'DESIGN',
  'TRANSLATION',
  'RESEARCH',
  'COMMUNITY',
  'OTHER',
]);
const HttpsUrl = z.url({ protocol: /^https$/ }).max(500);

export const HandleParams = z.object({ handle: z.string().min(1).max(40) });
export const ContributorProfileBody = z.object({
  handle: z.string().trim().toLowerCase().min(3).max(30),
  headline: z.string().trim().max(160).nullable().optional(),
  skills: z.array(Slug).max(20).optional(),
  interests: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  sdgInterests: z.array(z.number().int().min(1).max(17)).max(17).optional(),
  experience: z.enum(['NEW', 'SOME', 'EXPERIENCED']).nullable().optional(),
  availabilityHours: z.number().int().min(0).max(80).nullable().optional(),
  portfolioLinks: z
    .array(z.object({ label: z.string().trim().min(1).max(60), url: HttpsUrl }))
    .max(10)
    .optional(),
  publicFields: z
    .array(
      z.enum([
        'name',
        'about',
        'headline',
        'skills',
        'interests',
        'sdgInterests',
        'portfolioLinks',
        'projects',
      ]),
    )
    .optional(),
  publicAttribution: z.boolean().optional(),
});
export const SkillBody = z.object({
  slug: Slug,
  name: z.string().trim().min(1).max(60),
  category: z.string().trim().max(40).optional(),
});
export const OpenTasksQuery = z.object({
  skill: Slug.optional(),
  sdg: z.coerce.number().int().min(1).max(17).optional(),
  indicator: z
    .string()
    .regex(/^(\d|9[abc])$/)
    .optional(),
  project: z.string().max(80).optional(),
  /** Task size bands over complexity 1–5: small 1–2, medium 3, large 4–5. */
  size: z.enum(['small', 'medium', 'large']).optional(),
  /** Contribution type: a skill category, e.g. engineering, documentation, design. */
  type: Slug.optional(),
});
export const AssignmentRequestBody = z.object({ message: z.string().trim().max(1000).optional() });
export const AssignmentDecisionBody = z.object({ approve: z.boolean() });
export const ExtensionRequestBody = z.object({
  weeks: z.union([z.literal(1), z.literal(2), z.literal(4)]),
  note: z.string().trim().min(3).max(500),
});
export const SubmissionBody = z.object({
  url: HttpsUrl.optional(),
  note: z.string().trim().max(2000).optional(),
});
export const AcceptWorkBody = z.object({
  type: ContributionTypeEnum.optional(),
  note: z.string().trim().max(2000).optional(),
});
export const CorrectionBody = z.object({
  reason: z.string().trim().min(10).max(2000),
  proposal: z.discriminatedUnion('action', [
    z.object({ action: z.enum(['revoke', 'restore', 'hide', 'show']) }),
    z.object({ action: z.literal('change_type'), type: ContributionTypeEnum }),
  ]),
});
export const CorrectionDecisionBody = z.object({
  approve: z.boolean(),
  note: z.string().trim().min(3).max(2000),
});

export const NotificationsQuery = z.object({ before: z.coerce.date().optional() });
export const MarkReadBody = z.union([
  z.object({ ids: z.array(z.uuid()).min(1).max(200) }),
  z.object({ all: z.literal(true) }),
]);
export const NotificationPreferenceBody = z.object({
  type: z.string().max(60),
  inApp: z.boolean().optional(),
  email: z.enum(['IMMEDIATE', 'DAILY', 'WEEKLY', 'NEVER']).optional(),
});
export const TokenQuery = z.object({ token: z.string().min(10).max(2000) });
export const EmailEventBody = z.object({
  type: z.enum(['bounce', 'complaint']),
  email: z.email().max(320),
  messageId: z.string().max(300).optional(),
});

export const ReportBody = z.object({
  targetType: z.enum(['PROJECT', 'CONTRIBUTOR', 'COMMENT', 'TASK']),
  /** The project's slug, the contributor's handle, or the comment's or task's id (shown on the page). */
  targetId: z.string().trim().min(1).max(80),
  reason: z.enum(['spam', 'harassment', 'misleading', 'illegal', 'privacy', 'other']),
  details: z.string().trim().max(2000).optional(),
});
/** An update from a project's team, shown on its public page. */
export const ProjectUpdatePostBody = z.object({
  /** The project's slug. */
  project: z.string().trim().min(1).max(80),
  title: z.string().trim().min(3).max(120),
  body: z.string().trim().min(2).max(2000),
});
/** A comment on a public project page. */
export const CommentBody = z.object({
  /** The project's slug. */
  project: z.string().trim().min(1).max(80),
  body: z.string().trim().min(2).max(2000),
});
export const ReportDecisionBody = z.object({ act: z.boolean(), reason: z.string().trim().min(10).max(2000) });
export const AppealBody = z.object({ text: z.string().trim().min(20).max(4000) });
export const AppealDecisionBody = z.object({
  reverse: z.boolean(),
  note: z.string().trim().min(10).max(2000),
});
