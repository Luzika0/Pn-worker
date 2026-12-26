type Attempt = (signal: AbortSignal) => Promise<Response>;
type Delay = (ms: number) => Promise<void>;
const sleep: Delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Retry only the private upgrade. No credential or user packet has been sent yet.
// A warm relay rejecting connections should not tie up a customer slot for
// the full cold-start timeout.
export async function openRelay(
  attempt: Attempt, delay = sleep, options: { warm?: boolean; signal?: AbortSignal } = {},
): Promise<Response> {
  const deadline = Date.now() + (options.warm ? 3000 : 18000);
  const attempts = options.warm ? 4 : 24;
  for (let i = 0; i < attempts; i++) {
    options.signal?.throwIfAborted();
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    let response: Response | undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, 3000));
    try {
      response = await attempt(options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal);
    } catch (error) {
      options.signal?.throwIfAborted();
      if (!controller.signal.aborted && (!(error instanceof Error) ||
          !/not listening|connection refused|connection reset|timed out|timeout|network connection lost/i.test(error.name+" "+error.message))) {
        throw error;
      }
    } finally {
      clearTimeout(timer);
    }
    if (response) {
      if (response.status === 101 && response.webSocket) return response;
      await response.body?.cancel().catch(() => {});
      if (![502, 503, 504].includes(response.status)) throw Error("Relay upgrade rejected");
    }
    if (i + 1 < attempts) {
      options.signal?.throwIfAborted();
      const pause = options.warm ? 50 * 2 ** i + Math.floor(Math.random() * 50) : Math.min(200 * (i + 1), 1000);
      await delay(Math.min(pause, Math.max(0, deadline - Date.now())));
    }
  }
  throw Error(options.warm ? "Relay upgrade unavailable" : "Relay listener unavailable");
}

// One real WebSocket upgrade tests cold readiness. Only its owner gets that
// socket. Followers await a void promise and always open their own sockets.
// A disconnected leader cannot cancel the shared startup for other customers.
export class RelayListener {
  private warming?: Promise<void>;
  private ready = false;

  async connect(running: boolean, start: () => Promise<void>, attempt: Attempt,
                signal?: AbortSignal, delay = sleep): Promise<Response> {
    signal?.throwIfAborted();
    let first: Response | undefined;
    if (!this.warming && (!running || !this.ready)) {
      this.ready = false;
      this.warming = (async () => {
        await start();
        first = await openRelay(attempt, delay);
        this.ready = true;
      })().finally(() => { this.warming = undefined; });
    }
    if (this.warming) await this.warming;
    const result = first ?? await openRelay(attempt, delay, { warm: true, signal });
    if (signal?.aborted) {
      const ws = result.webSocket!;
      ws.accept();
      ws.close(1000, "cancelled");
      signal.throwIfAborted();
    }
    return result;
  }
}
