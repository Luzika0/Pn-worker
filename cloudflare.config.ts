import { bindings, defineConfig, triggers, defineContainer, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const relay = defineContainer({
  name:"pn-worker-udp",
  schedulingPolicy:"durable-object",
  images:{base:{dockerfile:"./Dockerfile"}},
  maxInstances:1,
});
export default defineConfig({
  containers:[relay],
  worker: {
    name: "pn-worker",
    compatibilityDate: "2026-12-17",
    entrypoint,
    exports:{PnRelay:exports.durableObject({storage:'sqlite',container:relay})},
    observability: { enabled: true, logs: { enabled: true }, traces: { enabled: true, headSamplingRate: 0.05 }, issues: { enabled: true } },
    triggers: [triggers.scheduled({schedule:"*/5 * * * *"})],
    env: {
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

