import { Router } from '@angular/router';

// Opens the in-app reader (#27) for an e-book. The title and author go along as
// router state, so the reader's header shows them before the file is in.
// Kept out of the reader component's file, so pages with a Read button don't
// pull the (lazy-loaded) reader into their own bundle.

/** What the Read button passes along, so the reader shows the title at once */
export interface ReaderState {
  title?: string;
  author?: string;
}

export function openReader(router: Router, book: { bookId: number | string; title: string; author: string }) {
  const state: ReaderState = { title: book.title, author: book.author };
  return router.navigate(['/read', book.bookId], { state });
}
