/** Pixel size of an original photo, recorded at upload. Absent for older uploads. */
export type ImageSize = { w: number; h: number };

/** The slice of a wide photo that the home card shows, saved at native pixels (see app/lib/cardCutGeometry.ts). */
export type CardCut = { url: string; focus: string; w: number; h: number; for: string; copies?: number[] };

export interface Park {
  id: number;
  name: string;
  continent: string;
  country: string;
  city: string;
  imagepath: string;
  imageSize?: ImageSize;
  cardImagepath?: string;
  cardImageSize?: ImageSize;
  slug: string;
  imageFocus?: string;
  headerFocus?: string;
  /** The hero's tall phone framing; absent = the wide framing (or centred on a phone photo). */
  headerFocusMobile?: string | null;
  /** The hero's own phone photo; absent = phones show imagepath too. */
  imagepathMobile?: string | null;
  imageMobileSize?: ImageSize;
  /** Cut of the card photo for the current framing; absent until generated or when stale. */
  cardCut?: CardCut;
  cardImages?: {
    coasters?: { src: string; focus: string; size?: ImageSize; cut?: CardCut };
    rides?: { src: string; focus: string; size?: ImageSize; cut?: CardCut };
    park?: { src: string; focus: string; size?: ImageSize; cut?: CardCut };
    food?: { src: string; focus: string; size?: ImageSize; cut?: CardCut };
    mgmt?: { src: string; focus: string; size?: ImageSize; cut?: CardCut };
  };
}

export interface Visit {
  id: number;
  date: string;
  parkAppearance: number;
  bestCoaster: number;
  coasterDepth: number;
  waterRides: number;
  flatridesAndDarkrides: number;
  food: number;
  snacksAndDrinks: number;
  parkPracticality: number;
  rideOperations: number;
  parkManagement: number;
  overall: number;
  parkId: number;
  published: boolean;
  warnings?: RatingWarningType[];
  /** This visit's own header photo and crop; absent = the park's header. */
  headerImagepath?: string | null;
  headerFocus?: string | null;
  /** The visit hero's tall phone framing; absent = the wide one (or centred on a phone photo). */
  headerFocusMobile?: string | null;
  headerImageSize?: ImageSize;
  /** The visit hero's own phone photo; absent = phones show headerImagepath too. */
  headerImagepathMobile?: string | null;
  headerImageMobileSize?: ImageSize;
}

export interface RatingWarningType {
  id: number;
  ratingId: number;
  ride: string;
  note: string;
  category: string;
  severity: "Minor" | "Moderate" | "Major";
}

export interface RideType {
  id: number;
  name: string;
  history: string | null;
  note: string | null;
}

export interface RideModel {
  id: number;
  name: string;
  rideTypeId: number;
  rideType?: RideType;
  manufacturerId: number;
  manufacturer?: Manufacturer;
  year: string | null;
  inProduction: boolean;
  history: string | null;
  note: string | null;
}

export interface RollerCoaster {
  id: number;
  name: string;
  year: number;
  manufacturerId: number;
  manufacturerName?: string;
  manufacturer?: Manufacturer;

  // Backward compatibility: keep string model for now
  model: string;
  // Expand Phase: new relational columns
  rideModelId?: number | null;
  rideModel?: RideModel | null;

  scale: string;
  haveridden: boolean;
  isbestcoaster: boolean;
  ridecount: number;
  rating: number;
  tieRank?: number | null;
  parkId: number;
  slug: string;
  parkSlug?: string;
  parkName?: string;
  isDefunct?: boolean;
  specs?: RollerCoasterSpecs | null;
  highlights?: RollerCoasterHighlights[] | null;
}

/** The numbers of one track of a dual track coaster (the first track is the coaster's own specs). */
export interface CoasterTrackSpecs {
  name: string | null;
  length: number | null;
  height: number | null;
  drop: number | null;
  speed: number | null;
  inversions: number | null;
  verticalAngle: number | null;
  gforce: number | null;
  duration: number | null;
}

export interface RollerCoasterSpecs {
  type: string | null;
  classification: string | null;
  length: number | null;
  height: number | null;
  drop: number | null;
  speed: number | null;
  inversions: number | null;
  verticalAngle: number | null;
  gforce: number | null;
  duration: number | null;
  notes: string | null;
  /** Dual track: the name of the first track ("Force") and the other tracks, in order. */
  trackName?: string | null;
  extraTracks?: CoasterTrackSpecs[];
}

export interface RollerCoasterHighlights {
  category: string;
  severity: string;
}

export const MAJOR_MANUFACTURERS = [
  "Arrow Dynamics",
  "B&M",
  "GCI",
  "Gerstlauer",
  "Gravity Group",
  "Intamin",
  "Mack Rides",
  "Maurer",
  "Premier Rides",
  "RMC",
  "S&S Worldwide",
  "Schwarzkopf",
  "Vekoma",
  "Zamperla",
  "Zierer",
];

export const MINOR_MANUFACTURERS = [
  "abc rides",
  "Allan Herschell Company",
  "ART Engineering",
  "Barbisan",
  "Beijing Shibaolai",
  "BHS",
  "Chance Rides",
  "CCI",
  "Dinn Corporation",
  "Dynamic Attractions",
  "E&F Miler",
  "EOS Rides",
  "Extreme Engineering",
  "Fabbri",
  "Giovanola",
  "Gosetto",
  "Güven",
  "Hoei Sangyo",
  "Hopkins",
  "I.E. Park",
  "Interpark",
  "Jinma Rides",
  "L.A. Thompson",
  "L&T Systems",
  "Martin & Vleminckx",
  "Meisho",
  "Molina & Son's",
  "Morgan",
  "Pax Company",
  "Pinfari",
  "Preston & Barbieri",
  "PTC",
  "RCCA",
  "Reverchon",
  "RES Rides AG",
  "Sansei Technologies",
  "SBF Visa",
  "S.D.C.",
  "Senyo Kogyo",
  "Skyline Attractions",
  "Soquet",
  "Technical Park",
  "Togo",
  "Walther Queenland",
  "Wisdom Rides",
  "Zhipao",
];

export const ALL_MANUFACTURERS = [...MAJOR_MANUFACTURERS, ...MINOR_MANUFACTURERS].sort((a, b) =>
  a.localeCompare(b)
);

export type ApiCoaster = {
  /** A written review exists. Pages without one are noindex and left out of the sitemap. */
  hasReview?: boolean;
  id: number;
  name: string;
  manufacturerId: number;
  manufacturerName: string;

  // Backward compatibility
  model: string;
  // Expand Phase
  rideModelId?: number | null;
  rideModelName?: string;
  rideTypeName?: string;
  isDefunct?: boolean;

  scale: string;
  haveRidden: boolean;
  isBestCoaster: boolean;
  rideCount: number;
  rating: number | string | null;
  // agreed position inside the score group (tiebreak tool), 1 = best; null = unsettled
  tieRank?: number | null;
  parkId: number;
  parkName: string;
  country: string;
  year: number | null;
  lastVisitDate: string | null;
  slug: string;
  parkSlug?: string;
  specs?: RollerCoasterSpecs | null;
};

export type CoastleCoaster = {
  id: string;
  name: string;
  rating: number;
  manufacturer: string;
  park: string;
  rideCount: number;
  lastRidden: string | null;
  year: number;
  parkId: number;
  slug: string;
  countryName?: string;
  /** The coaster's header photo, from the catalogue (null: none). */
  image?: string | null;
  length?: number | null;      // ft
  height?: number | null;      // ft
  speed?: number | null;       // mph
  inversions?: number | null;  // count
};

export interface ManufacturerCoaster {
  id: number;
  name: string;
  model: string;
  year: number;
  slug: string;
  rating: number;
}

export interface Manufacturer {
  id: number;
  name: string;
  country: string | null;
  established: string | null;
  inBusiness: boolean;
  history: string | null;
  notes: string | null;
  rollercoasters: ManufacturerCoaster[];
}

export type MatchStatus = "correct" | "close" | "wrong";

export type GuessMatches = {
  manufacturer: MatchStatus;
  country: MatchStatus;
  length: MatchStatus;
  height: MatchStatus;
  speed: MatchStatus;
  inversions: MatchStatus;
};

export type Guess = {
  coaster: CoastleCoaster;
  matches: GuessMatches;
};

export type Cell = {
  key: string;
  content: React.ReactNode;
  status: MatchStatus;
  noColor?: boolean;
  isArrow?: boolean;
  diff?: number;
  hiddenOnMobile?: boolean;
};

export type GameStats = {
  played: number;
  won: number;
  currentStreak: number;
  maxStreak: number;
  guessDistribution: number[];
};

export interface RankingList {
  id: number;
  slug: string; // e.g., "top-15-waterrides-europe"
  title: string;
  introText: string;
  items: RankingListItem[];
}

export interface RankingListItem {
  id: number;
  rank: number;
  title: string;
  subtitle: string; // e.g., "Urayasu, Japan"
  textBlock1: string; // The first paragraph of text
  image1: string;     // The first image URL
  textBlock2?: string; // Optional second paragraph
  image2?: string;     // Optional second image URL
  /** Framings (object-position "x y 1") of the two photos in their 4:3 frames. */
  image1Focus?: string | null;
  image2Focus?: string | null;
}

export type ChecklistItem = {
  id: string;
  label: string;
  checked: boolean;
  isPhotoTask?: boolean;
  imageUrl?: string | null;
  skipped?: boolean;
  isCoaster?: boolean;
  rideCount?: number;
  rideCountLastModified?: string;
  isExtra?: boolean;
  /** Coasters: the vertical or 50 MP photo is taken (`checked` is the horizontal one). */
  photoV?: boolean;
  /** Coasters: each ride counted with + (or a logged queue), with its time. */
  rideLog?: { id: string; at: string }[];
};

/** A queue timed in the park: the board's posted wait when we joined, and the real wait once logged. */
export type ChecklistQueue = {
  id: string;
  /** The coaster's checklist item. */
  item: string;
  start: string;
  board: number | null;
  end?: string | null;
  real?: number | null;
  cancelled?: boolean;
};

/** A breakdown seen in the park's live ride status while the visit ran. */
export type ChecklistDown = {
  id: string;
  ride: string;
  item?: string | null;
  from: string;
  to?: string | null;
};

/** What the live ride status showed for a ride while the visit ran (for "closed all day"). */
export type ChecklistRideSeen = {
  open: boolean;
  refurb?: boolean;
  closedPolls: number;
  firstClosed?: string | null;
  lastClosed?: string | null;
};

export type ChecklistSession = {
  start: string;
  end: string | null;
};

export type Checklist = {
  id: number;
  title: string;
  slug: string;
  description: string;
  items: ChecklistItem[];
  visit_start?: string | null;
  visit_end?: string | null;
  duration?: number;
  is_finished?: boolean;
  park_id?: number;
  // Active tracking segments — pause/resume and multiday visits create several
  sessions?: ChecklistSession[] | null;
  // Per-rating-category notes, keyed like RatingModal's CATEGORIES (camelCase)
  notes?: Record<string, string> | null;
  // Count of saved changes; lets the page ignore a server copy older than one it already has
  rev?: number;
  queues?: ChecklistQueue[] | null;
  downtime?: ChecklistDown[] | null;
  ride_seen?: Record<string, ChecklistRideSeen> | null;
  live_links?: Record<string, string> | null;
};

// --- Directory Specific Types ---

export interface DirectoryRideType {
  id: number;
  name: string;
}

export interface DirectoryRide {
  id: number;
  name: string;
  year: number;
  rating: number | null;
  slug: string;
  isDefunct: boolean;
  country: string | null;
}

export interface DirectoryModel {
  id: number;
  name: string;
  rideTypeName: string;
  year: string | null;
  inProduction: boolean;
  history: string | null;
  rides: DirectoryRide[];
}

export interface DirectoryManufacturer {
  id: number;
  name: string;
  country: string;
  established: string | null;
  models: DirectoryModel[];
}