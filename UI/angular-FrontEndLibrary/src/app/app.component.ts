//app.component.ts

import { Component, ChangeDetectionStrategy, inject } from '@angular/core';

import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthService } from './Services/auth.service';
import { BookcasePageService } from './Services/bookcase-page.service';
import { ReadingModeService } from './Services/reading-mode.service';
import { TopbarComponent } from './components/layout/topbar/topbar.component';
import { BottomNavComponent } from './components/layout/bottom-nav/bottom-nav.component';
import { ToastComponent } from './components/layout/toast/toast.component';
import { ConfirmDialogComponent } from './components/layout/confirm-dialog/confirm-dialog.component';
import { LibraryFiltersComponent } from './components/layout/library-filters/library-filters.component';
import { ShellBookPopupComponent } from './components/layout/shell-book-popup/shell-book-popup.component';
@Component({
  selector: 'app-root',
  standalone: true,
  templateUrl: './app.component.html', // Split into a separate HTML file
  styleUrls: ['./app.component.css'], // Split into a separate CSS file
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterModule, FormsModule, TopbarComponent, BottomNavComponent, ToastComponent, ConfirmDialogComponent, LibraryFiltersComponent, ShellBookPopupComponent],
})
export class AppComponent {
  title = 'angular-FrontEndLibrary';

  // The reader (#27) hides the topbar and bottom bar, unless its bar brings them back
  readonly readingMode = inject(ReadingModeService);
  // A page that stands in a bookcase: its bars look like part of it on small screens
  readonly bookcase = inject(BookcasePageService);

  constructor(private authService: AuthService) {}

  isAuthenticated(): boolean {
    return this.authService.isAuthenticated();
  }
}
