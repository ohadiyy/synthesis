export type QualityId =
  | 'maj'
  | 'm'
  | '7'
  | 'maj7'
  | 'm7'
  | 'sus4'
  | 'sus2'
  | 'add9'
  | 'dim'
  | 'aug'
  | '5';

export type ChordKind = 'major' | 'minor' | 'other';
export type Accidental = 'sharp' | 'flat';

export interface QualityDef {
  id: QualityId;
  suffix: string;
  label: string;
  hint: string;
  group: 'basic' | 'advanced';
  intervals: number[];
  kind: ChordKind;
  base: ChordKind;
}

export const QUALITIES: QualityDef[] = [
  { id: 'maj', suffix: '', label: "מז'ור", hint: 'שמח ופתוח', group: 'basic', intervals: [0, 4, 7], kind: 'major', base: 'major' },
  { id: 'm', suffix: 'm', label: 'מינור', hint: 'עצוב ורך', group: 'basic', intervals: [0, 3, 7], kind: 'minor', base: 'minor' },
  { id: '7', suffix: '7', label: 'ספטאקורד', hint: 'בלוזי וחם', group: 'basic', intervals: [0, 4, 7, 10], kind: 'major', base: 'major' },
  { id: 'maj7', suffix: 'maj7', label: "מאז'7", hint: 'חלומי ורך', group: 'basic', intervals: [0, 4, 7, 11], kind: 'major', base: 'major' },
  { id: 'm7', suffix: 'm7', label: 'מינור 7', hint: 'רגוע ומלא', group: 'basic', intervals: [0, 3, 7, 10], kind: 'minor', base: 'minor' },
  { id: 'sus4', suffix: 'sus4', label: 'מתוח 4', hint: 'פתוח ומחכה', group: 'basic', intervals: [0, 5, 7], kind: 'major', base: 'major' },
  { id: 'sus2', suffix: 'sus2', label: 'מתוח 2', hint: 'אוורירי', group: 'advanced', intervals: [0, 2, 7], kind: 'major', base: 'major' },
  { id: 'add9', suffix: 'add9', label: 'תוספת 9', hint: 'בהיר ומנצנץ', group: 'advanced', intervals: [0, 4, 7, 14], kind: 'major', base: 'major' },
  { id: 'dim', suffix: 'dim', label: 'מוקטן', hint: 'מתוח ודרמטי', group: 'advanced', intervals: [0, 3, 6], kind: 'minor', base: 'minor' },
  { id: 'aug', suffix: 'aug', label: 'מוגדל', hint: 'מסתורי', group: 'advanced', intervals: [0, 4, 8], kind: 'other', base: 'other' },
  { id: '5', suffix: '5', label: 'פאוור 5', hint: 'חזק ופשוט', group: 'advanced', intervals: [0, 7], kind: 'other', base: 'other' },
];

export const QUALITY_BY_ID = Object.fromEntries(QUALITIES.map((q) => [q.id, q])) as Record<QualityId, QualityDef>;

export const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Chromatic roots in circle-of-fifths friendly order for the picker. */
export const ROOT_PCS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];

export const mod12 = (n: number): number => ((n % 12) + 12) % 12;

export function noteName(pc: number, accidental: Accidental): string {
  return (accidental === 'flat' ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[mod12(pc)];
}

export interface Chord {
  /** Display symbol at transpose 0 (isolated LTR when rendered). */
  symbol: string;
  root: number;
  quality: QualityId;
  bass: number | null;
  flat: boolean;
}

export function renderChordSymbol(
  root: number,
  quality: QualityId,
  flat: boolean,
  bass: number | null,
  transpose = 0,
): string {
  const names = flat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  const main = names[mod12(root + transpose)] + QUALITY_BY_ID[quality].suffix;
  return bass === null ? main : `${main}/${names[mod12(bass + transpose)]}`;
}

export function makeChord(root: number, quality: QualityId, accidental: Accidental, bass: number | null = null): Chord {
  const flat = accidental === 'flat';
  const r = mod12(root);
  const b = bass === null ? null : mod12(bass);
  return { symbol: renderChordSymbol(r, quality, flat, b), root: r, quality, bass: b, flat };
}

export function displaySymbol(chord: Chord, transpose = 0): string {
  return renderChordSymbol(chord.root, chord.quality, chord.flat, chord.bass, transpose);
}

export function kindOf(chord: Chord): ChordKind {
  return QUALITY_BY_ID[chord.quality]?.kind ?? 'other';
}

export function qualityLabel(chord: Chord): string {
  return QUALITY_BY_ID[chord.quality]?.label ?? '';
}

/** Two chords are "the same" for the "already added" badge when sound and spelling match. */
export function isSameChord(a: Chord, b: Chord): boolean {
  return a.root === b.root && a.quality === b.quality && a.bass === b.bass && a.flat === b.flat;
}

/* ------------------------------------------------------------------ */
/* Parsing chord symbols                                               */
/* ------------------------------------------------------------------ */

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const CHORD_RE = /^([A-G])([#b]?)(maj7|maj|min7|min|m7b5|m7|m|7sus4|sus4|sus2|sus|add9|add2|dim|aug|\+|5|7)?(?:\/([A-G])([#b]?))?$/;

const SUFFIX_MAP: Record<string, QualityId> = {
  '': 'maj',
  maj: 'maj',
  m: 'm',
  min: 'm',
  '7': '7',
  maj7: 'maj7',
  m7: 'm7',
  min7: 'm7',
  m7b5: 'dim',
  sus4: 'sus4',
  sus: 'sus4',
  '7sus4': 'sus4',
  sus2: 'sus2',
  add9: 'add9',
  add2: 'add9',
  dim: 'dim',
  aug: 'aug',
  '+': 'aug',
  '5': '5',
};

export function parseChordToken(raw: string): Chord | null {
  const s = raw.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  const m = CHORD_RE.exec(s);
  if (!m) return null;
  const [, letter, acc, suffix, bassLetter, bassAcc] = m;
  const root = mod12(LETTER_PC[letter] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0));
  const quality = SUFFIX_MAP[suffix ?? ''];
  if (!quality) return null;
  let bass: number | null = null;
  if (bassLetter) {
    bass = mod12(LETTER_PC[bassLetter] + (bassAcc === '#' ? 1 : bassAcc === 'b' ? -1 : 0));
  }
  const flat = acc === 'b' || bassAcc === 'b';
  return { symbol: renderChordSymbol(root, quality, flat, bass), root, quality, bass, flat };
}

export function parseChordList(items: string[]): Chord[] {
  const out: Chord[] = [];
  for (const item of items) {
    const c = parseChordToken(item);
    if (c) out.push(c);
  }
  return out;
}

const EDGE_JUNK = /^[\s|,.;:!?\-–—()"']+|[\s|,.;:!?\-–—()"']+$/g;

export interface ParsedSong {
  chords: Chord[];
  lyrics: string;
}

/**
 * Forgiving importer for messy text copied from chord sites.
 * It understands chord-only lines, chords above lyrics, inline [C] chords,
 * bar characters "|", repeated chords and extra spaces.
 */
export function parseSongText(text: string): ParsedSong {
  const chords: Chord[] = [];
  const lyricLines: string[] = [];
  const lines = text.replace(/\r/g, '').split('\n');

  for (const rawLine of lines) {
    const prepared = rawLine
      .replace(/\[([^\]]{1,12})\]/g, (_full, inner: string) => ` {${inner.trim()}} `)
      .replace(/\|/g, ' ');
    const tokens = prepared.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      if (rawLine.trim()) lyricLines.push('');
      continue;
    }

    const parsed = tokens.map((tok) => {
      const explicit = tok.startsWith('{') && tok.endsWith('}');
      const clean = (explicit ? tok.slice(1, -1) : tok).replace(EDGE_JUNK, '');
      const chord = clean ? parseChordToken(clean) : null;
      return { tok, explicit, clean, chord };
    });

    const chordTokens = parsed.filter((p) => p.chord !== null);
    if (!chordTokens.length) {
      lyricLines.push(rawLine.replace(/\s+/g, ' ').trim());
      continue;
    }

    const nonChord = parsed.filter((p) => p.chord === null);
    // A chord line may end with a short note like "(חזרה)", "(x2)" or "x2".
    const annotationOnly = nonChord.every((p) =>
      /^[()[\]{}×xX\d,.;:!?\-–—+]+$/.test(p.tok) || /^\([^)]{1,14}\)$/.test(p.tok) || /^\[[^\]]{1,14}\]$/.test(p.tok),
    );
    const pureChordLine = chordTokens.length === parsed.length || (chordTokens.length >= 2 && annotationOnly);
    if (pureChordLine) {
      for (const p of chordTokens) chords.push(p.chord as Chord);
      continue;
    }

    // Mixed line (chords + lyrics). Single letters are ignored unless written as [C].
    const keptTokens = parsed.filter((p) => p.chord !== null && (p.explicit || p.clean.length > 1));
    for (const p of keptTokens) chords.push(p.chord as Chord);

    const keptSet = new Set(keptTokens.map((p) => p.tok));
    const lyric = parsed
      .filter((p) => !keptSet.has(p.tok))
      .map((p) => p.tok)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (lyric) lyricLines.push(lyric);
  }

  return { chords, lyrics: lyricLines.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}

/** Remove duplicate chords (same root, quality and bass), keeping the first occurrence. */
export function dedupeChords(list: Chord[]): Chord[] {
  const seen = new Set<string>();
  const out: Chord[] = [];
  for (const c of list) {
    const key = `${mod12(c.root)}|${c.quality}|${c.bass === null ? '' : c.bass}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Keys / scales                                                       */
/* ------------------------------------------------------------------ */

export type Mode = 'major' | 'minor';

export interface KeyDef {
  id: string;
  root: number;
  mode: Mode;
  flat: boolean;
  label: string;
}

const MAJOR_KEYS: [number, boolean][] = [
  [0, false], [7, false], [2, false], [9, false], [4, false], [11, false],
  [6, false], [1, true], [5, true], [10, true], [3, true], [8, true],
];

const MINOR_KEYS: [number, boolean][] = [
  [9, false], [4, false], [11, false], [6, false], [1, false], [8, false],
  [2, true], [7, true], [0, true], [5, true], [10, true], [3, true],
];

function keyLabel(root: number, mode: Mode, flat: boolean): string {
  const name = (flat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[root];
  return mode === 'major' ? `מז'ור על ${name}` : `מינור על ${name}m`;
}

export const KEYS: KeyDef[] = [
  ...MAJOR_KEYS.map(([root, flat]) => ({
    id: `major-${root}`, root, mode: 'major' as Mode, flat, label: keyLabel(root, 'major', flat),
  })),
  ...MINOR_KEYS.map(([root, flat]) => ({
    id: `minor-${root}`, root, mode: 'minor' as Mode, flat, label: keyLabel(root, 'minor', flat),
  })),
];

export const KEY_BY_ID: Record<string, KeyDef> = Object.fromEntries(KEYS.map((k) => [k.id, k]));

const MAJOR_DEGREES: { semi: number; base: ChordKind }[] = [
  { semi: 0, base: 'major' }, { semi: 2, base: 'minor' }, { semi: 4, base: 'minor' },
  { semi: 5, base: 'major' }, { semi: 7, base: 'major' }, { semi: 9, base: 'minor' },
];

const MINOR_DEGREES: { semi: number; base: ChordKind }[] = [
  { semi: 0, base: 'minor' }, { semi: 3, base: 'major' }, { semi: 5, base: 'minor' },
  { semi: 7, base: 'minor' }, { semi: 8, base: 'major' }, { semi: 10, base: 'major' },
];

export function keyTriads(key: KeyDef): { root: number; base: ChordKind }[] {
  const degrees = key.mode === 'major' ? MAJOR_DEGREES : MINOR_DEGREES;
  return degrees.map((d) => ({ root: mod12(key.root + d.semi), base: d.base }));
}

/** Six friendly triads of the key (I ii iii IV V vi, or i III iv v VI VII). */
export function keyChords(key: KeyDef): Chord[] {
  return keyTriads(key).map((t) => makeChord(t.root, t.base === 'major' ? 'maj' : 'm', key.flat ? 'flat' : 'sharp'));
}

export function isInKey(chord: Chord, key: KeyDef): boolean {
  if (chord.bass !== null) return false;
  const triad = keyTriads(key).find((t) => t.root === mod12(chord.root));
  if (!triad) return false;
  return QUALITY_BY_ID[chord.quality].base === triad.base;
}

/* ------------------------------------------------------------------ */
/* Voicing                                                             */
/* ------------------------------------------------------------------ */

/** Deep bass note for a chord (the slash bass if present, otherwise the root an octave lower). */
export function bassMidi(chord: Chord, transpose: number, octave: number): number {
  const pc = chord.bass !== null ? chord.bass : chord.root;
  return 48 + mod12(pc + transpose) + octave * 12;
}

export function needsBassVoice(chord: Chord, bassEnabled: boolean): boolean {
  return bassEnabled || chord.bass !== null;
}

/**
 * Upper notes of a chord. With voice leading enabled, pick the inversion that is
 * closest to the previous chord's notes so chord changes sound smooth.
 */
export function voiceChord(
  chord: Chord,
  transpose: number,
  octave: number,
  prevUpper: number[] | null,
  voiceLeading: boolean,
): number[] {
  const rootPc = mod12(chord.root + transpose);
  const intervals = QUALITY_BY_ID[chord.quality].intervals;
  const rootMidi = 60 + rootPc + octave * 12;

  if (voiceLeading && prevUpper && prevUpper.length) {
    let best: number[] | null = null;
    let bestCost = Infinity;
    for (let inv = 0; inv < intervals.length; inv++) {
      const rotated = intervals.slice(inv).concat(intervals.slice(0, inv).map((i) => i + 12));
      for (let shift = -24; shift <= 24; shift += 12) {
        const cand = rotated.map((i) => rootMidi + shift + i);
        if (cand.some((n) => n < 45 || n > 86)) continue;
        const dist = cand.reduce(
          (sum, n) => sum + Math.min(...prevUpper.map((p) => Math.abs(p - n))),
          0,
        );
        const center = Math.abs(cand.reduce((a, b) => a + b, 0) / cand.length - 66) * 0.2;
        const cost = dist + center;
        if (cost < bestCost) {
          bestCost = cost;
          best = cand;
        }
      }
    }
    if (best) return best;
  }
  return intervals.map((i) => rootMidi + i);
}

/** Full list of MIDI notes for a chord, including the optional deep bass note. */
export function chordNotes(
  chord: Chord,
  transpose: number,
  octave: number,
  bassEnabled: boolean,
  prevUpper: number[] | null = null,
  voiceLeading = false,
): { all: number[]; upper: number[] } {
  const upper = voiceChord(chord, transpose, octave, prevUpper, voiceLeading);
  const all = needsBassVoice(chord, bassEnabled) ? [bassMidi(chord, transpose, octave), ...upper] : upper;
  return { all, upper };
}
