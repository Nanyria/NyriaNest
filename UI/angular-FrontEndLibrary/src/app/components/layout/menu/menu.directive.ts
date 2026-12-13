import { Directive, ElementRef, HostListener, inject, input } from '@angular/core';

// The ⋯ / ⋮ menu on a row or card: a popover, so it opens in the browser's top layer
// and a scroll area can't clip it or make the page scroll.
//
//   <button #menuButton [attr.popovertarget]="'x-menu-' + id">⋯</button>
//   <div class="nn-menu nn-panel" popover [id]="'x-menu-' + id" [nnMenu]="menuButton">…</div>
//
// It places the menu under its button, or above it when there's less than
// nnMenuRoom px below the button, closes once an action is picked, and closes on
// scroll or resize, because it's fixed to the window and would drift from its button.
// With [nnMenuKeepOpen]="true" a click inside doesn't close it (a multi-select, #136):
// Escape, a click outside or the button closes it, as for any popover.
// With [nnMenuFit]="true" (a long list) it opens below unless there's more room above,
// and is as tall as that room at most, scrolling inside (give it overflow-y: auto).
@Directive({
  selector: '[nnMenu]',
  standalone: true,
})
export class MenuDirective {
  readonly nnMenu = input.required<HTMLElement>(); // the button that opens it
  readonly nnMenuRoom = input(180);
  readonly nnMenuKeepOpen = input(false);
  readonly nnMenuFit = input(false);

  private readonly menu: HTMLElement = inject(ElementRef).nativeElement;

  @HostListener('beforetoggle', ['$event'])
  place(event: ToggleEvent): void {
    if (event.newState !== 'open') return;
    const r = this.nnMenu().getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const openUp = this.nnMenuFit()
      ? below < this.nnMenuRoom() && above > below
      : r.bottom > window.innerHeight - this.nnMenuRoom();
    if (this.nnMenuFit()) this.menu.style.maxHeight = `${openUp ? above : below}px`;
    this.menu.style.right = `${document.documentElement.clientWidth - r.right}px`;
    this.menu.style.top = openUp ? 'auto' : `${r.bottom + 4}px`;
    this.menu.style.bottom = openUp ? `${window.innerHeight - r.top + 4}px` : 'auto';
  }

  @HostListener('click')
  closeOnPick(): void {
    if (!this.nnMenuKeepOpen()) this.close();
  }

  @HostListener('window:scroll')
  @HostListener('window:resize')
  close(): void {
    if (this.menu.matches(':popover-open')) this.menu.hidePopover();
  }
}
