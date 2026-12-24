# Dedicated Pn-worker Container

pn-worker-udp is a separate Cloudflare Container owned by Pn-worker. Rust sources and deployment assets are based on Luzika0/cloudlfare-container at c7ed4db0588fc6efb03813bb14d07d3ccb6ea786. No dependency on the previous deployment or PR 64 for starting this listener.

Deploy the Pn-worker project with Docker available and Cloudflare Containers enabled. Confirm the deployment plan names only the new Container. The singleton starts on demand with an isolated service UUID in Durable Object storage. The 15-minute idle timeout limits idle runtime. No keep-warm cron. Starting this service incurs Cloudflare usage.

From an authenticated administrator session on the portal origin run in the browser console:

    await fetch("/api/portal/admin/relay/probe",{method:"POST"}).then(r=>r.json())

The probe checks port 8080 only. Never put the internal service UUID in customer profiles. Public /ws remains closed. The Worker still needs the authenticated UDP stream adapter, shared quota admission and a separate managed-account authority before enabling service. The existing optional legacy portal admin adapter remains separate. Leave CONTAINER_ORIGIN empty to avoid managing old users.
