export interface NetworkOptions {
    FASTEST_IP_ENABLED?: string;
    ADAPTIVE_TCP_ENABLED?: string;
    RELAY_INSTANCE_COUNT?: string;
}

// Route a member's connections consistently without storing identifiers or
// putting them in DO names. Preserve the existing singleton for bucket zero.
export function relayName(uuid: string, configured?: string) {
    const base = "pn-worker-udp-v1";
    if (!configured || !/^(?:[2-9]|1[0-6])$/.test(configured)) return base;
    let hash = 2166136261;
    for (const char of uuid.toLowerCase()) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    const bucket = (hash >>> 0) % Number(configured);
    return bucket ? base + "-" + bucket : base;
}
