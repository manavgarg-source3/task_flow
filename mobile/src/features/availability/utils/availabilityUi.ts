import React from 'react';
import { Coffee, MoreHorizontal, User, Utensils } from 'lucide-react-native';
import { colors } from '../../../theme';
import {
  AvailabilityStatus,
  BreakType,
  ConnectionPresenceStatus,
} from '../../../types/domain';

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationSummary(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${mins}m`;
  }
  if (mins > 0) {
    return `${mins}m ${secs}s`;
  }
  return `${secs}s`;
}

export function formatClockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
}

export function formatDateHeading(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function getBreakTypeIconComponent(
  breakType?: BreakType | null,
): React.FC<{ size?: number; color?: string; strokeWidth?: number }> {
  switch (breakType) {
    case 'LUNCH':
      return Utensils;
    case 'TEA_BREAK':
      return Coffee;
    case 'PERSONAL':
      return User;
    default:
      return MoreHorizontal;
  }
}

export function getWorkStatusVisual(status: AvailabilityStatus) {
  if (status === 'AVAILABLE') {
    return {
      label: 'Available',
      dotColor: colors.success,
      bg: colors.statusApprovedBg,
      border: colors.statusApprovedBorder,
      textColor: colors.statusApprovedText,
    };
  }
  if (status === 'ON_BREAK') {
    return {
      label: 'On Break',
      dotColor: colors.warning,
      bg: colors.statusBreakBg,
      border: colors.statusBreakBorder,
      textColor: colors.statusBreakText,
    };
  }
  return {
    label: 'Not Confirmed',
    dotColor: colors.neutral,
    bg: colors.statusNotStartedBg,
    border: colors.statusNotStartedBorder,
    textColor: colors.statusNotStartedText,
  };
}

export function getPresenceVisual(presence: ConnectionPresenceStatus) {
  if (presence === 'ONLINE') {
    return {
      label: 'Online',
      dotColor: colors.success,
      textColor: colors.statusApprovedText,
    };
  }
  if (presence === 'CONNECTION_LOST') {
    return {
      label: 'Connection Lost',
      dotColor: colors.warning,
      textColor: colors.statusBreakText,
    };
  }
  return {
    label: 'Offline',
    dotColor: colors.neutral,
    textColor: colors.textSecondary,
  };
}

export function formatCombinedPresenceLabel(
  presence: ConnectionPresenceStatus,
  workStatus: AvailabilityStatus,
): string {
  if (presence === 'OFFLINE') {
    return workStatus === 'ON_BREAK' ? 'Offline · On Break' : 'Offline';
  }
  if (presence === 'CONNECTION_LOST') {
    return workStatus === 'ON_BREAK'
      ? 'Connection Lost · On Break'
      : 'Connection Lost';
  }
  if (workStatus === 'ON_BREAK') {
    return 'Online · On Break';
  }
  if (workStatus === 'AVAILABLE') {
    return 'Online · Available';
  }
  return 'Online';
}
