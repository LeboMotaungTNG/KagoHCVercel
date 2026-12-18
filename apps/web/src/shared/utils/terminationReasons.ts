export const TERMINATION_REASONS = [
  "Deceased",
  "Retired",
  "Dismissed",
  "Contract Expired",
  "Resigned",
  "Constructive Dismissal",
  "Insolvency/Liquidation",
  "Maternity/Adoption",
  "Illness/Medically boarded",
  "Retrenched/Staff Reduction",
  "Transfer to another Branch",
  "Absconded",
  "Business Closed",
  "Death of Domestic Employer",
  "Voluntary Severance Package",
] as const;

export type TerminationReason =
  (typeof TERMINATION_REASONS)[number];

export function isTerminationReason(
  value: string
): value is TerminationReason {
  return TERMINATION_REASONS.some((reason) => reason === value);
}
