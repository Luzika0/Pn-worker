// Retry only the private upgrade. No credential or user packet has been sent yet.
export async function openRelay(
  attempt: (signal: AbortSignal) => Promise<Response>,
  delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
): Promise<Response> {
  const deadline = Date.now() + 18000;
  for (let i = 0; i < 24; i++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    let response: Response | undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, 3000));
    try {
      response = await attempt(controller.signal);
    } catch (error) {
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
    if (i < 23) await delay(Math.min(200 * (i + 1), 1000, Math.max(0, deadline - Date.now())));
  }
  throw Error("Relay listener unavailable");
}
