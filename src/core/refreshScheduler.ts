/**
 * Debounced, non-overlapping refresh scheduling for auto-refresh.
 *
 * Bursts of `request()` calls collapse into one run after `delayMs` of
 * quiet. If a run is already in progress when the timer fires (`isBusy`),
 * the request is not dropped: it is re-armed and retried once the delay
 * elapses again, so a change made *during* an analysis still produces a
 * fresh verdict afterwards instead of leaving a stale one on screen.
 *
 * Framework-free so it can be unit-tested with fake timers; the VS Code
 * watcher supplies `isBusy` and `run`.
 */
export interface RefreshSchedulerOptions {
  /** Quiet period before a run, in milliseconds. */
  delayMs: number;
  /** True while a run (from any source) is in progress. */
  isBusy: () => boolean;
  /** The refresh itself. Failures are the callee's responsibility. */
  run: () => Promise<unknown>;
}

export class RefreshScheduler {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(private readonly options: RefreshSchedulerOptions) {}

  /** True while a run is scheduled but has not started yet. */
  get isPending(): boolean {
    return this.timer !== undefined;
  }

  /** Requests a refresh; restarts the quiet period. */
  request(): void {
    if (this.disposed) return;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.fire();
    }, this.options.delayMs);
  }

  private async fire(): Promise<void> {
    if (this.disposed) return;
    if (this.options.isBusy()) {
      // Never stack on a running analysis, but never forget the change.
      this.request();
      return;
    }
    await this.options.run();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
