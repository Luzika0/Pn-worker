import type { Merchant, PayEnv } from "./core";

// Only externally confirmed ABA merchant configurations can opt in.
// Public links, KHPay account probes and manually recorded observations cannot.
export function mayRelease(env: PayEnv, m: Pick<Merchant, "id" | "provider" | "enabled">) {
  return (
    env.PAY_MODE === "live" &&
    env.PAY_AUTO_FULFILL === "true" &&
    m.provider === "aba" &&
    m.enabled === 1 &&
    (env.PAY_VERIFIED_MERCHANTS ?? "").split(",").includes(m.id)
  );
}
