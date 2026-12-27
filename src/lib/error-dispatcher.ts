// New reports are dropped when full, to keep the ones closest to the cause
export const MAX_ERROR_QUEUE_SIZE = 25;
export const RETRY_DELAY = 30 * 1000;

/**
 * Delivers error reports, one per request as the error endpoint requires.
 *
 * Reports are kept in memory and retried when they fail with a network error,
 * 408, 429 or 5xx. Any other status drops the report, including 403, which
 * means the monthly error quota is exhausted.
 */
export class ErrorDispatcher {
  private _queue: object[] = [];
  private _flushing: Promise<void> | undefined;
  private _retryTimer: ReturnType<typeof setTimeout> | undefined;

  // `send` resolves with the status code, or undefined when there's no response
  constructor(
    private readonly _send: (report: object) => Promise<number | undefined>
  ) {}

  // Resolves once delivery was attempted
  public add(report: object): Promise<void> {
    if (this._queue.length >= MAX_ERROR_QUEUE_SIZE) {
      console.warn("Aptabase: Error report queue is full. Dropping report.");
      return Promise.resolve();
    }

    this._queue.push(report);
    return this.flush();
  }

  // Reports added while a flush is running are sent by that same flush
  public flush(): Promise<void> {
    if (!this._flushing) {
      this._flushing = this._drain().then(() => {
        this._flushing = undefined;
      });
    }
    return this._flushing;
  }

  private async _drain(): Promise<void> {
    clearTimeout(this._retryTimer);

    while (this._queue.length > 0) {
      const status = await this._send(this._queue[0]);

      if (
        status === undefined ||
        status === 408 ||
        status === 429 ||
        status >= 500
      ) {
        console.warn(
          `Aptabase: Failed to send error report (${
            status ?? "no response"
          }). Will retry later.`
        );
        this._retryTimer = setTimeout(() => this.flush(), RETRY_DELAY);
        return;
      }

      if (status >= 300) {
        console.warn(
          `Aptabase: Failed to send error report (${status}). Will not retry.`
        );
      }
      this._queue.shift();
    }
  }
}
