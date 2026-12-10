import { TeamMembershipEventItem, TeamMembershipEventType } from '../../../types/domain';

export function formatTeamDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatTeamDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function describeTeamEvent(event: TeamMembershipEventItem): string {
  const actorName = event.actor?.fullName ?? 'Admin';
  const subjectName = event.employee?.fullName ?? 'Employee';
  const teamName = event.team?.name ? ` (${event.team.name})` : '';
  const type: TeamMembershipEventType = event.eventType;

  switch (type) {
    case 'TEAM_CREATED':
      return `${actorName} created team "${event.newValue ?? 'Team'}"`;
    case 'TEAM_UPDATED':
      return `${actorName} updated team details${event.newValue ? ` (${event.newValue})` : ''}`;
    case 'TEAM_DEACTIVATED':
      return `${actorName} deactivated the team`;
    case 'TEAM_REACTIVATED':
      return `${actorName} reactivated the team`;
    case 'MEMBER_ADDED':
      return `${actorName} added ${subjectName}${teamName}`;
    case 'MEMBER_REMOVED':
      return `${actorName} removed ${subjectName}${teamName}`;
    case 'PRIMARY_SET':
      return `${actorName} set ${event.newValue ?? 'this team'} as primary for ${subjectName}`;
    case 'PRIMARY_CLEARED':
      return `${actorName} cleared primary team ${event.previousValue ?? ''} for ${subjectName}`.trim();
    case 'LEAD_APPOINTED':
      return `${actorName} appointed ${subjectName} as Team Lead${teamName}`;
    case 'LEAD_CHANGED':
      return `${actorName} changed Team Lead from ${event.previousValue ?? 'previous lead'} to ${event.newValue ?? subjectName}${teamName}`;
    case 'LEAD_CLEARED':
      return `${actorName} cleared Team Lead (${event.previousValue ?? subjectName})${teamName}`;
    default:
      return `${actorName} updated team membership`;
  }
}
