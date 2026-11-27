import {
  DUE_CARDS_PACE_PRESETS,
  NEW_CARDS_PACE_PRESETS,
} from "../utils/learningPace";

/**
 * One-tap choices for the deck's daily limits.
 *
 * The preset numbers live in `utils/learningPace.ts` so the screen and the
 * helpers that interpret a stored value cannot disagree.
 *
 * There is deliberately no "custom" entry with a sentinel value. The old one
 * carried `numPerDay: -1`, which the settings schema rejects (`min(0)`), so
 * selecting it could never be saved and the chip could never light up - a deck
 * with a hand-typed pace showed no selection at all. "Custom" is a state of the
 * screen now, derived with `isPresetDailyLimit`.
 */
export const LEARNING_PACE_OPTIONS = [
  {
    numPerDay: NEW_CARDS_PACE_PRESETS[0],
    label: "Spokojnie",
    description: `${NEW_CARDS_PACE_PRESETS[0]} nowych kart/dzień`,
    emoji: "🐢",
  },
  {
    numPerDay: NEW_CARDS_PACE_PRESETS[1],
    label: "Normalne",
    description: `${NEW_CARDS_PACE_PRESETS[1]} nowych kart/dzień`,
    emoji: "🚶",
  },
  {
    numPerDay: NEW_CARDS_PACE_PRESETS[2],
    label: "Turbo",
    description: `${NEW_CARDS_PACE_PRESETS[2]} nowych kart/dzień`,
    emoji: "⚡",
  },
] as const;

/**
 * One-tap choices for how many reviews a day the deck serves.
 *
 * Previously there were none: `dueCardsNumPerDay` sat in the settings schema
 * and was read by nothing, so a deck served its entire backlog in one sitting
 * after a break. An unset limit still means "no limit", which keeps existing
 * decks behaving exactly as they did.
 */
export const REVIEW_PACE_OPTIONS = [
  {
    numPerDay: DUE_CARDS_PACE_PRESETS[0],
    label: "Krótko",
    description: `${DUE_CARDS_PACE_PRESETS[0]} powtórek/dzień`,
    emoji: "🌱",
  },
  {
    numPerDay: DUE_CARDS_PACE_PRESETS[1],
    label: "Średnio",
    description: `${DUE_CARDS_PACE_PRESETS[1]} powtórek/dzień`,
    emoji: "🌿",
  },
  {
    numPerDay: DUE_CARDS_PACE_PRESETS[2],
    label: "Dużo",
    description: `${DUE_CARDS_PACE_PRESETS[2]} powtórek/dzień`,
    emoji: "🌳",
  },
] as const;

export const LANGUAGE_OPTIONS = [
  {
    code: "en",
    label: "English",
    flag: require("../assets/images/gbFlag.png"),
  },
  {
    code: "pl",
    label: "Polski",
    flag: require("../assets/images/gbFlag.png"),
  }, // Placeholder
  {
    code: "es",
    label: "Español",
    flag: require("../assets/images/esFlag.png"),
  },
  {
    code: "de",
    label: "Deutsch",
    flag: require("../assets/images/deFlag.png"),
  },
  {
    code: "fr",
    label: "Français",
    flag: require("../assets/images/frFlag.png"),
  },
  {
    code: "it",
    label: "Italiano",
    flag: require("../assets/images/gbFlag.png"),
  }, // Placeholder
];

export const DEFAULT_DECK_LEARNING_DATA = {
  id: "",
  title: "",
  description: "",
  icon: "cards",
  language: "en",
  settings: {
    shuffleNewCards: false,
  },
};

export const CATEGORY_OPTIONS: string[] = [
  "English",
  "Spanish",
  "German",
  "French",
  "Math",
  "Medicine",
  "Biology",
  "Phisics",
  "Art",
  "History",
  "Other",
];
