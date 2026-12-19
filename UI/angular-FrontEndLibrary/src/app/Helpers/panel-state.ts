import { Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable, catchError, map, of, startWith, switchMap } from 'rxjs';

// Panels that load their own data (the Home page, #64): each shows loading, an error with
// Try again, an empty line or its content, and keeps its size meanwhile (app-home-panel).

/** Where a load is: still loading, failed, or done with its value */
export type Loaded<T> = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; value: T };

/** What a panel shows: as Loaded, plus empty when there is nothing to show */
export type PanelKind = 'loading' | 'error' | 'empty' | 'ready';

export interface Loader<T> {
  readonly state: Signal<Loaded<T>>;
  /** Loads again (Try again), showing loading meanwhile */
  reload(): void;
  /** Loads again keeping what's shown until the new data comes (after a change on the page) */
  refresh(): void;
}

/** The result of a successful API answer; an unsuccessful one counts as an error */
export function apiResult<T>(res: { isSuccess: boolean; result: T; errorMessages?: string[] }): T {
  if (!res.isSuccess) throw new Error(res.errorMessages?.join(' ') || 'The request failed');
  return res.result;
}

/** Loads at once, and again on reload() or refresh(). Call it in an injection context (a field initialiser). */
export function loader<T>(fetch: () => Observable<T>): Loader<T> {
  const load$ = new BehaviorSubject<{ quiet: boolean }>({ quiet: false });
  const state = toSignal(
    load$.pipe(
      switchMap(({ quiet }) => {
        const loaded = fetch().pipe(
          map((value): Loaded<T> => ({ kind: 'ready', value })),
          catchError(() => of<Loaded<T>>({ kind: 'error' })),
        );
        return quiet ? loaded : loaded.pipe(startWith<Loaded<T>>({ kind: 'loading' }));
      }),
    ),
    { initialValue: { kind: 'loading' } as Loaded<T> },
  );
  return { state, reload: () => load$.next({ quiet: false }), refresh: () => load$.next({ quiet: true }) };
}

/** Two loads as one: an error if either failed, loading while either loads */
export function bothLoaded<A, B, R>(a: Loaded<A>, b: Loaded<B>, combine: (a: A, b: B) => R): Loaded<R> {
  if (a.kind === 'error' || b.kind === 'error') return { kind: 'error' };
  if (a.kind === 'loading' || b.kind === 'loading') return { kind: 'loading' };
  return { kind: 'ready', value: combine(a.value, b.value) };
}

/** The panel's state for a load: empty when it's done and isEmpty says there's nothing to show */
export function panelKind<T>(state: Loaded<T>, isEmpty: (value: T) => boolean = () => false): PanelKind {
  if (state.kind !== 'ready') return state.kind;
  return isEmpty(state.value) ? 'empty' : 'ready';
}
