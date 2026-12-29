import {telegramOmitted} from './staging-integration-mode';
// Optional server-side GitHub Issue creation and Telegram admin alert helpers.
// Keeps all credentials server-side and never forwards user PII or private attachments.

import { appOrigin, type MultiEnv } from './multiuser-auth';
import { FEEDBACK_CATEGORY_LABELS, type FeedbackCategory } from './feedback-validation';

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function isGitHubFeedbackConfigured(env: MultiEnv): boolean {
 return Boolean(
  env.GITHUB_FEEDBACK_TOKEN &&
  env.GITHUB_FEEDBACK_REPO &&
  REPO_PATTERN.test(env.GITHUB_FEEDBACK_REPO.trim())
 );
}

export async function createGitHubIssue(
 env: MultiEnv,
 draft: { title: string; body: string; labels: string[] }
): Promise<{ issueNumber: number; issueUrl: string }> {
 const token = env.GITHUB_FEEDBACK_TOKEN?.trim();
 const repo = env.GITHUB_FEEDBACK_REPO?.trim();
 if (!token || !repo || !REPO_PATTERN.test(repo)) {
  throw new Error('GITHUB_INTEGRATION_NOT_CONFIGURED');
 }
 const response = await fetch(`https://api.github.com/repos/${repo}/issues`, {
  method: 'POST',
  headers: {
   Authorization: `Bearer ${token}`,
   Accept: 'application/vnd.github+json',
   'Content-Type': 'application/json',
   'X-GitHub-Api-Version': '2022-11-28',
   'User-Agent': 'Roozama-Staging-Feedback',
  },
  body: JSON.stringify({
   title: draft.title,
   body: draft.body,
   labels: draft.labels,
  }),
  signal: AbortSignal.timeout(10000),
 });
 if (!response.ok) {
  throw new Error(`GITHUB_ISSUE_CREATE_FAILED_${response.status}`);
 }
 const created = (await response.json()) as { number?: unknown; html_url?: unknown };
 if (typeof created.number !== 'number' || typeof created.html_url !== 'string') {
  throw new Error('GITHUB_ISSUE_RESPONSE_INVALID');
 }
 return { issueNumber: created.number, issueUrl: created.html_url };
}

export async function notifyAdminTelegramNewReport(
 env: MultiEnv,
 report: { reference: string; category: FeedbackCategory; createdAt: number }
): Promise<boolean> {
 if(telegramOmitted(env))return false;
 const botToken = env.TELEGRAM_BOT_TOKEN?.trim();
 const chatId = env.FEEDBACK_ADMIN_TELEGRAM_CHAT_ID?.trim();
 if (!botToken || !chatId) return false;

 let dashboardUrl = '/?page=settings';
 try {
  dashboardUrl = `${appOrigin(env)}/?page=settings&sub=admin`;
 } catch {
  return false;
 }

 const timestamp = new Date(report.createdAt).toISOString();
 const categoryLabel = FEEDBACK_CATEGORY_LABELS[report.category];
 // Strictly minimal notification: reference, category, submission time, and protected dashboard link only.
 const text = [
  'گزارش جدید در روزاما ثبت شد',
  `کد پیگیری: ${report.reference}`,
  `دسته: ${categoryLabel}`,
  `زمان ثبت: ${timestamp}`,
  `داشبورد مدیریت: ${dashboardUrl}`,
 ].join('\n');

 const endpoint = `https://api.telegram.org/bot${botToken}/sendMessage`;
 const send = () => fetch(endpoint, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  signal: AbortSignal.timeout(8000),
 });
 let response = await send();
 if (response.status === 429) {
  const seconds = Number(response.headers.get('Retry-After'));
  if (Number.isFinite(seconds) && seconds >= 1 && seconds <= 5) {
   await new Promise(resolve => setTimeout(resolve, seconds * 1000));
   response = await send();
  }
 }
 if (!response.ok) throw new Error('FEEDBACK_TELEGRAM_DELIVERY_FAILED');
 return true;
}
