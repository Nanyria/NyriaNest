import { ChangeDetectionStrategy, Component } from '@angular/core';

// The plank under a shelf, with its rounded ends. Used by app-shelf and app-title-shelf, which
// set its height (--plank-height) and how far it goes in over what stands beside it
// (--plank-reach-left, --plank-reach-right). What is put in it lies on its front.
@Component({
  selector: 'app-plank',
  standalone: true,
  template: `
    <span class="plank__wood" aria-hidden="true"></span>
    <span class="plank__end plank__end--left" aria-hidden="true"></span>
    <span class="plank__end plank__end--right" aria-hidden="true"></span>
    <div class="plank__front"><ng-content></ng-content></div>
  `,
  styleUrls: ['./plank.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlankComponent {}
