import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { AbstractControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BIO_MAX_LENGTH, ProfileForm } from '../../../../Helpers/user-settings';
import { ProfilePictureComponent } from '../profile-picture/profile-picture.component';

// Settings' Profile section: picture, username, names and bio. The host is the section's
// <form>; Settings keeps the form, the save and the unsaved-changes check, and gives this
// the form's state.
@Component({
  selector: 'form[app-settings-profile]',
  standalone: true,
  templateUrl: './settings-profile.component.html',
  styleUrls: ['../settings-shared.css', './settings-profile.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule, RouterLink, ProfilePictureComponent],
})
export class SettingsProfileComponent {
  readonly form = input.required<ProfileForm>();
  readonly userName = input.required<string>();
  readonly saving = input.required<boolean>();
  // What the API said went wrong on the last save
  readonly apiErrors = input.required<string[]>();
  // Settings decides when a field's error shows (after leaving it, or after a save attempt)
  readonly showError = input.required<(control: AbstractControl) => boolean>();
  readonly pictureUrl = model.required<string>();

  readonly pictureSaved = output<string>();
  readonly fieldLeft = output<{ control: AbstractControl; event: FocusEvent }>();
  // Not "cancel": that's also a DOM event, and the picture's file input fires it
  readonly cancelled = output<void>();

  readonly bioMaxLength = BIO_MAX_LENGTH;
}
