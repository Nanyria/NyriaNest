import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FormControl } from '@angular/forms';
import { epubFileError } from '../../../../Helpers/book-form';

// The Add book page's EPUB field: a drop area, the picked or rejected file, or
// (edit mode) the file the book already has. The form stays with the page: the
// picker sets the two controls it's given, and the page saves what they hold.
// Only shown for e-books, so picking another type throws its state away.
@Component({
  selector: 'app-epub-picker',
  standalone: true,
  templateUrl: './epub-picker.component.html',
  styleUrls: ['../file-drop.css', './epub-picker.component.css'],
  // Reads the controls' state (dirty, touched, invalid), which signals don't track
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class EpubPickerComponent {
  readonly fileControl = input.required<FormControl<File | null>>();
  // Edit mode: the admin removed the stored file; it's deleted on save
  readonly removeStoredControl = input.required<FormControl<boolean>>();
  readonly isEdit = input(false);
  // Edit mode: what the book has on the server right now
  readonly hasStored = input(false);
  readonly storedName = input<string | null>(null);
  readonly storedSize = input<number | null>(null);

  isDragging = false;
  rejectedName = '';
  error = '';

  get file(): File | null {
    return this.fileControl().value;
  }

  get removeStored(): boolean {
    return this.removeStoredControl().value;
  }

  get showRequired(): boolean {
    const control = this.fileControl();
    return control.invalid && (control.dirty || control.touched);
  }

  onSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.take(input.files?.[0] ?? null);
    input.value = ''; // lets the same file be picked again after Remove
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault(); // required, otherwise the browser never fires drop
    this.isDragging = true;
  }

  onDragLeave(): void {
    this.isDragging = false;
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging = false;
    this.take(event.dataTransfer?.files?.[0] ?? null);
  }

  remove(): void {
    this.fileControl().setValue(null);
    this.clearError();
  }

  // Edit mode: nothing is deleted until the admin saves
  setRemoveStored(remove: boolean): void {
    const control = this.removeStoredControl();
    control.setValue(remove);
    control.markAsDirty();
  }

  formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  private take(file: File | null): void {
    if (!file) return;
    const control = this.fileControl();
    const error = epubFileError(file);
    if (error) {
      this.error = error;
      this.rejectedName = file.name;
      control.setValue(null);
      return;
    }
    this.clearError();
    control.setValue(file);
    control.markAsDirty();
  }

  private clearError(): void {
    this.error = '';
    this.rejectedName = '';
  }
}
