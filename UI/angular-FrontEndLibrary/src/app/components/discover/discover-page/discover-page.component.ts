import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BookcaseComponent } from '../../layout/bookcase/bookcase.component';
import { ShelfComponent } from '../../layout/shelf/shelf.component';
import { TitleShelfComponent } from '../../layout/title-shelf/title-shelf.component';

// Discover (/discover): the first page in the wooden bookcase. Its shelves come in the next steps.
@Component({
  selector: 'app-discover-page',
  standalone: true,
  imports: [BookcaseComponent, ShelfComponent, TitleShelfComponent],
  templateUrl: './discover-page.component.html',
  styleUrls: ['./discover-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverPageComponent {}
