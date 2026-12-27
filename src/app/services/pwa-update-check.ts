/** Coordinates explicit SW checks without overlapping requests or duplicate notices.
 * This module is independent of the browser and Angular for regression tests. */
export class PwaUpdateCheck {
  private lastCheck = -Infinity;
  private checking = false;
  private ready = false;
  private disposed = false;

  constructor(
    private readonly checkForUpdate: () => Promise<boolean>,
    private readonly notifyReady: () => void,
    private readonly now: () => number = Date.now,
    private readonly minimumInterval = 15000,
  ) {}

  markReady(): void {
    if (this.disposed || this.ready) return;
    this.ready = true;
    this.notifyReady();
  }

  async check(eligible: boolean): Promise<void> {
    if (!eligible || this.disposed || this.checking || this.ready ||
        this.now() - this.lastCheck < this.minimumInterval) return;
    this.lastCheck = this.now();
    this.checking = true;
    try {
      if (await this.checkForUpdate()) this.markReady();
    } catch {
      // Offline or a worker error is transient; retry during a later visible check.
    } finally {
      this.checking = false;
    }
  }

  dispose(): void {
    this.disposed = true;
  }
}
