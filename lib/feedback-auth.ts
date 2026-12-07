// Server-side administrator authorization for the feedback triage dashboard.
// Never uses hardcoded credentials or default passwords; fails closed when unconfigured.

import { constantTimeEqual } from './google-calendar-crypto';
import type { MultiEnv } from './multiuser-auth';

export type FeedbackAdminEnv = MultiEnv & {
 FEEDBACK_ADMIN_EMAILS?: string;
 FEEDBACK_ADMIN_USER_IDS?: string;
 FEEDBACK_ATTACHMENTS_BUCKET?: R2Bucket;
 FEEDBACK_ADMIN_TELEGRAM_CHAT_ID?: string;
 GITHUB_FEEDBACK_TOKEN?: string;
 GITHUB_FEEDBACK_REPO?: string;
};

type AuthUser = { id: string; email?: string; verified?: number };

function parseAllowlist(raw: string | undefined, lowercase: boolean): string[] {
 if (!raw || typeof raw !== 'string') return [];
 return raw
  .split(',')
  .map(entry => (lowercase ? entry.trim().toLowerCase() : entry.trim()))
  .filter(entry => entry.length > 0);
}

function matchesAnyConstantTime(candidate: string, allowlist: readonly string[]): boolean {
 if (!candidate || allowlist.length === 0) return false;
 let matched = false;
 for (const allowed of allowlist) {
  if (constantTimeEqual(candidate, allowed)) matched = true;
 }
 return matched;
}

export function isFeedbackAdminUser(user: AuthUser | null | undefined, env: FeedbackAdminEnv): boolean {
 if (!user || !user.id || user.verified !== 1) return false;
 const allowedIds = parseAllowlist(env.FEEDBACK_ADMIN_USER_IDS, false);
 const allowedEmails = parseAllowlist(env.FEEDBACK_ADMIN_EMAILS, true);
 if (allowedIds.length === 0 && allowedEmails.length === 0) return false;

 const idMatch = matchesAnyConstantTime(user.id, allowedIds);
 const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
 const emailMatch = matchesAnyConstantTime(email, allowedEmails);
 return idMatch || emailMatch;
}
