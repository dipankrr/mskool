/**
 * Which drawing and colour a subject gets, from the name the school typed.
 * Any family screen that shows a subject reads this, so it looks the same
 * everywhere. Nothing here is shown as text.
 */

export type SubjectKind =
  | "maths"
  | "science"
  | "physics"
  | "chemistry"
  | "biology"
  | "english"
  | "language"
  | "history"
  | "geography"
  | "social"
  | "civics"
  | "computer"
  | "art"
  | "music"
  | "sport"
  | "moral"
  | "gk"
  | "evs"
  | "commerce"
  | "economics";

/** `letter` is what the drawing carries: a language's own letter, or an unknown subject's first. */
export type SubjectLook = { kind: SubjectKind | null; letter: string };

/** A letter of the language itself, for its book. */
const LANGUAGES: readonly (readonly [RegExp, string])[] = [
  [/\b(bengali|bangla|beng)\b|বাংলা/, "অ"],
  [/\bhindi\b|हिन्दी|हिंदी/, "अ"],
  [/\bsanskrit\b|संस्कृत/, "स"],
  [/\burdu\b/, "ا"],
  [/\b(arabic|persian)\b/, "ع"],
  [/\btamil\b/, "அ"],
  [/\btelugu\b/, "అ"],
  [/\bkannada\b/, "ಕ"],
  [/\bmalayalam\b/, "അ"],
  [/\bmarathi\b/, "म"],
  [/\bnepali\b/, "ने"],
  [/\bgujarati\b/, "ગ"],
  [/\bpunjabi\b/, "ਪ"],
  [/\b(odia|oriya)\b/, "ଅ"],
  [/\bassamese\b/, "অ"],
  [/\bsantali\b/, "ᱚ"],
  [/\bfrench\b/, "Ç"],
  [/\bgerman\b/, "ß"],
  [/\bspanish\b/, "Ñ"],
];

/**
 * First match wins, so the longer meaning comes first: "Computer science" is
 * computers, "Social science" is social, "Physical education" is not physics.
 */
const SUBJECTS: readonly (readonly [RegExp, SubjectKind])[] = [
  [/\b(computers?|informatics|information (technology|practices)|ict|coding|programming|robotics|artificial intelligence)\b/, "computer"],
  [/\b(environment|environmental|evs)\b/, "evs"],
  [/\b(physical (education|training)|p\.? ?e|p\.? ?t|sports?|games|yoga|karate|swimming)\b/, "sport"],
  [/\b(moral|value|life skills?|ethics|bible|religious)\b/, "moral"],
  [/\b(general knowledge|g\.? ?k|general awareness|current affairs)\b/, "gk"],
  [/\b(political|polity|civics?|legal|law|constitution)\b/, "civics"],
  [/\b(social|sst|s\.st|sociology)\b/, "social"],
  [/\b(history|itihas)\b|ইতিহাস|इतिहास/, "history"],
  [/\b(geography|geo|bhugol)\b|ভূগোল|भूगोल/, "geography"],
  [/\b(economics?|eco)\b/, "economics"],
  [/\b(commerce|accounts?|accountancy|accounting|business|entrepreneurship|banking)\b/, "commerce"],
  [/\b(maths?|mathematics|arithmetic|algebra|geometry|statistics|abacus|ganit)\b|গণিত|गणित/, "maths"],
  [/\bphysics\b/, "physics"],
  [/\bchemistry\b/, "chemistry"],
  [/\b(biology|botany|zoology|life sciences?|biotechnology)\b/, "biology"],
  [/\b(science|sciences|physical science)\b|বিজ্ঞান|विज्ञान/, "science"],
  [/\benglish\b|ইংরেজি|अंग्रेज़ी|अंग्रेजी/, "english"],
  [/\b(music|singing|song|vocal|instrumental|tabla|guitar|dance)\b/, "music"],
  [/\b(arts?|drawing|painting|craft|crafts|colouring|coloring|handwork)\b/, "art"],
];

export function subjectLook(name: string): SubjectLook {
  const text = name.trim().toLowerCase();
  const letter = [...name.trim()][0]?.toUpperCase() ?? "";
  for (const [pattern, own] of LANGUAGES) {
    if (pattern.test(text)) return { kind: "language", letter: own };
  }
  for (const [pattern, kind] of SUBJECTS) {
    if (pattern.test(text)) return { kind, letter };
  }
  // Typed in capitals only: "it" on its own is a word, "IT" is a subject.
  if (/^IT\b/.test(name.trim())) return { kind: "computer", letter };
  if (/\b(language|literature)\b/.test(text)) return { kind: "language", letter };
  return { kind: null, letter };
}

/** The same unknown subject always gets the same one of `count` colours. */
export function subjectColorIndex(name: string, count: number): number {
  let sum = 0;
  for (const letter of name.trim().toLowerCase()) sum = (sum * 31 + letter.codePointAt(0)!) >>> 0;
  return sum % count;
}

const SHORT: readonly (readonly [RegExp, string])[] = [
  [/^mathematics$/i, "Maths"],
  [/^physical education$/i, "PE"],
  [/^environmental (studies|science)$/i, "EVS"],
  [/^general knowledge$/i, "GK"],
  [/^computer (science|applications?|studies)$/i, "Computer"],
];

/** The everyday short name, for the narrow space under a column. The full name is always shown nearby. */
export function shortSubject(name: string): string {
  const trimmed = name.replace(/\s*\(.*\)\s*/g, " ").trim() || name.trim();
  return SHORT.find(([pattern]) => pattern.test(trimmed))?.[1] ?? trimmed;
}
