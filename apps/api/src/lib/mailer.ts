import { env } from '../config/env.js';

export interface NotificationEmailTemplateData {
  taskKey?: string | undefined;
  taskTitle?: string | undefined;
  projectName?: string | undefined;
  workspaceName?: string | undefined;
  dueDate?: string | undefined;
  actorDisplayName?: string | undefined;
  appPath: string;
}

export interface Mailer {
  sendVerificationEmail(to: string, token: string): Promise<void>;
  sendPasswordResetEmail(to: string, token: string): Promise<void>;
  sendEmailChangeEmail(to: string, token: string): Promise<void>;
  sendWorkspaceInvitationEmail(
    to: string,
    token: string,
    workspaceName: string,
    inviterName: string,
  ): Promise<void>;
  sendTaskAssignedEmail(to: string, data: NotificationEmailTemplateData): Promise<void>;
  sendTaskMentionEmail(to: string, data: NotificationEmailTemplateData): Promise<void>;
  sendTaskDueReminderEmail(to: string, data: NotificationEmailTemplateData): Promise<void>;
}

function verificationLink(token: string): string {
  return `${env.APP_PUBLIC_URL}/verify-email?token=${encodeURIComponent(token)}`;
}

function resetLink(token: string): string {
  return `${env.APP_PUBLIC_URL}/reset-password?token=${encodeURIComponent(token)}`;
}

function emailChangeLink(token: string): string {
  return `${env.APP_PUBLIC_URL}/verify-email-change?token=${encodeURIComponent(token)}`;
}

function invitationLink(token: string): string {
  return `${env.APP_PUBLIC_URL}/accept-invitation?token=${encodeURIComponent(token)}`;
}

function appLink(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${env.APP_PUBLIC_URL}${normalized}`;
}

function taskLabel(data: NotificationEmailTemplateData): string {
  const key = data.taskKey ? `[${data.taskKey}] ` : '';
  return `${key}${data.taskTitle ?? 'a task'}`;
}

function contextLabel(data: NotificationEmailTemplateData): string {
  const parts = [data.projectName, data.workspaceName].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  return parts.length > 0 ? ` (${parts.join(' / ')})` : '';
}

const consoleMailer: Mailer = {
  sendVerificationEmail: (to, token) => {
    console.info(`[mail:console] verification link for ${to}: ${verificationLink(token)}`);
    return Promise.resolve();
  },
  sendPasswordResetEmail: (to, token) => {
    console.info(`[mail:console] password reset link for ${to}: ${resetLink(token)}`);
    return Promise.resolve();
  },
  sendEmailChangeEmail: (to, token) => {
    console.info(`[mail:console] email change link for ${to}: ${emailChangeLink(token)}`);
    return Promise.resolve();
  },
  sendWorkspaceInvitationEmail: (to, _token, workspaceName, inviterName) => {
    console.info(
      `[mail:console] invitation for ${to} to workspace "${workspaceName}" from ${inviterName} (accept link sent via email)`,
    );
    return Promise.resolve();
  },
  sendTaskAssignedEmail: (to, data) => {
    console.info(
      `[mail:console] task assigned for ${to}: ${taskLabel(data)}${contextLabel(data)} ${appLink(data.appPath)}`,
    );
    return Promise.resolve();
  },
  sendTaskMentionEmail: (to, data) => {
    console.info(
      `[mail:console] task mention for ${to}: ${taskLabel(data)}${contextLabel(data)} ${appLink(data.appPath)}`,
    );
    return Promise.resolve();
  },
  sendTaskDueReminderEmail: (to, data) => {
    console.info(
      `[mail:console] due reminder for ${to}: ${taskLabel(data)} due ${data.dueDate ?? 'soon'}${contextLabel(data)} ${appLink(data.appPath)}`,
    );
    return Promise.resolve();
  },
};

const disabledMailer: Mailer = {
  sendVerificationEmail: () => Promise.resolve(),
  sendPasswordResetEmail: () => Promise.resolve(),
  sendEmailChangeEmail: () => Promise.resolve(),
  sendWorkspaceInvitationEmail: () => Promise.resolve(),
  sendTaskAssignedEmail: () => Promise.resolve(),
  sendTaskMentionEmail: () => Promise.resolve(),
  sendTaskDueReminderEmail: () => Promise.resolve(),
};

async function sendSmtpMail(to: string, subject: string, text: string): Promise<void> {
  const imported = (await import('nodemailer')) as unknown;
  const nodemailer = imported as {
    createTransport: (config: unknown) => { sendMail: (mail: unknown) => Promise<unknown> };
  };

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: (env.SMTP_PORT ?? 0) === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });

  await transporter.sendMail({
    from: env.SMTP_FROM,
    to,
    subject,
    text,
  });
}

const smtpMailer: Mailer = {
  sendVerificationEmail: (to, token) =>
    sendSmtpMail(
      to,
      'Verify your TaskForge email',
      `Open this link to verify your email: ${verificationLink(token)}`,
    ),
  sendPasswordResetEmail: (to, token) =>
    sendSmtpMail(
      to,
      'Reset your TaskForge password',
      `Open this link to reset your password: ${resetLink(token)}`,
    ),
  sendEmailChangeEmail: (to, token) =>
    sendSmtpMail(
      to,
      'Verify your new TaskForge email',
      `Open this link to verify your new email address: ${emailChangeLink(token)}`,
    ),
  sendWorkspaceInvitationEmail: (to, token, workspaceName, inviterName) =>
    sendSmtpMail(
      to,
      `You've been invited to ${workspaceName} on TaskForge`,
      `${inviterName} invited you to join the workspace "${workspaceName}" on TaskForge.\n\nAccept your invitation: ${invitationLink(token)}\n\nThis invitation expires in ${env.INVITATION_TOKEN_TTL_DAYS} days.`,
    ),
  sendTaskAssignedEmail: (to, data) =>
    sendSmtpMail(
      to,
      `Task assigned: ${taskLabel(data)}`,
      `${data.actorDisplayName ?? 'A teammate'} assigned you ${taskLabel(data)}${contextLabel(data)}.\n\nOpen task: ${appLink(data.appPath)}`,
    ),
  sendTaskMentionEmail: (to, data) =>
    sendSmtpMail(
      to,
      `You were mentioned: ${taskLabel(data)}`,
      `${data.actorDisplayName ?? 'A teammate'} mentioned you in a comment on ${taskLabel(data)}${contextLabel(data)}.\n\nOpen task: ${appLink(data.appPath)}`,
    ),
  sendTaskDueReminderEmail: (to, data) =>
    sendSmtpMail(
      to,
      `Task due reminder: ${taskLabel(data)}`,
      `Reminder: ${taskLabel(data)}${contextLabel(data)} is due ${data.dueDate ?? 'soon'}.\n\nOpen task: ${appLink(data.appPath)}`,
    ),
};

export function createMailer(): Mailer {
  if (env.MAIL_PROVIDER === 'console') return consoleMailer;
  if (env.MAIL_PROVIDER === 'disabled') return disabledMailer;
  return smtpMailer;
}

export const mailer = createMailer();
