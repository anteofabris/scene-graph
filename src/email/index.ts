import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createTransport } from 'nodemailer';
import { loadConfig } from '../config.js';

export async function sendPlanEmail(date: string): Promise<void> {
  const cfg = loadConfig();

  if (!cfg.smtpHost) throw new Error('SMTP_HOST is required for email delivery');
  if (!cfg.planEmailTo) throw new Error('PLAN_EMAIL_TO is required for email delivery');

  const mdPath = resolve(`./output/daily_plan_${date}.md`);
  if (!existsSync(mdPath)) {
    throw new Error(`Plan file not found: ${mdPath}. Run "plan --date=${date}" first.`);
  }

  const markdown = readFileSync(mdPath, 'utf-8');

  // Convert markdown to simple HTML for email
  const html = markdownToHtml(markdown);

  const transport = createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpSecure,
    auth: cfg.smtpUser
      ? { user: cfg.smtpUser, pass: cfg.smtpPass }
      : undefined,
  });

  const from = cfg.planEmailFrom || `ig-scene-engine <${cfg.smtpUser || 'noreply@localhost'}>`;

  const info = await transport.sendMail({
    from,
    to: cfg.planEmailTo,
    subject: `Daily Engagement Plan - ${date}`,
    text: markdown,
    html,
  });

  console.log(`Email sent: ${info.messageId}`);
  console.log(`  To: ${cfg.planEmailTo}`);
  console.log(`  Subject: Daily Engagement Plan - ${date}`);
}

function markdownToHtml(md: string): string {
  // Minimal markdown-to-HTML for email rendering
  let html = md
    // Headers
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    // Bold
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    // Italic
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // Horizontal rule
    .replace(/^---$/gm, '<hr>')
    // Unordered list items
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    // Ordered list items
    .replace(/^\d+\. (.+)$/gm, '<li>$1</li>')
    // Table rows (basic)
    .replace(/^\|(.+)\|$/gm, (_, content: string) => {
      if (content.includes('---')) return '';
      const cells = content.split('|').map((c: string) => `<td>${c.trim()}</td>`).join('');
      return `<tr>${cells}</tr>`;
    })
    // Line breaks for paragraphs
    .replace(/\n\n/g, '</p><p>')
    .replace(/\n/g, '<br>\n');

  return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 700px; line-height: 1.5;"><p>${html}</p></div>`;
}
