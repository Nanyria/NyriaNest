import { Injectable, computed, signal } from '@angular/core';

// The in-app reader (#27) gives the book the whole window: while it's open the app
// shell hides its topbar and bottom bar. The reader's own bar can bring them back.
@Injectable({ providedIn: 'root' })
export class ReadingModeService {
  /** Set by the reader while it's open */
  readonly active = signal(false);
  /** The topbar and bottom bar shown again from the reader's bar */
  readonly appMenuShown = signal(false);

  /** The shell hides its bars */
  readonly hidesAppMenu = computed(() => this.active() && !this.appMenuShown());

  start(): void {
    this.appMenuShown.set(false);
    this.active.set(true);
  }

  stop(): void {
    this.active.set(false);
    this.appMenuShown.set(false);
  }
}
