// Shared by the tour renderer and server actions. Copy keys are relative to each tour's next-intl namespace.
export type GuidedTourStep = {
  target: string;
  copy: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
};

export const workspaceSteps: readonly GuidedTourStep[] = [
  { target: '[data-workspace-tour="projects"]', copy: 'projects', side: 'bottom' },
  { target: '[data-workspace-tour="organizations"]', copy: 'organizations', side: 'bottom' },
  // Only one navigation control is visible at each breakpoint.
  { target: 'aside [data-workspace-tour="profile"]', copy: 'profile', side: 'right' },
  { target: '#workspace-menu', copy: 'mobileProfile', side: 'bottom' },
  { target: '[data-workspace-tour="funding"]', copy: 'funding', side: 'top' },
];

export const projectSteps: Record<string, readonly GuidedTourStep[]> = {
  first: [
    { target: '[data-project-tour="navigation"]', copy: 'first.tabs', side: 'bottom' },
    { target: '[data-project-tour="setup-progress"]', copy: 'first.readiness', side: 'bottom' },
    { target: '[data-project-tour="setup-start"]', copy: 'first.start', side: 'bottom' },
  ],
  overview: [
    { target: '[data-project-tour="navigation"]', copy: 'tabs.overview.navigation', side: 'bottom' },
    {
      target: '[data-project-tour="overview-summary"]',
      copy: 'tabs.overview.readiness',
      side: 'bottom',
    },
    { target: '[data-project-tour="overview-indicators"]', copy: 'tabs.overview.indicators', side: 'top' },
    { target: '[data-project-tour="overview-next"]', copy: 'tabs.overview.next', side: 'left' },
  ],
  roadmap: [
    { target: '[data-project-tour="navigation"]', copy: 'tabs.roadmap.navigation', side: 'bottom' },
    { target: '[data-project-tour="roadmap-intro"]', copy: 'tabs.roadmap.intro', side: 'bottom' },
    { target: '[data-project-tour="roadmap-stages"]', copy: 'tabs.roadmap.stages', side: 'bottom' },
    { target: '[data-project-tour="roadmap-milestones"]', copy: 'tabs.roadmap.milestones', side: 'top' },
    { target: '[data-project-tour="roadmap-tasks"]', copy: 'tabs.roadmap.tasks', side: 'top' },
  ],
  application: [
    { target: '[data-project-tour="navigation"]', copy: 'tabs.application.navigation', side: 'bottom' },
    {
      target: '[data-project-tour="application-checklist"]',
      copy: 'tabs.application.checklist',
      side: 'left',
    },
    { target: '[data-project-tour="application-answers"]', copy: 'tabs.application.answers', side: 'top' },
  ],
  showcase: [
    { target: '[data-project-tour="navigation"]', copy: 'tabs.showcase.navigation', side: 'bottom' },
    { target: '[data-project-tour="showcase-intro"]', copy: 'tabs.showcase.intro', side: 'bottom' },
    { target: '[data-project-tour="showcase-upload"]', copy: 'tabs.showcase.upload', side: 'bottom' },
    { target: '[data-project-tour="showcase-media"]', copy: 'tabs.showcase.media', side: 'top' },
  ],
  updates: [
    { target: '[data-project-tour="navigation"]', copy: 'tabs.updates.navigation', side: 'bottom' },
    { target: '[data-project-tour="updates-intro"]', copy: 'tabs.updates.intro', side: 'bottom' },
    { target: '[data-project-tour="updates-history"]', copy: 'tabs.updates.history', side: 'top' },
  ],
  rewards: [
    { target: '[data-project-tour="navigation"]', copy: 'tabs.rewards.navigation', side: 'bottom' },
    { target: '[data-project-tour="rewards-intro"]', copy: 'tabs.rewards.intro', side: 'bottom' },
    { target: '[data-project-tour="rewards-propose"]', copy: 'tabs.rewards.propose', side: 'bottom' },
    { target: '[data-project-tour="rewards-commitments"]', copy: 'tabs.rewards.commitments', side: 'top' },
  ],
  settings: [
    { target: '[data-project-tour="navigation"]', copy: 'tabs.settings.navigation', side: 'bottom' },
    { target: '[data-project-tour="settings-team"]', copy: 'tabs.settings.team', side: 'bottom' },
    {
      target: '[data-project-tour="settings-repositories"]',
      copy: 'tabs.settings.repositories',
      side: 'top',
    },
    { target: '[data-project-tour="settings-dpg"]', copy: 'tabs.settings.dpg', side: 'top' },
  ],
};

export const projectTourKeys = new Set(Object.keys(projectSteps).map((name) => 'project.' + name));
