import { bindings, defineConfig, triggers, defineContainer, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// Unit tests mock the private probe. Avoid compiling Rust in Vitest pool startup.
const testing = (globalThis as {process?:{env?:{VITEST?:string}}}).process?.env?.VITEST === "true";
const relay = defineContainer({
  name:"pn-worker-udp",
  schedulingPolicy:"durable-object",
  images:{base:{dockerfile:"./Dockerfile"}},
});
const flags=(globalThis as {process?:{env?:Record<string,string>}}).process?.env??{};
// Sandbox always uses an isolated Worker, database and private bucket.
const stage=flags.PN_PAY==="sandbox";
const payments=stage||flags.PN_PAY==="live";
const stageOrigin=flags.PN_STAGE_ORIGIN??"";
if(stage&&(!/^https:\/\/[a-z0-9.-]+$/.test(stageOrigin)||stageOrigin==="https://worker.kh-host.site"))throw Error("Set PN_STAGE_ORIGIN to the isolated staging origin");
const payBindings=payments?{
        PAY_MODE:bindings.text(stage?"sandbox":"live"),
        PAY_AUTO_FULFILL:bindings.text(!stage&&flags.PN_PAY_AUTO_FULFILL==="true"?"true":"false"),
        PAY_VERIFIED_MERCHANTS:bindings.text(stage?"":flags.PN_PAY_VERIFIED_MERCHANTS??""),
        PAY_MANUAL_ENABLED:bindings.text(flags.PN_PAY_MANUAL==="false"?"false":"true"),
        PAY_KHPAY_FALLBACK:bindings.text(flags.PN_PAY_KHPAY==="true"?"true":"false"),
        PAY_RECEIPTS:bindings.r2({name:stage?"pn-pay-stage-receipts":"pn-pay-receipts"}),
        PAY_ABA_KEYS:bindings.secret(),PAY_WRAP_KEY:bindings.secret(),
        PAY_DESTINATIONS:bindings.text(flags.PN_PAY_DESTINATIONS??""),
      }:{};
const fleetBindings=stage?{}:{
  ...(flags.PN_FLEET==="1"?{FLEET_KEY:bindings.secret()}:{}),
  ...(flags.PN_FLEET_DNS==="1"?{FLEET_DNS_ZONE:bindings.secret(),FLEET_DNS_SUFFIX:bindings.secret(),FLEET_DNS_TOKEN:bindings.secret()}:{}),
  ...(flags.PN_FLEET_PROVIDER==="1"?{FLEET_PROVISION_URL:bindings.secret(),FLEET_PROVISION_KEY:bindings.secret()}:{}),
  ...(flags.PN_BATCHING==="1"?{ACCOUNT_BATCHING:bindings.text("true")}:{})
};
export default defineConfig({
  containers:testing||stage?[]:[relay],
  worker: {
    name: stage?"pn-worker-pay-stage":"pn-worker",
    compatibilityDate: "2026-12-17",
    entrypoint,
    exports:{AccountShard:exports.durableObject({storage:"sqlite"}),PnRelay:exports.durableObject({storage:'sqlite',...(testing||stage?{}:{container:relay})})},
    observability: { enabled: true, logs: { enabled: true }, traces: { enabled: true, headSamplingRate: 0.05 }, issues: { enabled: true } },
    triggers: [triggers.scheduled({schedule:"*/5 * * * *"})],
    env: {
      // The fleet and admission batching are independent, opt-in deployments.
      ...fleetBindings,
      ...payBindings,
      RELAY_VCPU: bindings.text("0.25"),
      RELAY_MEMORY_MIB: bindings.text("512"),
      RELAY_DISK_MB: bindings.text("2000"),
      RELAY_IDLE_TIMEOUT_SECONDS: bindings.text("900"),
      RELAY_MAX_CONNECTIONS: bindings.text("512"),
      RELAY_MAX_TLS_HANDSHAKES: bindings.text("32"),
      RELAY_MAX_CONNECTIONS_PER_IP: bindings.text("auto"),
      RELAY_SHUTDOWN_TIMEOUT_SECONDS: bindings.text("25"),
      GATEWAY_MODE:bindings.text("disabled"),
      PORTAL_DB: bindings.d1(stage?{name:"pn-pay-stage"}:{name:"pn-worker-portal"}),
      PORTAL_ORIGIN:bindings.text(stage?stageOrigin:"https://worker.kh-host.site"),
      PORTAL_ADMIN_USERNAME:bindings.secret(),
      PORTAL_ADMIN_PASSWORD:bindings.secret(),
      TELEGRAM_CLIENT_ID:bindings.secret(),
      TELEGRAM_CLIENT_SECRET:bindings.secret(),
      PROVISION_ORIGIN:bindings.text(""),
      PROVISION_TOKEN:bindings.secret(),
      CONTAINER_ORIGIN:bindings.text(""),
      CONTAINER_ADMIN_PASSWORD:bindings.secret(),
      KHPAY_MODE: bindings.text(stage?"disabled":"live"),
      KHPAY_WEBHOOK_SECRET:bindings.secret(),
      KHPAY_API_KEY:bindings.secret(),
    },
  },
});
