import { Directive, ElementRef, Input, OnChanges, Renderer2 } from '@angular/core';

// The filled navbar icons (#206) have three tones: the outline in the text colour, and
// gold, tan and light areas (--icon-gold, --icon-tan, --icon-light). A mask (the theme's
// nn-icon-* classes) draws only one colour, so for these icons this puts the drawing
// from the combined sheet inside the <i> as an inline SVG. The <i> keeps its classes,
// so the size and colour rules written for it still apply. Other icons (Bootstrap, and
// Friends, which has no filled version yet) are left as they are.
// Use: <i class="bi {{ item.icon }}" [nnIcon]="item.icon"></i>
const FILLED = new Set(['home', 'library', 'explore', 'challenges', 'mybooks', 'admin', 'search', 'notification']);
const SHEET = '/assets/images/nav-bar/filled/nn-icons.svg';

@Directive({ selector: '[nnIcon]' })
export class NnIconDirective implements OnChanges {
  @Input() nnIcon = '';
  private svg: SVGSVGElement | null = null;

  constructor(
    private el: ElementRef<HTMLElement>,
    private renderer: Renderer2,
  ) {}

  ngOnChanges(): void {
    const host = this.el.nativeElement;
    if (this.svg) {
      this.renderer.removeChild(host, this.svg);
      this.svg = null;
    }
    this.renderer.removeClass(host, 'nn-icon--filled');

    const name = this.nnIcon?.startsWith('nn-icon-') ? this.nnIcon.slice('nn-icon-'.length) : '';
    if (!FILLED.has(name)) return;

    const svg = this.renderer.createElement('svg', 'svg') as SVGSVGElement;
    this.renderer.setAttribute(svg, 'class', 'nn-icon-svg');
    this.renderer.setAttribute(svg, 'aria-hidden', 'true');
    this.renderer.setAttribute(svg, 'focusable', 'false');
    const use = this.renderer.createElement('use', 'svg');
    this.renderer.setAttribute(use, 'href', `${SHEET}#nn-${name}`);
    this.renderer.appendChild(svg, use);
    this.renderer.appendChild(host, svg);
    this.renderer.addClass(host, 'nn-icon--filled');
    this.svg = svg;
  }
}
