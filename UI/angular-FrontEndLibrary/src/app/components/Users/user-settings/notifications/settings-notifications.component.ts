import { ChangeDetectionStrategy, Component, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { NotificationService } from '../../../../Services/notification.service';
import { NotificationSetting } from '../../../../Models/interfaces';
import { NotificationType } from '../../../../Helpers/Enums/enum';

// What each switch says. The API lists the types that can be turned off; one without a label
// here isn't shown, so a new type on the server can't appear unnamed.
const LABELS: Partial<Record<NotificationType, string>> = {
  [NotificationType.FriendReviewed]: 'When a friend reviews a book I own',
  [NotificationType.FriendAddedBook]: 'When a friend adds a book I can see',
  [NotificationType.SharingEnded]: 'When a friend stops sharing and my requests are cancelled',
};

// Settings' Notifications section (#189): a switch for each notification type that can be
// turned on and off (the API gives each one's default). Loads and saves by itself; each switch saves as soon as it's changed.
@Component({
  selector: 'section[app-settings-notifications]',
  standalone: true,
  templateUrl: './settings-notifications.component.html',
  styleUrls: ['../settings-shared.css', './settings-notifications.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsNotificationsComponent {
  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  readonly settings = signal<(NotificationSetting & { label: string })[]>([]);
  // The type being saved, so its switch waits
  readonly busy = signal<NotificationType | null>(null);
  readonly error = signal<string | null>(null);
  // The switches are shown: the page is its full height now (for the phone's scroll to it)
  readonly loaded = output<void>();

  constructor(private notificationService: NotificationService) {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.notificationService.getSettings().subscribe({
      next: (response) => {
        this.settings.set(
          response.result
            .filter((s) => LABELS[s.type])
            .map((s) => ({ ...s, label: LABELS[s.type]! })),
        );
        this.state.set('ready');
        setTimeout(() => this.loaded.emit());
      },
      error: () => this.state.set('error'),
    });
  }

  set(type: NotificationType, input: HTMLInputElement): void {
    const enabled = input.checked;
    this.busy.set(type);
    this.error.set(null);
    this.notificationService.setSetting(type, enabled).subscribe({
      next: () => {
        this.settings.update((all) => all.map((s) => (s.type === type ? { ...s, enabled } : s)));
        this.busy.set(null);
      },
      error: (err: HttpErrorResponse) => {
        // The value didn't change, so Angular won't move the switch back itself
        input.checked = !enabled;
        this.error.set(err.error?.errorMessages?.[0] ?? "Couldn't change that setting. Please try again.");
        this.busy.set(null);
      },
    });
  }
}
