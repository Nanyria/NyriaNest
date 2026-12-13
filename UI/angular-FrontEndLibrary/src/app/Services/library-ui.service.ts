import { Injectable, signal } from '@angular/core';

// Whether the library's filter panel is open, kept in one place like ConfirmService: the
// topbar's Filters button opens and closes it and shows the open tint, and the shell's
// app-library-filters shows the panel while it's true (#45)
@Injectable({ providedIn: 'root' })
export class LibraryUiService {
  readonly filtersOpen = signal(false);
  /** What was typed in the topbar's search when the panel opened; off Library, "Apply
   *  filters" searches for it too */
  readonly searchText = signal('');

  openFilters(searchText = ''): void {
    this.searchText.set(searchText);
    this.filtersOpen.set(true);
  }

  closeFilters(): void {
    this.filtersOpen.set(false);
  }

  toggleFilters(searchText = ''): void {
    if (this.filtersOpen()) this.closeFilters();
    else this.openFilters(searchText);
  }
}
