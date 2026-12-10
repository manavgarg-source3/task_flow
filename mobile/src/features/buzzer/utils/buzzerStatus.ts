import { colors } from '../../../theme';
import { BuzzerCallRecord } from '../../../types/domain';

export interface BuzzerLifecyclePresentation {
  label: string;
  detail: string;
  bgColor: string;
  borderColor: string;
  textColor: string;
}

export function formatBuzzerTime(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
}

export function getRemainingBuzzerSeconds(
  expiresAtIso?: string | null,
  nowMs: number = Date.now(),
): number {
  if (!expiresAtIso) return 0;
  const expiryMs = new Date(expiresAtIso).getTime();
  if (!Number.isFinite(expiryMs)) return 0;
  return Math.max(0, Math.ceil((expiryMs - nowMs) / 1000));
}

export function formatCountdownSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function getSenderBuzzerPresentation(
  call: BuzzerCallRecord,
  isSubmitting: boolean = false,
): BuzzerLifecyclePresentation {
  if (isSubmitting) {
    return {
      label: 'Sending',
      detail: 'Creating buzzer request...',
      bgColor: colors.statusInProgressBg,
      borderColor: colors.statusInProgressBorder,
      textColor: colors.statusInProgressText,
    };
  }

  switch (call.status) {
    case 'ACKNOWLEDGED':
      return {
        label: 'Acknowledged',
        detail: call.acknowledgedAt
          ? `Employee pressed "I'm Coming" at ${formatBuzzerTime(call.acknowledgedAt)}`
          : 'Employee acknowledged the call',
        bgColor: colors.statusApprovedBg,
        borderColor: colors.statusApprovedBorder,
        textColor: colors.statusApprovedText,
      };
    case 'EXPIRED':
      return {
        label: 'Expired',
        detail: 'No acknowledgement before the 2-minute window ended',
        bgColor: colors.statusNotStartedBg,
        borderColor: colors.statusNotStartedBorder,
        textColor: colors.statusNotStartedText,
      };
    case 'CANCELLED':
      return {
        label: 'Cancelled',
        detail: call.cancelledAt
          ? `Cancelled at ${formatBuzzerTime(call.cancelledAt)}`
          : 'Buzzer call was cancelled',
        bgColor: colors.statusCancelledBg,
        borderColor: colors.statusCancelledBorder,
        textColor: colors.statusCancelledText,
      };
    case 'FAILED':
      return {
        label: 'Failed',
        detail: call.failureReason ?? 'Push delivery failed',
        bgColor: colors.statusRejectedBg,
        borderColor: colors.statusRejectedBorder,
        textColor: colors.statusRejectedText,
      };
    case 'PENDING':
    default:
      if (call.pushDispatched) {
        return {
          label: 'Sent to push provider',
          detail: call.pushSentAt
            ? `Accepted by FCM at ${formatBuzzerTime(call.pushSentAt)} · Waiting for acknowledgement`
            : 'Accepted by push provider · Waiting for acknowledgement',
          bgColor: colors.statusSubmittedBg,
          borderColor: colors.statusSubmittedBorder,
          textColor: colors.statusSubmittedText,
        };
      }
      return {
        label: 'Sending',
        detail:
          call.failureReason ??
          'Queued in outbox · Waiting for push provider dispatch',
        bgColor: colors.statusInProgressBg,
        borderColor: colors.statusInProgressBorder,
        textColor: colors.statusInProgressText,
      };
  }
}
