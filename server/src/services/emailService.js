import nodemailer from 'nodemailer';
import { getConfig } from '../config/env.js';

/**
 * Checks whether an SMTP email provider is configured in environment variables.
 */
export function isEmailConfigured() {
  const { smtp } = getConfig();
  return Boolean(smtp.host && smtp.user && smtp.pass);
}

/**
 * Sends an email via configured SMTP provider.
 * Returns { sent: true, messageId } or { sent: false, status: 'failed' | 'unconfigured', reason }.
 * Never logs passwords or reset tokens.
 */
export async function sendEmail({ to, subject, text, html, customTransport = null }) {
  if (!customTransport && !isEmailConfigured()) {
    return {
      sent: false,
      status: 'unconfigured',
      reason: 'SMTP email provider is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS).',
    };
  }

  const { smtp } = getConfig();
  const transporter =
    customTransport ||
    nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
    });

  try {
    const info = await transporter.sendMail({
      from: smtp.from,
      to,
      subject,
      text,
      html,
    });
    return { sent: true, status: 'sent', messageId: info?.messageId || 'ok' };
  } catch (err) {
    return {
      sent: false,
      status: 'failed',
      reason: err?.message || 'Email delivery failed',
    };
  }
}
