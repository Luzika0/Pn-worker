import { bindings, defineConfig, triggers, defineContainer, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// Unit tests mock the private probe. Avoid compiling Rust in Vitest pool startup.
const testing = (globalThis as {process?:{env?:{VITEST?:string}}}).process?.env?.VITEST === "true";
const relay = defineContainer({
  name:"pn-worker-udp",
  schedulingPolicy:"durable-object",
  images:{base:{dockerfile:"./Dockerfile"}},
});
export default defineConfig({
  containers:testing?[]:[relay],
  worker: {
    name: "pn-worker",
    compatibilityDate: "2026-12-17",
    entrypoint,
    exports:{PnRelay:exports.durableObject({storage:'sqlite',...(testing?{}:{container:relay})})},
    observability: { enabled: true, logs: { enabled: true }, traces: { enabled: true, headSamplingRate: 0.05 }, issues: { enabled: true } },
    triggers: [triggers.scheduled({schedule:"*/5 * * * *"})],
    env: {
      RELAY_VCPU: bindings.text("0.25"),
      RELAY_MEMORY_MIB: bindings.text("512"),
      RELAY_DISK_MB: bindings.text("2000"),
      RELAY_IDLE_TIMEOUT_SECONDS: bindings.text("900"),
      RELAY_MAX_CONNECTIONS: bindings.text("512"),
      RELAY_MAX_TLS_HANDSHAKES: bindings.text("32"),
      RELAY_MAX_CONNECTIONS_PER_IP: bindings.text("48"),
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
      PAYWAY_MODE:bindings.text("disabled"),
      PAYWAY_MERCHANT_ID:bindings.secret(),
      PAYWAY_API_KEY:bindings.secret(),
    },
  },
});

