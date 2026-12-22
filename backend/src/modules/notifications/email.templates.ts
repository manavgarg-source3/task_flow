export interface EmailTemplateResult {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapWarmMinimalHtml(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background-color:#F5F1E9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#292A26;">
  <div style="max-width:560px;margin:0 auto;background-color:#FFFCF7;border:1px solid #E5DED2;border-radius:12px;padding:28px;">
    <div style="font-size:12px;font-weight:600;color:#A66B52;letter-spacing:0.4px;margin-bottom:8px;">TASKFLOW</div>
    <h1 style="margin:0 0 14px 0;font-size:20px;line-height:26px;color:#292A26;">${escapeHtml(title)}</h1>
    <div style="font-size:15px;line-height:22px;color:#292A26;">${bodyHtml}</div>
    <hr style="border:none;border-top:1px solid #E5DED2;margin:24px 0 14px 0;">
    <p style="margin:0;font-size:12px;color:#77766E;">Sent by TaskFlow Workspace. Open the TaskFlow mobile app to view details.</p>
  </div>
</body>
</html>`;
}

export function renderNotificationEmail(params: {
  title: string;
  body: string;
  taskTitle?: string;
  teamLeadName?: string;
  teamMembers?: string[];
}): EmailTemplateResult {
  const safeBody = escapeHtml(params.body);
  const taskLine = params.taskTitle
    ? `<p style="margin:12px 0 0 0;padding:10px 12px;background:#EEE9DF;border-radius:8px;font-size:13px;color:#292A26;"><strong>Task:</strong> ${escapeHtml(params.taskTitle)}</p>`
    : '';

  const hasTeam = Boolean(params.teamLeadName) || (params.teamMembers && params.teamMembers.length > 0);
  const teamHtml = hasTeam
    ? `<div style="margin:12px 0 0 0;padding:12px;background:#F5F1E9;border:1px solid #E5DED2;border-radius:8px;font-size:13px;color:#292A26;">
        ${params.teamLeadName ? `<p style="margin:0 0 6px 0;"><strong>Team Lead:</strong> ${escapeHtml(params.teamLeadName)}</p>` : ''}
        ${
          params.teamMembers && params.teamMembers.length > 0
            ? `<p style="margin:0 0 4px 0;"><strong>Team Members:</strong></p><ul style="margin:0;padding-left:18px;">${params.teamMembers
                .map(m => `<li>${escapeHtml(m)}</li>`)
                .join('')}</ul>`
            : ''
        }
      </div>`
    : '';

  const teamText = hasTeam
    ? `${params.teamLeadName ? `\nTeam Lead: ${params.teamLeadName}` : ''}${
        params.teamMembers && params.teamMembers.length > 0
          ? `\nTeam Members:\n${params.teamMembers.map(m => `- ${m}`).join('\n')}`
          : ''
      }`
    : '';

  return {
    subject: params.title,
    html: wrapWarmMinimalHtml(params.title, `<p style="margin:0;">${safeBody}</p>${taskLine}${teamHtml}`),
    text: `${params.title}\n\n${params.body}${params.taskTitle ? `\n\nTask: ${params.taskTitle}` : ''}${teamText}`,
  };
}

export function renderEmployeeInvitationEmail(params: {
  fullName: string;
  email?: string;
  initialPassword?: string;
  invitationToken: string;
  expiresHours: number;
}): EmailTemplateResult {
  const title = 'Your TaskFlow Account Credentials';
  const safeName = escapeHtml(params.fullName);

  if (params.initialPassword) {
    const safeEmail = escapeHtml(params.email ?? '');
    const safePassword = escapeHtml(params.initialPassword);
    return {
      subject: title,
      html: wrapWarmMinimalHtml(
        title,
        `<p style="margin:0 0 12px 0;">Hello ${safeName},</p>
         <p style="margin:0 0 12px 0;">Your organization administrator has created a TaskFlow account for you. Sign in to the TaskFlow mobile app using the credentials below:</p>
         <div style="margin:0 0 12px 0;padding:12px;background:#EEE9DF;border-radius:8px;font-size:14px;">
           <p style="margin:0 0 6px 0;"><strong>Email:</strong> ${safeEmail}</p>
           <p style="margin:0;"><strong>Initial Password:</strong> <span style="font-family:monospace;">${safePassword}</span></p>
         </div>
         <p style="margin:0;font-size:13px;color:#77766E;">You will be prompted to set a new personal password on your first sign-in.</p>`,
      ),
      text: `Hello ${params.fullName},\n\nYour TaskFlow account is ready. Sign in to the TaskFlow mobile app with:\n\nEmail: ${params.email ?? ''}\nInitial Password: ${params.initialPassword}\n\nYou will be prompted to change your password on first login.`,
    };
  }

  const safeToken = escapeHtml(params.invitationToken);
  return {
    subject: 'Activate your TaskFlow account',
    html: wrapWarmMinimalHtml(
      'Activate your TaskFlow account',
      `<p style="margin:0 0 12px 0;">Hello ${safeName},</p>
       <p style="margin:0 0 12px 0;">Your organization administrator has created a TaskFlow account for you. Use the single-use activation token below in the TaskFlow mobile app to set your personal password:</p>
       <p style="margin:0 0 12px 0;padding:12px;background:#EEE9DF;border-radius:8px;font-family:monospace;font-size:14px;word-break:break-all;">${safeToken}</p>
       <p style="margin:0;font-size:13px;color:#77766E;">This activation token expires in ${params.expiresHours} hours and can only be used once.</p>`,
    ),
    text: `Hello ${params.fullName},\n\nYour TaskFlow account is ready. Use this single-use activation token in the mobile app to set your password (expires in ${params.expiresHours} hours):\n\n${params.invitationToken}`,
  };
}

function renderProgressBarHtml(label: string, valueText: string, percent: number, barColor: string): string {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  return `<div style="margin:8px 0;">
    <div style="display:flex;justify-content:space-between;font-size:12px;color:#292A26;margin-bottom:4px;">
      <span>${escapeHtml(label)}</span>
      <span style="color:#77766E;">${escapeHtml(valueText)}</span>
    </div>
    <div style="width:100%;height:7px;background:#EEE9DF;border-radius:99px;overflow:hidden;">
      <div style="width:${clamped}%;height:7px;background:${barColor};border-radius:99px;"></div>
    </div>
  </div>`;
}

export interface EmployeeMonthlyReportEmailInput {
  employeeName: string;
  monthLabel: string;
  org: {
    assigned: number;
    approved: number;
    submitted: number;
    rejected: number;
    pending: number;
    overdue: number;
    onTimeSubmissionRate: number | null;
    previousMonthApprovedDelta: number;
  };
  personal: {
    created: number;
    completed: number;
    pending: number;
    overdue: number;
    completionRate: number;
    recurrenceConsistency: number | null;
    previousMonthCompletedDelta: number;
    topCategories: Array<{ name: string; total: number; completed: number; completionRate: number }>;
  };
}

export function renderEmployeeMonthlyReportEmail(
  input: EmployeeMonthlyReportEmailInput,
): EmailTemplateResult {
  const title = `Your TaskFlow Monthly Productivity Report — ${input.monthLabel}`;
  const onTimeStr =
    input.org.onTimeSubmissionRate === null ? 'N/A' : `${input.org.onTimeSubmissionRate}%`;
  const recStr =
    input.personal.recurrenceConsistency === null
      ? 'N/A'
      : `${input.personal.recurrenceConsistency}%`;
  const orgDelta =
    input.org.previousMonthApprovedDelta >= 0
      ? `+${input.org.previousMonthApprovedDelta}`
      : String(input.org.previousMonthApprovedDelta);
  const persDelta =
    input.personal.previousMonthCompletedDelta >= 0
      ? `+${input.personal.previousMonthCompletedDelta}`
      : String(input.personal.previousMonthCompletedDelta);

  const categoryBarsHtml =
    input.personal.topCategories.length > 0
      ? input.personal.topCategories
          .slice(0, 5)
          .map(c =>
            renderProgressBarHtml(
              c.name,
              `${c.completed}/${c.total} (${c.completionRate}%)`,
              c.completionRate,
              '#75816B',
            ),
          )
          .join('')
      : '<p style="margin:6px 0 0 0;font-size:13px;color:#77766E;">No categorized personal tasks completed in this month.</p>';

  const html = wrapWarmMinimalHtml(
    title,
    `<p style="margin:0 0 14px 0;">Hello ${escapeHtml(input.employeeName)},</p>
     <p style="margin:0 0 16px 0;">Here is your summary for <strong>${escapeHtml(input.monthLabel)}</strong>. Organization work and your private personal productivity remain strictly separated.</p>

     <div style="margin:0 0 16px 0;padding:16px;background:#F5F1E9;border:1px solid #E5DED2;border-radius:10px;">
       <div style="font-size:11px;font-weight:700;color:#A66B52;letter-spacing:0.6px;margin-bottom:6px;">SECTION A · MY ORGANIZATION TASK PERFORMANCE</div>
       <table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px;">
         <tr><td style="padding:4px 0;color:#77766E;">Assigned in Period</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.org.assigned}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Approved</td><td style="padding:4px 0;text-align:right;font-weight:600;color:#2E6F40;">${input.org.approved} (${orgDelta} vs prev month)</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Submitted / Pending Review</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.org.submitted}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Rejected / Revision Needed</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.org.rejected}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Still Pending</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.org.pending}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Overdue Organization Tasks</td><td style="padding:4px 0;text-align:right;font-weight:600;color:#9F3A2F;">${input.org.overdue}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">On-Time Submission Rate</td><td style="padding:4px 0;text-align:right;font-weight:600;">${escapeHtml(onTimeStr)}</td></tr>
       </table>
     </div>

     <div style="margin:0 0 16px 0;padding:16px;background:#FFFCF7;border:1px solid #E5DED2;border-radius:10px;">
       <div style="font-size:11px;font-weight:700;color:#75816B;letter-spacing:0.6px;margin-bottom:6px;">SECTION B · MY PERSONAL PRODUCTIVITY (PRIVATE TO YOU ONLY)</div>
       <table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:10px;">
         <tr><td style="padding:4px 0;color:#77766E;">Personal Tasks / Instances Created</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.personal.created}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Completed</td><td style="padding:4px 0;text-align:right;font-weight:600;color:#2E6F40;">${input.personal.completed} (${persDelta} vs prev month)</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Pending</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.personal.pending}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Overdue / Missed</td><td style="padding:4px 0;text-align:right;font-weight:600;color:#9F3A2F;">${input.personal.overdue}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Completion Rate</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.personal.completionRate}%</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Recurring Task Consistency</td><td style="padding:4px 0;text-align:right;font-weight:600;">${escapeHtml(recStr)}</td></tr>
       </table>
       <div style="font-size:12px;font-weight:600;color:#292A26;margin-top:8px;">Category Breakdown</div>
       ${categoryBarsHtml}
     </div>

     <p style="margin:0;font-size:12px;color:#77766E;">Open TaskFlow Mobile → <strong>My Productivity → Monthly Report</strong> to inspect interactive charts and calendar activity.</p>`,
  );

  const text = [
    title,
    '',
    `Hello ${input.employeeName},`,
    '',
    'SECTION A — MY ORGANIZATION TASK PERFORMANCE',
    `- Assigned: ${input.org.assigned}`,
    `- Approved: ${input.org.approved} (${orgDelta} vs prev month)`,
    `- Submitted: ${input.org.submitted}`,
    `- Rejected: ${input.org.rejected}`,
    `- Pending: ${input.org.pending}`,
    `- Overdue: ${input.org.overdue}`,
    `- On-Time Submission Rate: ${onTimeStr}`,
    '',
    'SECTION B — MY PERSONAL PRODUCTIVITY (PRIVATE TO YOU)',
    `- Created: ${input.personal.created}`,
    `- Completed: ${input.personal.completed} (${persDelta} vs prev month)`,
    `- Pending: ${input.personal.pending}`,
    `- Overdue / Missed: ${input.personal.overdue}`,
    `- Completion Rate: ${input.personal.completionRate}%`,
    `- Recurring Consistency: ${recStr}`,
    ...(input.personal.topCategories.length > 0
      ? [
          'Category Breakdown:',
          ...input.personal.topCategories
            .slice(0, 5)
            .map(c => `  * ${c.name}: ${c.completed}/${c.total} (${c.completionRate}%)`),
        ]
      : []),
    '',
    'Sign in to the TaskFlow mobile app to inspect full visual reports.',
  ].join('\n');

  return { subject: title, html, text };
}

export interface AdminOrgMonthlyReportEmailInput {
  adminName: string;
  monthLabel: string;
  organization: {
    totalTasks: number;
    approved: number;
    submitted: number;
    rejected: number;
    pending: number;
    overdue: number;
    onTimeSubmissionRate: number | null;
    previousMonthApprovedDelta: number;
    employees: Array<{
      fullName: string;
      assigned: number;
      approved: number;
      overdue: number;
      approvalRate: number;
    }>;
  };
}

export function renderAdminOrgMonthlyReportEmail(
  input: AdminOrgMonthlyReportEmailInput,
): EmailTemplateResult {
  const title = `TaskFlow Organization Monthly Report — ${input.monthLabel}`;
  const onTimeStr =
    input.organization.onTimeSubmissionRate === null
      ? 'N/A'
      : `${input.organization.onTimeSubmissionRate}%`;
  const orgDelta =
    input.organization.previousMonthApprovedDelta >= 0
      ? `+${input.organization.previousMonthApprovedDelta}`
      : String(input.organization.previousMonthApprovedDelta);

  const employeesHtml =
    input.organization.employees.length > 0
      ? input.organization.employees
          .slice(0, 12)
          .map(
            e =>
              `<tr>
                <td style="padding:6px 4px;border-bottom:1px solid #E5DED2;">${escapeHtml(e.fullName)}</td>
                <td style="padding:6px 4px;border-bottom:1px solid #E5DED2;text-align:right;">${e.assigned}</td>
                <td style="padding:6px 4px;border-bottom:1px solid #E5DED2;text-align:right;">${e.approved}</td>
                <td style="padding:6px 4px;border-bottom:1px solid #E5DED2;text-align:right;color:${e.overdue > 0 ? '#9F3A2F' : '#292A26'};">${e.overdue}</td>
                <td style="padding:6px 4px;border-bottom:1px solid #E5DED2;text-align:right;">${e.approvalRate}%</td>
              </tr>`,
          )
          .join('')
      : '<tr><td colspan="5" style="padding:8px;color:#77766E;">No organization employee tasks recorded in this month.</td></tr>';

  const html = wrapWarmMinimalHtml(
    title,
    `<p style="margin:0 0 14px 0;">Hello ${escapeHtml(input.adminName)},</p>
     <p style="margin:0 0 16px 0;">Here is the <strong>organization-assigned task performance</strong> summary for <strong>${escapeHtml(input.monthLabel)}</strong>. Employee personal tasks are excluded for privacy.</p>

     <div style="margin:0 0 16px 0;padding:16px;background:#F5F1E9;border:1px solid #E5DED2;border-radius:10px;">
       <div style="font-size:11px;font-weight:700;color:#A66B52;letter-spacing:0.6px;margin-bottom:6px;">ORGANIZATION OVERVIEW</div>
       <table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px;">
         <tr><td style="padding:4px 0;color:#77766E;">Organization Tasks Active/Created</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.organization.totalTasks}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Approved</td><td style="padding:4px 0;text-align:right;font-weight:600;color:#2E6F40;">${input.organization.approved} (${orgDelta} vs prev month)</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Submitted Awaiting Review</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.organization.submitted}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Rejected</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.organization.rejected}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Pending</td><td style="padding:4px 0;text-align:right;font-weight:600;">${input.organization.pending}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">Overdue Organization Tasks</td><td style="padding:4px 0;text-align:right;font-weight:600;color:#9F3A2F;">${input.organization.overdue}</td></tr>
         <tr><td style="padding:4px 0;color:#77766E;">On-Time Submission Rate</td><td style="padding:4px 0;text-align:right;font-weight:600;">${escapeHtml(onTimeStr)}</td></tr>
       </table>
     </div>

     <div style="margin:0 0 16px 0;padding:16px;background:#FFFCF7;border:1px solid #E5DED2;border-radius:10px;">
       <div style="font-size:11px;font-weight:700;color:#75816B;letter-spacing:0.6px;margin-bottom:8px;">EMPLOYEE ORGANIZATION PERFORMANCE</div>
       <table role="presentation" style="width:100%;border-collapse:collapse;font-size:12px;">
         <thead>
           <tr style="color:#77766E;border-bottom:1px solid #E5DED2;">
             <th style="text-align:left;padding:4px;">Employee</th>
             <th style="text-align:right;padding:4px;">Assigned</th>
             <th style="text-align:right;padding:4px;">Approved</th>
             <th style="text-align:right;padding:4px;">Overdue</th>
             <th style="text-align:right;padding:4px;">Approval %</th>
           </tr>
         </thead>
         <tbody>${employeesHtml}</tbody>
       </table>
     </div>

     <p style="margin:0;font-size:12px;color:#77766E;">Open TaskFlow Mobile → <strong>Organization Analytics</strong> to inspect trends and workload charts.</p>`,
  );

  const text = [
    title,
    '',
    `Hello ${input.adminName},`,
    '',
    'ORGANIZATION OVERVIEW (Organization Tasks Only)',
    `- Total Tasks: ${input.organization.totalTasks}`,
    `- Approved: ${input.organization.approved} (${orgDelta} vs prev month)`,
    `- Submitted: ${input.organization.submitted}`,
    `- Rejected: ${input.organization.rejected}`,
    `- Pending: ${input.organization.pending}`,
    `- Overdue: ${input.organization.overdue}`,
    `- On-Time Submission Rate: ${onTimeStr}`,
    '',
    'EMPLOYEE ORGANIZATION PERFORMANCE',
    ...input.organization.employees
      .slice(0, 12)
      .map(
        e =>
          `- ${e.fullName}: Assigned ${e.assigned}, Approved ${e.approved}, Overdue ${e.overdue}, Approval ${e.approvalRate}%`,
      ),
  ].join('\n');

  return { subject: title, html, text };
}

export type MeetingEmailVariant =
  | 'INVITATION'
  | 'ADMIN_CONFIRMATION'
  | 'RESCHEDULED'
  | 'CANCELLED'
  | 'REMINDER'
  | 'PARTICIPANT_REMOVED'
  | 'SUBMISSION_REMINDER'
  | 'SUBMISSION_CLOSED'
  | 'SUBMISSION_REOPENED'
  | 'REPORT_READY';

export interface MeetingReportSummaryEmailData {
  totalInvited: number;
  submittedEmployees: number;
  notSubmittedEmployees: number;
  totalSubmissions: number;
  agendaCount: number;
  suggestionCount: number;
  discussionPointCount: number;
}

export interface MeetingEmailTemplateInput {
  variant: MeetingEmailVariant;
  recipientName: string;
  meetingTitle: string;
  description?: string | null;
  objective?: string | null;
  dateLabel: string;
  timeRangeLabel: string;
  timeZone: string;
  previousDateLabel?: string | null;
  previousTimeRangeLabel?: string | null;
  location?: string | null;
  externalUrl?: string | null;
  organizerName?: string | null;
  participantNames?: string[];
  cancellationReason?: string | null;
  reminderLeadLabel?: string | null;
  submissionDeadlineLabel?: string | null;
  reopenReason?: string | null;
  reportSummary?: MeetingReportSummaryEmailData | null;
}

export function renderMeetingEmail(
  input: MeetingEmailTemplateInput,
): EmailTemplateResult {
  const displayTimeZone = input.timeZone || 'IST';
  let heading = input.submissionDeadlineLabel
    ? `New Meeting Scheduled — ${input.meetingTitle}`
    : `Meeting Invitation: ${input.meetingTitle}`;
  let leadSentence = input.submissionDeadlineLabel
    ? `You have been invited to ${input.meetingTitle}. Open TaskFlow to view the meeting and submit your agenda or suggestions.`
    : `You have been invited to "${input.meetingTitle}".`;

  if (input.variant === 'ADMIN_CONFIRMATION') {
    heading = `Meeting Scheduled: ${input.meetingTitle}`;
    leadSentence = `Your meeting "${input.meetingTitle}" has been scheduled and invitations have been queued for the selected participants.`;
  } else if (input.variant === 'RESCHEDULED') {
    heading = `Meeting Rescheduled: ${input.meetingTitle}`;
    leadSentence = `The schedule for "${input.meetingTitle}" has been updated. Please review the new date and time below.`;
  } else if (input.variant === 'CANCELLED') {
    heading = `Meeting Cancelled: ${input.meetingTitle}`;
    leadSentence = `The meeting "${input.meetingTitle}" has been cancelled.`;
  } else if (input.variant === 'REMINDER') {
    heading = `Meeting Reminder: ${input.meetingTitle}`;
    leadSentence = input.reminderLeadLabel
      ? `Reminder (${input.reminderLeadLabel}): "${input.meetingTitle}" is coming up soon.`
      : `Reminder: "${input.meetingTitle}" is starting soon.`;
  } else if (input.variant === 'PARTICIPANT_REMOVED') {
    heading = `Removed from Meeting: ${input.meetingTitle}`;
    leadSentence = `You have been removed from the participant list for "${input.meetingTitle}".`;
  } else if (input.variant === 'SUBMISSION_REMINDER') {
    heading = `Agenda Submission Reminder — ${input.meetingTitle}`;
    leadSentence = input.submissionDeadlineLabel
      ? `Reminder: The agenda submission window for "${input.meetingTitle}" closes on ${input.submissionDeadlineLabel}. Open TaskFlow to submit your agenda items, suggestions, or discussion points.`
      : `Reminder: Please submit your agenda items or suggestions for "${input.meetingTitle}" before the deadline.`;
  } else if (input.variant === 'SUBMISSION_CLOSED') {
    heading = `Agenda Submissions Closed — ${input.meetingTitle}`;
    leadSentence = `The agenda submission window for ${input.meetingTitle} is now closed. Your submitted agenda and suggestions have been recorded.`;
  } else if (input.variant === 'SUBMISSION_REOPENED') {
    heading = `Agenda Submissions Reopened — ${input.meetingTitle}`;
    leadSentence = input.submissionDeadlineLabel
      ? `The agenda submission window for "${input.meetingTitle}" has been reopened until ${input.submissionDeadlineLabel}.`
      : `The agenda submission window for "${input.meetingTitle}" has been reopened.`;
  } else if (input.variant === 'REPORT_READY') {
    heading = `Meeting Agenda Report Ready — ${input.meetingTitle}`;
    leadSentence = `The agenda submission window for "${input.meetingTitle}" has closed and the consolidated meeting report is ready for review in TaskFlow.`;
  }

  const prevHtml =
    input.variant === 'RESCHEDULED' && input.previousDateLabel && input.previousTimeRangeLabel
      ? `<p style="margin:0 0 8px 0;font-size:13px;color:#77766E;"><strong>Previous Time:</strong> <span style="text-decoration:line-through;">${escapeHtml(input.previousDateLabel)} • ${escapeHtml(input.previousTimeRangeLabel)} (${displayTimeZone})</span></p>`
      : '';

  const locationHtml = input.location
    ? `<p style="margin:6px 0 0 0;font-size:13px;color:#292A26;"><strong>Location:</strong> ${escapeHtml(input.location)}</p>`
    : '';

  const deadlineHtml =
    input.submissionDeadlineLabel &&
    input.variant !== 'CANCELLED' &&
    input.variant !== 'PARTICIPANT_REMOVED' &&
    input.variant !== 'SUBMISSION_CLOSED'
      ? `<p style="margin:6px 0 0 0;font-size:13px;color:#A66B52;"><strong>Agenda submission closes:</strong> ${escapeHtml(input.submissionDeadlineLabel)}</p>`
      : '';

  const objectiveHtml = input.objective
    ? `<p style="margin:6px 0 0 0;font-size:13px;color:#292A26;"><strong>Objective:</strong> ${escapeHtml(input.objective)}</p>`
    : '';

  const reopenHtml =
    input.variant === 'SUBMISSION_REOPENED' && input.reopenReason
      ? `<p style="margin:10px 0 0 0;padding:10px 12px;background:#EEE9DF;border:1px solid #E5DED2;border-radius:8px;font-size:13px;color:#292A26;"><strong>Reopen Reason:</strong> ${escapeHtml(input.reopenReason)}</p>`
      : '';

  const reportSummaryHtml =
    input.variant === 'REPORT_READY' && input.reportSummary
      ? `<div style="margin:12px 0 0 0;padding:14px;background:#F5F1E9;border:1px solid #E5DED2;border-radius:10px;">
           <div style="font-size:11px;font-weight:700;color:#A66B52;letter-spacing:0.5px;margin-bottom:8px;">CONSOLIDATED SUBMISSION SUMMARY</div>
           <table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px;">
             <tr><td style="padding:3px 0;color:#77766E;">Total Invited Participants</td><td style="padding:3px 0;text-align:right;font-weight:600;">${input.reportSummary.totalInvited}</td></tr>
             <tr><td style="padding:3px 0;color:#77766E;">Employees Participated</td><td style="padding:3px 0;text-align:right;font-weight:600;color:#2E6F40;">${input.reportSummary.submittedEmployees}</td></tr>
             <tr><td style="padding:3px 0;color:#77766E;">Did Not Submit</td><td style="padding:3px 0;text-align:right;font-weight:600;">${input.reportSummary.notSubmittedEmployees}</td></tr>
             <tr><td style="padding:3px 0;color:#77766E;">Total Submissions</td><td style="padding:3px 0;text-align:right;font-weight:600;">${input.reportSummary.totalSubmissions}</td></tr>
             <tr><td style="padding:3px 0;color:#77766E;">Agenda Items / Suggestions / Discussion Points</td><td style="padding:3px 0;text-align:right;font-weight:600;">${input.reportSummary.agendaCount} / ${input.reportSummary.suggestionCount} / ${input.reportSummary.discussionPointCount}</td></tr>
           </table>
         </div>`
      : '';

  const agendaHtml = input.description
    ? `<div style="margin:12px 0 0 0;padding:12px;background:#FFFCF7;border:1px solid #E5DED2;border-radius:8px;font-size:13px;color:#292A26;">
         <div style="font-size:11px;font-weight:700;color:#75816B;letter-spacing:0.5px;margin-bottom:4px;">AGENDA & NOTES</div>
         <div style="white-space:pre-line;">${escapeHtml(input.description)}</div>
       </div>`
    : '';

  const cancelHtml =
    input.variant === 'CANCELLED' && input.cancellationReason
      ? `<p style="margin:10px 0 0 0;padding:10px 12px;background:#F6E5E2;border:1px solid #E4BCB6;border-radius:8px;font-size:13px;color:#B65F52;"><strong>Cancellation Reason:</strong> ${escapeHtml(input.cancellationReason)}</p>`
      : '';

  const joinBtnHtml =
    input.externalUrl && input.variant !== 'CANCELLED' && input.variant !== 'PARTICIPANT_REMOVED'
      ? `<div style="margin:14px 0 0 0;">
           <a href="${escapeHtml(input.externalUrl)}" style="display:inline-block;padding:10px 16px;background:#A66B52;color:#FFFCF7;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Open Meeting Link</a>
           <div style="margin-top:6px;font-size:11px;color:#77766E;word-break:break-all;">${escapeHtml(input.externalUrl)}</div>
         </div>`
      : '';

  const participants = input.participantNames ?? [];
  const participantHtml =
    participants.length > 0 &&
    input.variant !== 'PARTICIPANT_REMOVED' &&
    input.variant !== 'REPORT_READY'
      ? `<div style="margin:12px 0 0 0;font-size:13px;color:#77766E;"><strong>Participants (${participants.length}):</strong> ${escapeHtml(participants.slice(0, 15).join(', '))}${participants.length > 15 ? ` +${participants.length - 15} more` : ''}</div>`
      : '';

  const html = wrapWarmMinimalHtml(
    heading,
    `<p style="margin:0 0 10px 0;font-size:12px;font-weight:600;color:#75816B;">CAD • Computer Application Division</p>
     <p style="margin:0 0 12px 0;">Hello ${escapeHtml(input.recipientName)},</p>
     <p style="margin:0 0 14px 0;">${escapeHtml(leadSentence)}</p>
     <div style="padding:14px;background:#EEE9DF;border:1px solid #E5DED2;border-radius:10px;">
       ${prevHtml}
       <p style="margin:0;font-size:14px;color:#292A26;"><strong>Meeting date:</strong> ${escapeHtml(input.dateLabel)}</p>
       <p style="margin:6px 0 0 0;font-size:14px;color:#292A26;"><strong>Time:</strong> ${escapeHtml(input.timeRangeLabel)} (${displayTimeZone})</p>
       ${input.organizerName ? `<p style="margin:6px 0 0 0;font-size:13px;color:#77766E;"><strong>Organizer:</strong> ${escapeHtml(input.organizerName)}</p>` : ''}
       ${locationHtml}
       ${objectiveHtml}
       ${deadlineHtml}
     </div>
     ${cancelHtml}
     ${reopenHtml}
     ${reportSummaryHtml}
     ${agendaHtml}
     ${joinBtnHtml}
     ${participantHtml}
     <p style="margin:14px 0 0 0;font-size:12px;color:#77766E;">${input.variant === 'REPORT_READY' ? 'Open TaskFlow to view the complete consolidated meeting report.' : 'Open TaskFlow Mobile to inspect complete meeting details and updates.'}</p>`,
  );

  const textLines = [
    `CAD • TaskFlow — ${heading}`,
    '',
    `Hello ${input.recipientName},`,
    '',
    leadSentence,
    ...(input.variant === 'RESCHEDULED' &&
    input.previousDateLabel &&
    input.previousTimeRangeLabel
      ? [`Previous Schedule: ${input.previousDateLabel} ${input.previousTimeRangeLabel} (${displayTimeZone})`]
      : []),
    `Meeting date: ${input.dateLabel}`,
    `Time: ${input.timeRangeLabel} (${displayTimeZone})`,
    ...(input.organizerName ? [`Organizer: ${input.organizerName}`] : []),
    ...(input.location ? [`Location: ${input.location}`] : []),
    ...(input.objective ? [`Objective: ${input.objective}`] : []),
    ...(input.submissionDeadlineLabel &&
    input.variant !== 'CANCELLED' &&
    input.variant !== 'PARTICIPANT_REMOVED' &&
    input.variant !== 'SUBMISSION_CLOSED'
      ? [`Agenda submission closes: ${input.submissionDeadlineLabel}`]
      : []),
    ...(input.externalUrl && input.variant !== 'CANCELLED' && input.variant !== 'PARTICIPANT_REMOVED'
      ? [`Meeting URL: ${input.externalUrl}`]
      : []),
    ...(input.variant === 'CANCELLED' && input.cancellationReason
      ? [`Reason: ${input.cancellationReason}`]
      : []),
    ...(input.variant === 'SUBMISSION_REOPENED' && input.reopenReason
      ? [`Reopen Reason: ${input.reopenReason}`]
      : []),
    ...(input.variant === 'REPORT_READY' && input.reportSummary
      ? [
          '',
          'Consolidated Submission Summary:',
          `- Invited Participants: ${input.reportSummary.totalInvited}`,
          `- Employees Participated: ${input.reportSummary.submittedEmployees}`,
          `- Did Not Submit: ${input.reportSummary.notSubmittedEmployees}`,
          `- Total Submissions: ${input.reportSummary.totalSubmissions}`,
          `- Breakdown (Agenda / Suggestion / Discussion Point): ${input.reportSummary.agendaCount} / ${input.reportSummary.suggestionCount} / ${input.reportSummary.discussionPointCount}`,
        ]
      : []),
    ...(input.description ? ['', 'Agenda:', input.description] : []),
    ...(participants.length > 0 &&
    input.variant !== 'PARTICIPANT_REMOVED' &&
    input.variant !== 'REPORT_READY'
      ? ['', `Participants (${participants.length}): ${participants.join(', ')}`]
      : []),
    '',
    input.variant === 'REPORT_READY'
      ? 'Open TaskFlow to view the consolidated meeting report.'
      : 'Open TaskFlow Mobile to view meeting details.',
  ];

  return {
    subject: heading,
    html,
    text: textLines.join('\n'),
  };
}
