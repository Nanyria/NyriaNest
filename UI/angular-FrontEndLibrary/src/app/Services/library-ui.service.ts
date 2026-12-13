import { Injectable, signal } from '@angular/core';

// Whether the library's filter panel is open, kept in one place like ConfirmService: the
// topbar's Filters button opens and closes it and shows the open tint, and the panel shows
// while it's true (#45)
@Injectable({ providedIn: 'root' })
export class LibraryUiService {
  readonly filtersOpen = signal(false);

  openFilters(): void {
    this.filtersOpen.set(true);
  }

  closeFilters(): void {
    this.filtersOpen.set(false);
  }

  toggleFilters(): void {
    this.filtersOpen.update((open) => !open);
  }
}
