# Staging Telegram webhook cutover and rollback

Scope: `rooz-staging`, D1 `rooz-staging` (`025e94e3-8371-4dd3-8d61-b5f32070f355`), `https://therealraman.shop/api/telegram/webhook` only. Never use the Production bot token or change `raman.life`.

## Gate: evidence and approval before changing Telegram

1. Obtain read access to the running Staging Worker, D1, deployment history and logs. Record actual deployed revision, DB binding, Cron, Worker limits, recent errors and `telegram-last-poll*` counters. Diagnose the 120+ second case using timestamps and stage logs.
2. In a secure environment, call `getMe` and `getWebhookInfo` separately for the Staging and Production tokens. Record bot IDs/usernames, webhook URLs, pending counts, allowed update types, last errors and dates **without recording either token**. Abort if IDs match, either token is missing, or the Staging webhook points to an unexpected URL. Never call `getUpdates` against Production.
3. Identify an owner-authorized private Staging test chat. Obtain explicit owner approval for this exact cutover, including the verified Staging bot ID and endpoint. Do not send a live test message before that authorization.
4. Verify the GitHub Actions `staging` environment can run the deployment preflight. Confirm a distinct `TELEGRAM_WEBHOOK_SECRET` is present as a Staging Worker binding. Use the approved Cloudflare credential flow for initial provisioning. Use a random 1–256 character value from Telegram's allowed alphabet; never commit, print or paste it into logs. Confirm the Staging Worker has `DB`, `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` bindings.

Run these read-only checks in a trusted PowerShell session. Use the existing Staging token from its secure store. The command prompts without echoing it and emits only a short status for each call. Never paste the token into chat, terminal history or a URL in your browser.

```powershell
$secret = Read-Host 'Existing Staging bot token' -AsSecureString
$token = [System.Net.NetworkCredential]::new('', $secret).Password
try {
  foreach ($method in @('getMe', 'getWebhookInfo')) {
    try {
      $r = Invoke-RestMethod -Uri "https://api.telegram.org/bot$token/$method" -Method Post -MaximumRedirection 0 -TimeoutSec 15
      if ($method -eq 'getMe') {
        [pscustomobject]@{ Method=$method; Ok=$r.ok; BotId=$r.result.id }
      } else {
        $kind = if (!$r.result.url) { 'empty' } elseif ($r.result.url -ceq 'https://therealraman.shop/api/telegram/webhook') { 'staging' } else { 'unexpected' }
        [pscustomobject]@{ Method=$method; Ok=$r.ok; Endpoint=$kind; Pending=$r.result.pending_update_count }
      }
    } catch {
      [pscustomobject]@{ Method=$method; Ok=$false; HttpStatus=$_.Exception.Response.StatusCode.value__ }
    }
  }
} finally {
  Remove-Variable -Name token,secret,r -ErrorAction SilentlyContinue
}
```

Compare the Staging bot identity against the Production identity from the owner’s existing records. Share only the result of the comparison, the endpoint category, pending count, and HTTP error code if present.

## Prepare while polling is still active

1. Inspect remote migrations with `wrangler d1 migrations list rooz-staging --remote --config deployment/wrangler.staging.json`. Check the actual migration ledger and record a fresh Time Travel bookmark. Confirm the protected Staging release branch accepts the 0009 schema in its deployment preflight, then apply only the approved `0009_telegram_webhook_updates.sql` using an isolated migration directory. It creates the durable deduplication table. Do not point Wrangler at Production.
2. Push the tested branch through the existing `Deploy Cloudflare Worker` workflow. Verify its successful commit SHA and the live Worker revision. The new endpoint returns 503 while `mu_limits['telegram-webhook-active']` is absent or not 1, so polling continues by default.
3. From the authorized chat and with owner approval, collect a small polling baseline: Telegram update timestamp, Worker update/API timings, D1 save timing and time until the user sees the response. Compute p50/p95 separately for queue wait, Worker processing, Telegram API and end-to-end response. Read `getWebhookInfo` again before cutover and record pending count.

## Cutover: preserve the Telegram queue

1. Set `mu_limits['telegram-webhook-active']` to 1 in **Staging D1 only**, with `expires=0`, using the reviewed statement below. This stops new Cron polling; scheduled reminder jobs continue. Wait until `telegram-lease.expires=0` and no poll invocation is running. Do not treat a merely expired lease as proof of completion.

   ```sql
   INSERT INTO mu_limits(key,count,expires) VALUES('telegram-webhook-active',1,0)
   ON CONFLICT(key) DO UPDATE SET count=1,expires=0;
   ```
2. Call `setWebhook` for the verified Staging bot with URL `https://therealraman.shop/api/telegram/webhook`, the configured `secret_token`, `allowed_updates=["message","callback_query"]`, `max_connections=1` for initial ordering, and `drop_pending_updates=false`. Never request dropping updates. Verify `getWebhookInfo` returns the exact URL, expected allowed updates and pending count; inspect last error if it rises.
3. The webhook checks the secret header, Staging origin and D1 mode. It treats update IDs below the durable polling offset as already processed; newer IDs use permanent D1 deduplication rows. It returns 2xx only after the handler and completion marker commit. A duplicate in progress or a D1/handler failure gets 503 so Telegram can retry. Callback queries are acknowledged independently at ingress.
4. Exercise only the designated test chat: `/start`, menu/buttons, quick event create and repeat press, today, edit/delete, recurrence, partner reminder with an authorized partner test account, D1/API failure fixtures, and concurrent/duplicate updates. Check D1 state and Telegram output. Measure p50/p95 with at least 30 normal test interactions per simple path; separate network time from Worker time. Watch pending count, Worker exceptions and Cron logs. Do not send reminders to real users for testing.

## Rollback without losing queued updates

1. If webhook processing is unsafe, call `deleteWebhook` on the **verified Staging bot only** with `drop_pending_updates=false`. Verify `getWebhookInfo.url` is empty and record pending count. Do not reset the D1 offset or delete `mu_telegram_updates`.
2. Set `mu_limits['telegram-webhook-active']` to 0 in Staging D1 with the following statement. The next minute Cron resumes `getUpdates` with the durable offset and skips update IDs marked `done` by the webhook. Check that offset advances, pending count drains, and no duplicate event is created. Keep the webhook secret and deduplication table for investigation.

   ```sql
   INSERT INTO mu_limits(key,count,expires) VALUES('telegram-webhook-active',0,0)
   ON CONFLICT(key) DO UPDATE SET count=0,expires=0;
   ```
3. If the deployed Worker itself is faulty, redeploy the previously verified Staging revision through the authorized workflow after stopping the webhook as above. Production remains untouched.

Telegram documents `drop_pending_updates=false`, webhook retries on non-2xx, and mutual exclusion with `getUpdates` in the [Bot API](https://core.telegram.org/bots/api). Cloudflare documents remote [D1 migrations](https://developers.cloudflare.com/d1/wrangler-commands/) and their backups. A secret-setting action can deploy a Worker version immediately; coordinate it with the verified deployment workflow and do not use it as a cutover shortcut.
