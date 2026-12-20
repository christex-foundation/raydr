import type { Capability } from './capabilities';

/**
 * PRD §4 as data. Personas are derived per request from the actor and the resource:
 * - public: anyone, signed in or not · contributor: any signed-in user
 * - projectMaintainer: OWNER or MAINTAINER of *this* project (that is the "scoped" in the PRD)
 * - verifiedFunder: OWNER/ADMIN/FUNDING_APPROVER of a verified FUNDER organization
 * - admin: platform ADMIN
 *
 * Cells: allow · deny · stepup (admin with a fresh TOTP step-up) · audited (step-up plus a time-boxed access
 * grant with a stated reason, P1.2 "exceptional, audited").
 */
export const PERSONAS = ['public', 'contributor', 'projectMaintainer', 'verifiedFunder', 'admin'] as const;
export type Persona = (typeof PERSONAS)[number];
export type Cell = 'allow' | 'deny' | 'stepup' | 'audited';

const row = (p: Cell, c: Cell, m: Cell, f: Cell, a: Cell): Record<Persona, Cell> => ({
  public: p,
  contributor: c,
  projectMaintainer: m,
  verifiedFunder: f,
  admin: a,
});

export const PERMISSION_MATRIX: Record<Capability, Record<Persona, Cell>> = {
  //                                    public   contrib  maint    funder   admin
  'project.browse': /*               */ row('allow', 'allow', 'allow', 'allow', 'allow'),
  'project.register': /*             */ row('deny', 'allow', 'allow', 'allow', 'allow'),
  'project.edit': /*                 */ row('deny', 'deny', 'allow', 'deny', 'audited'),
  'project.submit': /*               */ row('deny', 'deny', 'allow', 'deny', 'deny'),
  'project.authorizeGitHub': /*      */ row('deny', 'deny', 'allow', 'deny', 'audited'),
  'project.manageMembers': /*        */ row('deny', 'deny', 'allow', 'deny', 'audited'),
  // "Only explicitly shared" for funders arrives with sharing in P3; until then: deny.
  'project.viewPrivate': /*          */ row('deny', 'deny', 'allow', 'deny', 'audited'),
  'task.request': /*                 */ row('deny', 'allow', 'allow', 'deny', 'allow'),
  'task.manage': /*                  */ row('deny', 'deny', 'allow', 'deny', 'allow'),
  'funding.propose': /*              */ row('deny', 'deny', 'deny', 'allow', 'allow'),
  'funding.review': /*               */ row('deny', 'deny', 'allow', 'deny', 'allow'),
  'sponsorship.toggle': /*           */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'admission.decide': /*             */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'application.prepare': /*          */ row('deny', 'deny', 'allow', 'deny', 'deny'),
  'application.support': /*          */ row('deny', 'deny', 'allow', 'deny', 'allow'),
  'project.moderate': /*             */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  // Organization roles are separate from platform administration (PRD §4); see org rules in resolve.ts.
  'org.manageMembers': /*            */ row('deny', 'deny', 'deny', 'deny', 'deny'),
  'org.update': /*                   */ row('deny', 'deny', 'deny', 'deny', 'deny'),
  'admin.audit.view': /*             */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'admin.skills.manage': /*          */ row('deny', 'deny', 'deny', 'deny', 'allow'),
  'admin.playbook.manage': /*        */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'admin.milestones.verify': /*      */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'moderation.decide': /*            */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'admin.jobs.manage': /*            */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'org.verify': /*                   */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'project.sponsorship': /*          */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'registry.verify': /*              */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  'privacy.handle': /*               */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  // The owner directory shows email addresses, so it needs the same fresh step-up as other personal data.
  'admin.owners.view': /*            */ row('deny', 'deny', 'deny', 'deny', 'stepup'),
  // Stuck tasks, overdue answers and quiet companies (#117): names and titles only, no personal data.
  'admin.stuck.view': /*             */ row('deny', 'deny', 'deny', 'deny', 'allow'),
};
