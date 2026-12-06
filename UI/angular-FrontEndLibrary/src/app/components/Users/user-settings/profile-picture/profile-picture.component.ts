import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  inject,
  model,
  output,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { UserActionsService } from '../../../../Services/user-actions.service';
import { ToastService } from '../../../../Services/toast.service';
import { PictureError, prepareProfilePicture } from '../../../../Helpers/profile-picture';
import { DEFAULT_PROFILE_PICTURE, PROFILE_PICTURES } from '../../../../Helpers/profile-pictures';

// Settings' profile picture: a preset or an upload, saved as soon as it's chosen, so it
// isn't part of the profile form. The host is the picture column and anchors the menu.
@Component({
  selector: 'app-profile-picture',
  standalone: true,
  templateUrl: './profile-picture.component.html',
  styleUrls: ['./profile-picture.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class ProfilePictureComponent {
  // The picture shown; the parent loads it, this component changes it
  readonly url = model.required<string>();
  // A new picture was saved (the parent updates the topbar avatar)
  readonly saved = output<string>();

  readonly profilePictures = PROFILE_PICTURES;
  pictureMenuOpen = false;
  pictureSaving = false;
  @ViewChild('pictureButton') private pictureButton?: ElementRef<HTMLButtonElement>;

  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly userActionsService = inject(UserActionsService);
  private readonly toast = inject(ToastService);

  togglePictureMenu(): void {
    this.pictureMenuOpen = !this.pictureMenuOpen;
    if (this.pictureMenuOpen) {
      // Into the menu, on the first picture, once it's rendered
      setTimeout(() =>
        this.host.nativeElement.querySelector<HTMLButtonElement>('.settings__picture')?.focus(),
      );
    }
  }

  closePictureMenu(returnFocus = false): void {
    if (!this.pictureMenuOpen) return;
    this.pictureMenuOpen = false;
    if (returnFocus) this.pictureButton?.nativeElement.focus();
  }

  choosePreset(url: string): void {
    this.closePictureMenu(true);
    if (url === this.url()) return;

    this.pictureSaving = true;
    this.userActionsService.updateUser({ profilePictureUrl: url }).subscribe({
      next: () => this.pictureSaved(url),
      error: (err: HttpErrorResponse) => this.pictureFailed(err),
    });
  }

  async onPictureFileChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again still fires
    this.closePictureMenu(true);
    if (!file) return;

    this.pictureSaving = true;
    try {
      const { blob, fileName } = await prepareProfilePicture(file);
      this.userActionsService.uploadProfilePicture(blob, fileName).subscribe({
        next: (response) => this.pictureSaved(response.result),
        error: (err: HttpErrorResponse) => this.pictureFailed(err),
      });
    } catch (err) {
      this.pictureSaving = false;
      this.toast.error(
        err instanceof PictureError ? err.message : "Your picture couldn't be uploaded. Please try again.",
        'image',
      );
    }
  }

  // An uploaded picture that's gone (or a broken URL) shows the default instead
  onPictureError(): void {
    this.url.set(DEFAULT_PROFILE_PICTURE);
  }

  private pictureSaved(url: string): void {
    this.pictureSaving = false;
    this.url.set(url);
    this.saved.emit(url);
    this.toast.success('Profile picture updated', 'image');
  }

  private pictureFailed(err: HttpErrorResponse): void {
    this.pictureSaving = false;
    const messages: string[] = err?.error?.errorMessages ?? [];
    this.toast.error(messages[0] ?? "Your picture couldn't be saved. Please try again.", 'image');
  }

  // Click outside the menu, or Escape, closes it
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.pictureMenuOpen && !this.host.nativeElement.contains(event.target as Node)) {
      this.closePictureMenu();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closePictureMenu(true);
  }
}
