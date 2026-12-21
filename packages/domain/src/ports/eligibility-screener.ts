/** Implemented by the Compliance Agent (packages/agents, P1.7). The domain never calls a model directly. */
export type EligibilityInput = {
  projectId: string;
  name: string;
  summary: string | null;
  problem: string | null;
  intendedUsers: string | null;
  category: string | null;
  maturity: string | null;
  license: string | null;
  sdgs: { sdgId: number; rationale: string | null }[];
  /** The owner's answer to "Do you plan to apply to be a digital public good?"; null when not decided (#244). */
  dpgIntent?: boolean | null;
  /** Repository inventory summary and README excerpts, when a repository is connected (P1.6). */
  repository?: { fullName: string; files: string[]; readmeExcerpt?: string };
};

export type EligibilityItem = {
  finding: string;
  evidenceRefs: string[];
  confidence: 'low' | 'medium' | 'high';
  missingEvidence: string[];
};

export type EligibilityReport = {
  publicPurpose: EligibilityItem;
  sdgRelevance: EligibilityItem;
  maturity: EligibilityItem;
  openSourceIntent: EligibilityItem;
  ownershipSignals: EligibilityItem;
  harmfulUseConcerns: EligibilityItem & { concern: boolean };
  dpgPathway: EligibilityItem;
};

export interface EligibilityScreener {
  screen(
    input: EligibilityInput,
    ctx: { correlationId?: string },
  ): Promise<{ report: EligibilityReport; agentRunId?: string }>;
}
