import { afterNextRender, Directive, ElementRef, OutputEmitterRef, viewChild } from '@angular/core';

// The plumbing of a dialog the page shows with @if and removes on (closed):
//
//   <dialog #dialog class="… nn-panel--framed" (close)="onNativeClose()" (click)="onClick($event)">
//
//   export class LostDialogComponent extends ModalDialog<boolean> {
//     readonly closed = output<boolean>();
//     protected override readonly dismissed = false;   // what Esc, the backdrop or Cancel send
//     protected override busy() { return this.saving(); } // optional: the backdrop waits while saving
//   }
//
// It opens itself as a modal once rendered, and tells the page once, however it
// was closed (a button calling close(value), Esc or a click on the backdrop).
@Directive()
export abstract class ModalDialog<T> {
  protected readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** The page's (closed) output: the answer, or `dismissed` */
  abstract readonly closed: OutputEmitterRef<T>;

  /** What closing without an answer sends: Esc, the backdrop, Cancel */
  protected abstract readonly dismissed: T;

  /** While true, a click on the backdrop doesn't close the dialog (e.g. while saving) */
  protected busy(): boolean {
    return false;
  }

  private finished = false;

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  close(value: T): void {
    if (this.finished) return;
    this.finished = true;
    const dialog = this.dialog().nativeElement;
    if (dialog.open) dialog.close();
    this.closed.emit(value);
  }

  // Esc closes the native dialog by itself, before any button is pressed
  onNativeClose(): void {
    this.close(this.dismissed);
  }

  // The content fills the dialog, so a click on the dialog itself is the backdrop
  onClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement && !this.busy()) this.close(this.dismissed);
  }
}
