/**
 * The message namespaces the browser needs: those read with useTranslations in client components, and in shared
 * helpers they render. Server components read every message on the server, so the rest never ships, which keeps
 * each page about 10 KB lighter on slow connections. client-namespaces.test.ts fails when a new one is missing.
 */
export const CLIENT_NAMESPACES = [
  'Account',
  'Appeal',
  'Application',
  'Assistant',
  'Common',
  'Dashboard',
  'Demo',
  'Errors',
  'Funding',
  'GitHubSetup',
  'Inbox',
  'Invitation',
  'Milestones',
  'NotificationSettings',
  'Options',
  'OrgVerification',
  'Orgs',
  'Profile',
  'Project',
  'Public',
  'Readiness',
  'Report',
  'Rewards',
  'Roadmap',
  'Showcase',
  'Status',
  'Tasks',
  'TourControls',
  'Wizard',
  'Workspace',
] as const;

/** Only the admin console's client components read these; its layout ships them on top of the rest. */
export const ADMIN_NAMESPACES = ['Admin', 'Jobs', 'Moderation', 'PrivacyQueue', 'Recognition'] as const;

export const pickClientMessages = (all: Record<string, unknown>, extra: readonly string[] = []) =>
  Object.fromEntries([...CLIENT_NAMESPACES, ...extra].filter((k) => k in all).map((k) => [k, all[k]]));
