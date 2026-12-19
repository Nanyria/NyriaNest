import { GenreDisplayNames, GenreEnums, realGenres } from '../Enums/enum';

// Look of the illustrated genre cards in the parchment theme (library page,
// later the home page). The old GENRE_COLORS are the dark book-spine colours
// of the previous design.
export interface GenreCardStyle {
  tint: string; // card background
  ink: string; // border and icon colour
  icon: string; // Bootstrap Icons class, used when there is no illustration
  image?: string; // illustration in assets/, replaces the icon
  artWidth?: number; // the illustration's width on the card, as a share of the ring's (see art())
}

/** An illustration and its width on the card. The widths give every picture the same visual
 *  weight: each covers the same area of drawn (non-transparent) pixels, so a wide picture
 *  (Fiction's open book) is wider and a dense one (Biography) smaller. Worked out from each
 *  PNG's size and drawn share: width = 0.55 × √(width ÷ (height × drawn share)), in rings;
 *  measure a new picture the same way. */
const art = (name: string, artWidth: number) => ({ image: `assets/images/categories/${name}.png`, artWidth });

export const GENRE_CARD_STYLES: Partial<Record<GenreEnums, GenreCardStyle>> = {
  [GenreEnums.Fantasy]: { tint: '#ddd2e8', ink: '#5a3a7a', icon: 'bi-magic', ...art('fantasy', 0.81) },
  [GenreEnums.Children]: { tint: '#f6e2a8', ink: '#a8701a', icon: 'bi-balloon-fill', ...art('children', 0.83) },
  [GenreEnums.Romance]: { tint: '#f2cdc8', ink: '#a33a3a', icon: 'bi-heart-fill', ...art('romance', 0.80) },
  [GenreEnums.Horror]: { tint: '#cdd1c1', ink: '#3e4a33', icon: 'bi-moon-stars-fill', ...art('horror', 0.83) },
  [GenreEnums.Thriller]: { tint: '#e2c4b8', ink: '#7a2a2a', icon: 'bi-lightning-charge-fill', ...art('thriller', 0.79) },
  [GenreEnums.Mystery]: { tint: '#cdd7df', ink: '#34506b', icon: 'bi-search', ...art('mystery', 0.81) },
  [GenreEnums.ScienceFiction]: { tint: '#c9d3e6', ink: '#2f4a7a', icon: 'bi-rocket-takeoff-fill', ...art('science-fiction', 0.85) },
  [GenreEnums.NonFiction]: { tint: '#e3d8c0', ink: '#5a4a30', icon: 'bi-bank2', ...art('non-fiction', 0.78) },
  [GenreEnums.Fiction]: { tint: '#ebd2b0', ink: '#6b3e1e', icon: 'bi-book-half', ...art('fiction', 1.01) },
  [GenreEnums.Biography]: { tint: '#dccfb6', ink: '#5d4a30', icon: 'bi-person-vcard-fill', ...art('biography', 0.77) },
  [GenreEnums.FeelGood]: { tint: '#f6d8ae', ink: '#a8601a', icon: 'bi-sun-fill', ...art('feel-good', 0.81) },
  [GenreEnums.Poetry]: { tint: '#e8cedb', ink: '#7a3a5a', icon: 'bi-feather', ...art('poetry', 0.82) },
  [GenreEnums.SelfHelp]: { tint: '#d2e3cb', ink: '#3e6b3a', icon: 'bi-flower1', ...art('self-help', 0.80) },
};

/** One illustrated card per genre, in the genres' order ("All" is a link, not a card):
 *  the Library's genre strip and Home's (#64), both app-genre-card */
export interface GenreCard extends GenreCardStyle {
  value: GenreEnums;
  label: string;
}

const PLAIN_CARD: GenreCardStyle = { tint: '#ecdcc4', ink: '#6b4a2a', icon: 'bi-bookmark' };

export const GENRE_CARDS: readonly GenreCard[] = realGenres.map((g) => ({
  ...(GENRE_CARD_STYLES[g] ?? PLAIN_CARD),
  value: g,
  label: GenreDisplayNames[g],
}));
