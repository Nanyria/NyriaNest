import { ChangeDetectionStrategy, Component } from '@angular/core';

// Settings' Delete account section. Not built yet (#90): the button is disabled and says
// what deleting will do. The host is the section.
@Component({
  selector: 'section[app-settings-delete]',
  standalone: true,
  templateUrl: './settings-delete.component.html',
  styleUrls: ['../settings-shared.css', './settings-delete.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class SettingsDeleteComponent {}
