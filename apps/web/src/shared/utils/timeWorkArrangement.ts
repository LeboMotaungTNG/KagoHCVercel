export const SITE_KINDS = [
  'office',
  'remote',
  'field',
] as const;

export type SiteKind =
  typeof SITE_KINDS[number];

export const WORK_ARRANGEMENTS = [
  'office',
  'remote',
  'hybrid',
  'multi_site',
  'field',
] as const;

export type WorkArrangement =
  typeof WORK_ARRANGEMENTS[number];

export const arrangementLabels: Record<
  WorkArrangement,
  string
> = {
  office: 'Office',
  remote: 'Remote',
  hybrid: 'Hybrid',
  multi_site: 'Multi-site',
  field: 'Field',
};

export const arrangementDescriptions: Record<
  WorkArrangement,
  string
> = {
  office: 'One approved office location.',
  remote: 'One or more approved remote locations.',
  hybrid: 'Approved office and remote locations.',
  multi_site: 'At least two approved work locations.',
  field: 'One or more approved field locations.',
};

export function siteKindLabel(
  kind?: SiteKind
): string {
  switch (kind) {
    case 'remote':
      return 'Remote';
    case 'field':
      return 'Field';
    default:
      return 'Office';
  }
}

interface AssignedSite {
  id: string;
  kind?: SiteKind;
  active: boolean;
}

export function arrangementIssue(
  arrangement: WorkArrangement | '',
  assigned: readonly string[],
  sites: readonly AssignedSite[],
  required: boolean
): string | null {
  if (
    new Set(assigned).size !== assigned.length
  ) {
    return 'Duplicate locations are not permitted.';
  }

  const selected: SiteKind[] = [];

  for (const id of assigned) {
    const site = sites.find(
      candidate => candidate.id === id
    );

    if (!site || !site.active) {
      return 'Remove unavailable or inactive locations before saving.';
    }

    selected.push(site.kind ?? 'office');
  }

  if (!required && !selected.length) {
    return null;
  }

  if (required && !selected.length) {
    return 'Assign at least one approved working location.';
  }

  if (!arrangement) {
    return selected.some(kind => kind !== 'office')
      ? 'Choose a working arrangement for remote or field locations.'
      : null;
  }

  if (arrangement === 'office') {
    return selected.length !== 1 ||
      selected[0] !== 'office'
        ? 'Office work requires one approved office.'
        : null;
  }

  if (arrangement === 'remote') {
    return selected.some(kind => kind !== 'remote')
      ? 'Remote work requires remote locations only.'
      : null;
  }

  if (arrangement === 'hybrid') {
    return (
      !selected.includes('office') ||
      !selected.includes('remote') ||
      selected.includes('field')
    )
      ? 'Hybrid work requires office and remote locations.'
      : null;
  }

  if (arrangement === 'multi_site') {
    return selected.length < 2
      ? 'Multi-site work requires at least two locations.'
      : null;
  }

  return selected.some(kind => kind !== 'field')
    ? 'Field work requires approved field locations.'
    : null;
}
