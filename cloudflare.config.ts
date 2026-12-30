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
// Independent, opt-in placement experiment. Never change the existing
// deployment's placement just by enabling V3 or the adaptive reader.
const placementExperiment=flags.PN_PLACEMENT_EXPERIMENT;
if(placementExperiment!==undefined&&!['edge','smart','singapore'].includes(placementExperiment))
  throw Error("PN_PLACEMENT_EXPERIMENT must be edge, smart or singapore");
const experimentPlacement=placementExperiment==="singapore"?{region:"aws:ap-southeast-1"} as const:
  placementExperiment==="smart"?{mode:"smart"} as const:placementExperiment==="edge"?{mode:"off"} as const:undefined;
const idle=flags.PN_RELAY_IDLE_SECONDS??"900";
if(!/^\d{3,5}$/.test(idle)||Number(idle)<300||Number(idle)>21600)throw Error("PN_RELAY_IDLE_SECONDS must be 300–21600");
const shards=flags.PN_RELAY_SHARDS??"1";
if(!/^(?:[1-9]|1[0-6])$/.test(shards))throw Error("PN_RELAY_SHARDS must be 1–16");
const fleetBindings={
  ...(flags.PN_SERVERLESS==="1"?{SERVERLESS_V3:bindings.text("true"),SERVERLESS_IDLE:bindings.text(idle),RELAY_INSTANCE_COUNT:bindings.text(shards)}:{}),
  ...(flags.PN_FLEET==="1"?{FLEET_KEY:bindings.secret()}:{}),
  ...(flags.PN_FLEET_DNS==="1"?{FLEET_DNS_ZONE:bindings.secret(),FLEET_DNS_SUFFIX:bindings.secret(),FLEET_DNS_TOKEN:bindings.secret()}:{}),
  ...(flags.PN_FLEET_PROVIDER==="1"?{FLEET_PROVISION_URL:bindings.secret(),FLEET_PROVISION_KEY:bindings.secret()}:{}),
  ...(flags.PN_BATCHING==="1"?{ACCOUNT_BATCHING:bindings.text("true")} : {}),
  ...(flags.PN_IPV6_RETRY==="1"?{VPN_IPV6_RETRY:bindings.text("true")} : {}),
  ...(flags.PN_PRECONNECT_FALLBACK==="1"?{VPN_PRECONNECT_FALLBACK:bindings.text("true")} : {})
};
export default defineConfig({
  containers:testing?[]:[relay],
  worker: {
    name: "pn-worker",
    compatibilityDate: "2026-12-17",
    entrypoint,
    ...(experimentPlacement?{placement:experimentPlacement}:{}),
    exports:{AccountShard:exports.durableObject({storage:"sqlite"}),PnRelay:exports.durableObject({storage:'sqlite',...(testing?{}:{container:relay})})},
    observability: { enabled: true, logs: { enabled: true }, traces: { enabled: true, headSamplingRate: 0.05 }, issues: { enabled: true } },
    triggers: [triggers.scheduled({schedule:"*/5 * * * *"})],
    env: {
      // The fleet and admission batching are independent, opt-in deployments.
      ...fleetBindings,
      RELAY_VCPU: bindings.text("0.25"),
      RELAY_MEMORY_MIB: bindings.text("512"),
      RELAY_DISK_MB: bindings.text("2000"),
      RELAY_IDLE_TIMEOUT_SECONDS: bindings.text("900"),
      RELAY_MAX_CONNECTIONS: bindings.text("512"),
      RELAY_MAX_TLS_HANDSHAKES: bindings.text("32"),
      RELAY_MAX_CONNECTIONS_PER_IP: bindings.text("auto"),
      RELAY_SHUTDOWN_TIMEOUT_SECONDS: bindings.text("25"),
      GATEWAY_MODE:bindings.text("disabled"),
      PORTAL_DB: bindings.d1({name:"pn-worker-portal"}),
      PORTAL_ORIGIN:bindings.text("https://worker.kh-host.site"),
      PORTAL_ADMIN_USERNAME:bindings.secret(),
      PORTAL_ADMIN_PASSWORD:bindings.secret(),
      TELEGRAM_CLIENT_ID:bindings.secret(),
      TELEGRAM_CLIENT_SECRET:bindings.secret(),
      PROVISION_ORIGIN:bindings.text(""),
      PROVISION_TOKEN:bindings.secret(),
      CONTAINER_ORIGIN:bindings.text(""),
      CONTAINER_ADMIN_PASSWORD:bindings.secret(),
      KHPAY_MODE: bindings.text("live"),
      KHPAY_WEBHOOK_SECRET:bindings.secret(),
      KHPAY_API_KEY:bindings.secret(),
    },
  },
});
