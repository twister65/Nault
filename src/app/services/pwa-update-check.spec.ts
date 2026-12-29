import { describe, expect, it } from 'vitest';
import { PwaUpdateCheck } from './pwa-update-check';

describe('PWA service worker explicit update checks', () => {
  it('notifies once when an explicit check finds an update, even without VERSION_READY', async () => {
    let calls = 0;
    let notices = 0;
    const monitor = new PwaUpdateCheck(async () => { calls++; return true; }, () => notices++);
    await monitor.check(true);
    monitor.markReady();
    await monitor.check(true);
    expect(calls).toBe(1);
    expect(notices).toBe(1);
  });

  it('does not check when hidden, offline or not controlled, and throttles retriggers', async () => {
    let clock = 0;
    let calls = 0;
    const monitor = new PwaUpdateCheck(async () => { calls++; return false; }, () => {}, () => clock);
    await monitor.check(false);
    expect(calls).toBe(0);
    await monitor.check(true);
    clock = 100;
    await monitor.check(true);
    expect(calls).toBe(1);
    clock = 15000;
    await monitor.check(true);
    expect(calls).toBe(2);
  });

  it('does not overlap pending checks, retries failures, and accepts a ready event before the response', async () => {
    let clock = 0;
    let calls = 0;
    let notices = 0;
    let reject!: (error: Error) => void;
    const monitor = new PwaUpdateCheck(() => {
      calls++;
      return calls === 1 ? new Promise<boolean>((_, fail) => { reject = fail; }) : Promise.resolve(true);
    }, () => notices++, () => clock);
    const pending = monitor.check(true);
    clock = 30000;
    await monitor.check(true);
    expect(calls).toBe(1);
    reject(new Error('offline'));
    await pending;
    const retry = monitor.check(true);
    monitor.markReady();
    await retry;
    expect(calls).toBe(2);
    expect(notices).toBe(1);
  });

  it('does not notify after teardown or late completion', async () => {
    let complete!: (updated: boolean) => void;
    let notices = 0;
    const monitor = new PwaUpdateCheck(() => new Promise<boolean>(resolve => { complete = resolve; }), () => notices++);
    const pending = monitor.check(true);
    monitor.dispose();
    complete(true);
    await pending;
    monitor.markReady();
    expect(notices).toBe(0);
  });
});
