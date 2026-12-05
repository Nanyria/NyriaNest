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
@Directive({
  selector: '[nnMenu]',
  standalone: true,
})
export class MenuDirective {
  readonly nnMenu = input.required<HTMLElement>(); // the button that opens it
  readonly nnMenuRoom = input(180);

  private readonly menu: HTMLElement = inject(ElementRef).nativeElement;

  @HostListener('beforetoggle', ['$event'])
  place(event: ToggleEvent): void {
    if (event.newState !== 'open') return;
    const r = this.nnMenu().getBoundingClientRect();
    const openUp = r.bottom > window.innerHeight - this.nnMenuRoom();
    this.menu.style.right = `${document.documentElement.clientWidth - r.right}px`;
    this.menu.style.top = openUp ? 'auto' : `${r.bottom + 4}px`;
    this.menu.style.bottom = openUp ? `${window.innerHeight - r.top + 4}px` : 'auto';
  }

  @HostListener('click')
  @HostListener('window:scroll')
  @HostListener('window:resize')
  close(): void {
    if (this.menu.matches(':popover-open')) this.menu.hidePopover();
  }
}
