import { Directive, ElementRef, OnDestroy, afterRenderEffect, effect, inject, input } from '@angular/core';

// The hover label, in place of the browser's own title tooltip: the navbar's small dark box
// (nn-tip, theme.css), under the element, or above it when there's no room below.
//
//   <button type="button" nnTip="Sort: Newest first" aria-label="Sort: Newest first">…</button>
//   <span class="title" [nnTip]="book.title">{{ book.title }}</span>
//
// It shows on hover with a mouse (not on touch screens, where a tap would leave it standing)
// and on keyboard focus, and goes on leaving, a press, Escape, scroll or resize. There is
// one box for the whole page, a manual popover, so it lies in the browser's top layer: a
// scroll area or overflow: hidden can't clip it, it shows over an open dialog, and it never
// takes the element's own ::before or ::after.
// The box is for the eyes only. An element with no name of its own (an icon-only button
// without aria-label or text) gets the words as its aria-label, as a title gave it before.
// An empty value shows nothing.
@Directive({
  selector: '[nnTip]',
  standalone: true,
  host: {
    '(mouseenter)': 'onPointer()',
    '(mouseleave)': 'hide()',
    '(focusin)': 'onFocus()',
    '(focusout)': 'hide()',
    '(pointerdown)': 'hide()',
    '(keydown.escape)': 'hide()',
  },
})
export class TipDirective implements OnDestroy {
  readonly nnTip = input<string | null | undefined>('');

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  /** The aria-label this directive set, so it can follow the words and isn't mistaken for
   *  the element's own */
  private ownLabel: string | null = null;

  constructor() {
    // After rendering, so the element's own text is there to check
    afterRenderEffect(() => this.nameHost(this.text()));
    // New words while it shows: the box follows
    effect(() => {
      const text = this.text();
      if (shownFor === this) text ? place(this.host, text) : this.hide();
    });
  }

  private text(): string {
    return (this.nnTip() ?? '').trim();
  }

  onPointer(): void {
    if (matchMedia('(hover: hover)').matches) this.show();
  }

  onFocus(): void {
    if (this.host.matches(':focus-visible')) this.show();
  }

  private show(): void {
    const text = this.text();
    if (!text) return;
    shownFor = this;
    place(this.host, text);
  }

  hide(): void {
    if (shownFor !== this) return;
    shownFor = null;
    hideBox();
  }

  ngOnDestroy(): void {
    this.hide();
  }

  // Give a nameless element the words as its name (a title did that); leave its own alone
  private nameHost(text: string): void {
    const label = this.host.getAttribute('aria-label');
    if (label !== null && label !== this.ownLabel) return;
    const named = this.host.hasAttribute('aria-labelledby') || !!this.host.textContent?.trim();
    if (text && !named) {
      this.host.setAttribute('aria-label', text);
      this.ownLabel = text;
    } else if (this.ownLabel !== null) {
      this.host.removeAttribute('aria-label');
      this.ownLabel = null;
    }
  }
}

// ---------- The one box, shared by every nnTip ----------

const GAP = 6; // --nn-tip-gap
const EDGE = 8; // kept from the window's edges

let box: HTMLElement | null = null;
let shownFor: TipDirective | null = null;

function theBox(): HTMLElement {
  if (box) return box;
  box = document.createElement('div');
  box.className = 'nn-tip';
  box.setAttribute('popover', 'manual');
  box.setAttribute('aria-hidden', 'true');
  document.body.appendChild(box);
  // Fixed to the window, so it would drift from its element: it goes instead
  const away = () => {
    shownFor = null;
    hideBox();
  };
  window.addEventListener('scroll', away, { capture: true, passive: true });
  window.addEventListener('resize', away, { passive: true });
  return box;
}

function place(host: HTMLElement, text: string): void {
  const tip = theBox();
  tip.textContent = text;
  if (!tip.matches(':popover-open')) tip.showPopover();
  // Shown again, so it's above anything opened since (a dialog): the top layer is in order
  else {
    tip.hidePopover();
    tip.showPopover();
  }
  const at = host.getBoundingClientRect();
  const size = tip.getBoundingClientRect();
  const below = at.bottom + GAP;
  const top = below + size.height <= window.innerHeight - EDGE ? below : at.top - GAP - size.height;
  const left = Math.min(
    Math.max(at.left + at.width / 2 - size.width / 2, EDGE),
    window.innerWidth - EDGE - size.width,
  );
  tip.style.top = `${Math.max(top, EDGE)}px`;
  tip.style.left = `${Math.max(left, EDGE)}px`;
}

function hideBox(): void {
  if (box?.matches(':popover-open')) box.hidePopover();
}
