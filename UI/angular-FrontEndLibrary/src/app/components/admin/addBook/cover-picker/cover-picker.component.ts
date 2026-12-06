import { ChangeDetectionStrategy, Component, DestroyRef, OnDestroy, OnInit, inject, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CoverError, prepareCoverImage } from '../../../../Helpers/cover-image';
import { PreparedCover } from '../../../../Helpers/book-form';

// The Add book page's cover field: a pasted URL or a picked picture, never both
// (#37). The picked picture is shrunk here and uploaded by the page after the
// details are saved. The form stays with the page: the picker sets the two
// controls it's given; when the page empties the picture (after an upload),
// the preview goes too.
@Component({
  selector: 'app-cover-picker',
  standalone: true,
  templateUrl: './cover-picker.component.html',
  styleUrls: ['../file-drop.css', './cover-picker.component.css'],
  // Reads the controls' values, which signals don't track
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class CoverPickerComponent implements OnInit, OnDestroy {
  readonly fileControl = input.required<FormControl<PreparedCover | null>>();
  readonly urlControl = input.required<FormControl<string>>();
  // E-books also show the EPUB field, so the preview is a little smaller
  readonly compact = input(false);
  // True while a picked picture is being shrunk; the page waits before saving
  readonly preparing = output<boolean>();

  previewFailed = false;
  filePreview: string | null = null; // object URL of the picked picture
  isDragging = false;
  isPreparing = false;
  error = '';

  private destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    // Typing a URL drops a picked picture (picking one empties the URL)
    this.urlControl()
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((url) => {
        this.previewFailed = false;
        if ((url ?? '').trim() && this.file) this.remove();
      });
    // The picture emptied, here or by the page: the preview and any error go with it
    this.fileControl()
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((cover) => {
        if (cover) return;
        this.setFilePreview(null);
        this.error = '';
      });
  }

  ngOnDestroy(): void {
    this.setFilePreview(null);
  }

  get file(): PreparedCover | null {
    return this.fileControl().value;
  }

  get url(): string {
    return this.urlControl().value.trim();
  }

  // What the preview shows: the picked picture, otherwise the pasted URL
  get preview(): string {
    return this.filePreview ?? this.url;
  }

  onSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.take(input.files?.[0] ?? null);
    input.value = ''; // lets the same picture be picked again after Remove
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
    this.fileControl().setValue(null); // the subscription above clears the preview and error
  }

  // Shrinks the picture first (cover-image.ts); a picture that can't be used
  // leaves the cover as it was and says why
  private async take(file: File | null): Promise<void> {
    if (!file) return;
    this.error = '';
    this.setPreparing(true);
    try {
      const prepared = await prepareCoverImage(file);
      const control = this.fileControl();
      control.setValue({ ...prepared, name: file.name });
      control.markAsDirty();
      this.setFilePreview(URL.createObjectURL(prepared.blob));
      this.previewFailed = false;
      // A picture replaces a pasted URL
      if (this.url) {
        const url = this.urlControl();
        url.setValue('', { emitEvent: false });
        url.markAsDirty();
      }
    } catch (error) {
      this.error =
        error instanceof CoverError ? error.message : "Picture couldn't be read. Formats allowed: JPEG, PNG or WebP.";
    } finally {
      this.setPreparing(false);
    }
  }

  private setPreparing(preparing: boolean): void {
    this.isPreparing = preparing;
    this.preparing.emit(preparing);
  }

  private setFilePreview(url: string | null): void {
    if (this.filePreview) URL.revokeObjectURL(this.filePreview);
    this.filePreview = url;
  }
}
