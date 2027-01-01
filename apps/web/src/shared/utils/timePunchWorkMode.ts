export type WorkingMode = 'office' | 'remote' | 'field';

export function isWorkingMode(
  value: unknown
): value is WorkingMode {
  return value === 'office' ||
    value === 'remote' ||
    value === 'field';
}

export function parseAllowedWorkingModes(
  input: unknown
): WorkingMode[] {

  if (input === undefined || input === null) return [];

  if (
    !Array.isArray(input) ||
    input.some(value => !isWorkingMode(value))
  ) {
    throw new Error('Invalid employee working mode configuration');
  }

  return [...new Set(input as WorkingMode[])];
}

export function chooseWorkingMode(
  allowed: readonly WorkingMode[],
  selected?: WorkingMode
): WorkingMode | undefined {

  if (selected && allowed.includes(selected)) {
    return selected;
  }

  return allowed.length === 1
    ? allowed[0]
    : undefined;
}

export function workingModeFields(
  type: string,
  mode: unknown
): { workMode?: WorkingMode } {

  if (mode === undefined) return {};

  if (type !== 'in' || !isWorkingMode(mode)) {
    throw new Error('Invalid working mode for attendance punch');
  }

  return { workMode: mode };
}

export const workingModeLabels: Record<WorkingMode, string> = {
  office: 'Office',
  remote: 'Remote',
  field: 'Field'
};
