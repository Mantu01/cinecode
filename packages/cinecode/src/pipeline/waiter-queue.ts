/** FIFO wakeup queue ensuring concurrent waiters never overwrite each other. */
export class WaiterQueue {
  private readonly waiters: Array<() => void> = [];

  get pending(): number {
    return this.waiters.length;
  }

  wait(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  notifyOne(): void {
    const next = this.waiters.shift();
    next?.();
  }

  notifyAll(): void {
    while (this.waiters.length > 0) {
      this.waiters.shift()?.();
    }
  }
}
