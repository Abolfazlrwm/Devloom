import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RefreshScheduler } from '../src/core/refreshScheduler';

describe('RefreshScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('collapses a burst of requests into one run after the quiet period', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const scheduler = new RefreshScheduler({ delayMs: 2000, isBusy: () => false, run });
    scheduler.request();
    await vi.advanceTimersByTimeAsync(1500);
    scheduler.request();
    await vi.advanceTimersByTimeAsync(1500);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('retries a request that lands during a running analysis (regression: change dropped)', async () => {
    let busy = true;
    const run = vi.fn().mockResolvedValue(undefined);
    const scheduler = new RefreshScheduler({ delayMs: 2000, isBusy: () => busy, run });

    scheduler.request();
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).not.toHaveBeenCalled();
    expect(scheduler.isPending).toBe(true); // re-armed, not forgotten

    busy = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(scheduler.isPending).toBe(false);
  });

  it('never overlaps runs', async () => {
    let busy = false;
    let release: () => void = () => undefined;
    const run = vi.fn(() => {
      busy = true;
      return new Promise<void>((resolve) => {
        release = () => {
          busy = false;
          resolve();
        };
      });
    });
    const scheduler = new RefreshScheduler({ delayMs: 100, isBusy: () => busy, run });

    scheduler.request();
    await vi.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(1);

    scheduler.request(); // a change while the first run is in flight
    await vi.advanceTimersByTimeAsync(500);
    expect(run).toHaveBeenCalledTimes(1);

    release();
    await vi.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does nothing after dispose', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const scheduler = new RefreshScheduler({ delayMs: 100, isBusy: () => false, run });
    scheduler.request();
    scheduler.dispose();
    scheduler.request();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).not.toHaveBeenCalled();
    expect(scheduler.isPending).toBe(false);
  });
});
