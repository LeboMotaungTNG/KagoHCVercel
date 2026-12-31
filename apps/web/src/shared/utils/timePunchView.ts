import type {
  PunchType,
  QueuedPunch,
} from './timePunchQueue';

export interface ConfirmedPunchState {
  ownerId: string;
  actorId: string;
  employeeId: string;
  clockedIn: boolean;
  onBreak: boolean;
  openSince: string | null;
  lastEffectiveTime: string | null;
}

export interface ProjectedPunchState {
  clockedIn: boolean;
  onBreak: boolean;
  blocked: boolean;
}

export function canCapturePunch(
  state: ProjectedPunchState,
  type: PunchType
): boolean {
  if (state.blocked) return false;

  switch (type) {
    case 'in':
      return !state.clockedIn;

    case 'out':
      return state.clockedIn && !state.onBreak;

    case 'break_start':
      return state.clockedIn && !state.onBreak;

    case 'break_end':
      return state.clockedIn && state.onBreak;
  }
}

export function projectPunchState(
  confirmed: ConfirmedPunchState | null,
  pending: readonly QueuedPunch[]
): ProjectedPunchState {
  const state: ProjectedPunchState = {
    clockedIn: confirmed?.clockedIn === true,
    onBreak: confirmed?.onBreak === true,
    blocked: !confirmed,
  };

  if (state.onBreak && !state.clockedIn) {
    state.blocked = true;
  }

  for (const entry of pending) {
    if (
      entry.state !== 'pending' ||
      !canCapturePunch(state, entry.type)
    ) {
      state.blocked = true;
      break;
    }

    switch (entry.type) {
      case 'in':
        state.clockedIn = true;
        state.onBreak = false;
        break;

      case 'out':
        state.clockedIn = false;
        state.onBreak = false;
        break;

      case 'break_start':
        state.onBreak = true;
        break;

      case 'break_end':
        state.onBreak = false;
        break;
    }
  }

  return state;
}