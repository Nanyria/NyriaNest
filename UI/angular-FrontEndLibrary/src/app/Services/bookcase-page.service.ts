import { Injectable, signal } from '@angular/core';

/** The title of the bookcase page that is open: its name and picture */
export interface BookcaseTitle {
  heading: string;
  icon: string;
}

// The page that stands in a wooden bookcase tells the app shell, through its app-title-shelf.
// On phones and tablets the topbar is then the bookcase's top shelf (green, with this title)
// and the bottom bar is wood. Pages without a bookcase leave it null and keep the old bars.
@Injectable({ providedIn: 'root' })
export class BookcasePageService {
  readonly title = signal<BookcaseTitle | null>(null);

  /** Only clears its own title: the next page may already have set one */
  clear(title: BookcaseTitle | null): void {
    if (this.title() === title) this.title.set(null);
  }
}
