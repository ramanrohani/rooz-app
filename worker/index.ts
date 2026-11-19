import {telegramRequest,runTelegram,type TelegramEnv} from '../lib/telegram';
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  async scheduled(_event: ScheduledController, env: Cloudflare.Env, ctx: ExecutionContext) { ctx.waitUntil(runTelegram(env as unknown as TelegramEnv).catch(()=>console.error("Telegram scheduled delivery failed"))); },
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    if(new URL(request.url).pathname==='/api/telegram')return telegramRequest(request,env as unknown as TelegramEnv);
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    const response=await runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
    const pathname=new URL(request.url).pathname;
    if(pathname==='/'||pathname==='/login'||pathname.startsWith('/api/')){
      const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store, max-age=0');headers.set('CDN-Cache-Control','no-store');headers.set('Cloudflare-CDN-Cache-Control','no-store');headers.set('Vary','Cookie');
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    }
    return response;
  },
};

export default worker;
