import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LibraryScreen } from './components/LibraryScreen';
import { PerformanceScreen } from './components/PerformanceScreen';
import { StepBar } from './components/StepBar';
import { Toasts, UndoSnackbar } from './components/Toasts';
import { synth, PRESETS } from './audio/synthEngine';
import {
  KEYS,
  KEY_BY_ID,
  QUALITY_BY_ID,
  chordNotes,
  keyChords,
  mod12,
  parseChordList,
  parseSongText,
  renderChordSymbol,
  sheetToLyrics,
  type Accidental,
  type Chord,
  type SheetChord,
  type SheetLine,
} from './music/chords';
import type { Demo, SavedSong, Settings, Step, ToastMessage, UndoState } from './types';

const DRAFT_KEY = 'chordpad.draft.v1';
const HINT_KEY = 'chordpad.hint.v1';
const SONGS_KEY = 'chordpad.songs.v1';

const DEFAULT_SETTINGS: Settings = {
  preset: 'warmPad',
  warmth: 0.6,
  volume: 0.6,
  bass: false,
  voiceLeading: true,
  octave: 0,
  bpm: 92,
  metronome: false,
};

const DEFAULT_DRAFT = {
  step: 1 as Step,
  chords: [] as Chord[],
  transpose: 0,
  settings: DEFAULT_SETTINGS,
  keyId: 'major-0',
  accidental: 'sharp' as Accidental,
  lyrics: '',
  sheet: [] as SheetLine[],
};

type Draft = typeof DEFAULT_DRAFT;

/** LTR isolate for chord names / numbers inside Hebrew text. */
const iso = (text: string) => `\u2066${text}\u2069`;

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function sanitizeChord(raw: unknown): Chord | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<Chord>;
  if (typeof c.root !== 'number' || typeof c.quality !== 'string') return null;
  if (!QUALITY_BY_ID[c.quality as keyof typeof QUALITY_BY_ID]) return null;
  const flat = Boolean(c.flat);
  const bass = typeof c.bass === 'number' ? mod12(c.bass) : null;
  const root = mod12(c.root);
  const quality = c.quality as Chord['quality'];
  return { root, quality, bass, flat, symbol: renderChordSymbol(root, quality, flat, bass) };
}

function sanitizeChords(list: unknown): Chord[] {
  if (!Array.isArray(list)) return [];
  return list.map(sanitizeChord).filter((c): c is Chord => c !== null);
}

function sanitizeSheet(raw: unknown): SheetLine[] {
  if (!Array.isArray(raw)) return [];
  const out: SheetLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const line = item as { chords?: unknown; lyric?: unknown };
    const chords: SheetChord[] = [];
    if (Array.isArray(line.chords)) {
      for (const entry of line.chords) {
        if (!entry || typeof entry !== 'object') continue;
        const e = entry as { chord?: unknown; word?: unknown };
        const chord = sanitizeChord(e.chord);
        if (!chord) continue;
        const word = typeof e.word === 'number' && Number.isFinite(e.word) ? Math.max(-1, Math.round(e.word)) : -1;
        chords.push({ chord, word });
      }
    }
    const lyric = typeof line.lyric === 'string' ? line.lyric : '';
    if (lyric || chords.length) out.push({ chords, lyric });
  }
  return out.slice(0, 500);
}

function sanitizeSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const preset = PRESETS.some((p) => p.id === s.preset) ? (s.preset as Settings['preset']) : DEFAULT_SETTINGS.preset;
  return {
    preset,
    warmth: typeof s.warmth === 'number' ? Math.max(0, Math.min(1, s.warmth)) : DEFAULT_SETTINGS.warmth,
    volume: typeof s.volume === 'number' ? Math.max(0, Math.min(1, s.volume)) : DEFAULT_SETTINGS.volume,
    bass: typeof s.bass === 'boolean' ? s.bass : DEFAULT_SETTINGS.bass,
    voiceLeading: typeof s.voiceLeading === 'boolean' ? s.voiceLeading : DEFAULT_SETTINGS.voiceLeading,
    octave: s.octave === -1 || s.octave === 0 || s.octave === 1 ? s.octave : DEFAULT_SETTINGS.octave,
    bpm: typeof s.bpm === 'number' ? Math.max(50, Math.min(180, Math.round(s.bpm))) : DEFAULT_SETTINGS.bpm,
    metronome: typeof s.metronome === 'boolean' ? s.metronome : DEFAULT_SETTINGS.metronome,
  };
}

function loadDraft(): Draft {
  const raw = readJSON<Partial<Draft> | null>(DRAFT_KEY, null);
  if (!raw || typeof raw !== 'object') return DEFAULT_DRAFT;
  const lyrics = typeof raw.lyrics === 'string' ? raw.lyrics : '';
  const storedSheet = sanitizeSheet(raw.sheet);
  return {
    step: raw.step === 2 ? 2 : 1,
    chords: sanitizeChords(raw.chords),
    transpose: typeof raw.transpose === 'number' ? Math.max(-12, Math.min(12, Math.round(raw.transpose))) : 0,
    settings: sanitizeSettings(raw.settings),
    keyId: typeof raw.keyId === 'string' && KEY_BY_ID[raw.keyId] ? raw.keyId : DEFAULT_DRAFT.keyId,
    accidental: raw.accidental === 'flat' ? 'flat' : 'sharp',
    lyrics,
    // Older drafts have no sheet: rebuild a plain one from their lyrics.
    sheet: storedSheet.length ? storedSheet : parseSongText(lyrics).sheet,
  };
}

function loadSongs(): SavedSong[] {
  const raw = readJSON<unknown[]>(SONGS_KEY, []);
  if (!Array.isArray(raw)) return [];
  const out: SavedSong[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<SavedSong>;
    const chords = sanitizeChords(s.chords);
    if (!chords.length) continue;
    const lyrics = typeof s.lyrics === 'string' ? s.lyrics : '';
    const storedSheet = sanitizeSheet(s.sheet);
    out.push({
      id: typeof s.id === 'string' ? s.id : `${Date.now()}-${out.length}`,
      name: typeof s.name === 'string' && s.name ? s.name : 'השיר שלי',
      chords,
      transpose: typeof s.transpose === 'number' ? Math.max(-12, Math.min(12, Math.round(s.transpose))) : 0,
      lyrics,
      sheet: storedSheet.length ? storedSheet : parseSongText(lyrics).sheet,
    });
  }
  return out.slice(0, 30);
}

const addedMessage = (count: number) => (count === 1 ? 'נוסף אקורד' : `נוספו ${count} אקורדים`);

export function App() {
  const initial = useMemo(loadDraft, []);
  const [step, setStep] = useState<Step>(initial.step);
  const [chords, setChords] = useState<Chord[]>(initial.chords);
  const [transpose, setTranspose] = useState(initial.transpose);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [keyId, setKeyId] = useState(initial.keyId);
  const [accidental, setAccidental] = useState<Accidental>(initial.accidental);
  const [lyrics, setLyrics] = useState(initial.lyrics);
  const [sheet, setSheet] = useState<SheetLine[]>(initial.sheet);
  const [hintDismissed, setHintDismissed] = useState<boolean>(() => readJSON<boolean>(HINT_KEY, false));
  const [savedSongs, setSavedSongs] = useState<SavedSong[]>(loadSongs);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimer = useRef<number | null>(null);
  const toastId = useRef(0);

  const showToast = useCallback((text: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, text });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  // ----- Non-blocking undo -----
  const [undo, setUndo] = useState<UndoState | null>(null);
  const undoTimer = useRef<number | null>(null);

  const offerUndo = useCallback((snapshot: Chord[], message: string) => {
    setUndo({ chords: snapshot, message });
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 5000);
  }, []);

  const applyUndo = useCallback(() => {
    if (!undo) return;
    setChords(undo.chords);
    setUndo(null);
    if (undoTimer.current !== null) {
      window.clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
    showToast('הפעולה בוטלה');
  }, [undo, showToast]);

  // ----- Auto-save draft and saved songs -----
  useEffect(() => {
    const draft: Draft = { step, chords, transpose, settings, keyId, accidental, lyrics, sheet };
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* storage blocked or full: the app still works in memory */
    }
  }, [step, chords, transpose, settings, keyId, accidental, lyrics, sheet]);

  useEffect(() => {
    try {
      localStorage.setItem(SONGS_KEY, JSON.stringify(savedSongs));
    } catch {
      /* ignore */
    }
  }, [savedSongs]);

  // ----- Engine sync -----
  useEffect(() => {
    synth.setPreset(settings.preset);
  }, [settings.preset]);

  useEffect(() => {
    synth.setWarmth(settings.warmth);
  }, [settings.warmth]);

  useEffect(() => {
    synth.setVolume(settings.volume);
  }, [settings.volume]);

  useEffect(() => {
    synth.setMetronomeBpm(settings.bpm);
  }, [settings.bpm]);

  useEffect(() => {
    if (step === 2 && settings.metronome) synth.startMetronome(settings.bpm);
    else synth.stopMetronome();
  }, [step, settings.metronome, settings.bpm]);

  useEffect(
    () => () => {
      synth.stopMetronome();
    },
    [],
  );

  // Unlock audio on the very first gesture anywhere in the app.
  useEffect(() => {
    const unlock = () => {
      synth.ensure();
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // ----- Actions -----
  const addChord = useCallback(
    (chord: Chord) => {
      if (chords.some((c) => c.root === chord.root && c.quality === chord.quality && c.bass === chord.bass)) {
        showToast(`${iso(chord.symbol)} כבר בסרגל`);
        return;
      }
      setChords((prev) => [...prev, chord]);
      showToast(`נוסף ${iso(chord.symbol)}`);
    },
    [chords, showToast],
  );

  const removeAt = useCallback(
    (index: number) => {
      if (index < 0 || index >= chords.length) return;
      offerUndo(chords, 'האקורד הוסר');
      setChords(chords.filter((_, i) => i !== index));
    },
    [chords, offerUndo],
  );

  const clearAll = useCallback(() => {
    if (!chords.length) return;
    offerUndo(chords, 'כל האקורדים הוסרו');
    setChords([]);
  }, [chords, offerUndo]);

  const addMany = useCallback(
    (list: Chord[], message?: string, newLyrics?: string, newSheet?: SheetLine[]) => {
      if (!list.length) return;
      setChords((prev) => [...prev, ...list]);
      if (newLyrics !== undefined) {
        setLyrics(newLyrics);
        setSheet(newSheet ?? parseSongText(newLyrics).sheet);
      }
      showToast(message ?? addedMessage(list.length));
    },
    [showToast],
  );

  const replaceMany = useCallback(
    (list: Chord[], message?: string, newLyrics?: string, newSheet?: SheetLine[]) => {
      if (!list.length) return;
      setChords(list);
      if (newLyrics !== undefined) {
        setLyrics(newLyrics);
        setSheet(newSheet ?? parseSongText(newLyrics).sheet);
      }
      showToast(message ?? addedMessage(list.length));
    },
    [showToast],
  );

  // Typing in the lyrics box rebuilds the sheet, so inline [C] chords typed there also work.
  const updateLyrics = useCallback((text: string) => {
    setLyrics(text);
    setSheet((prev) => (sheetToLyrics(prev) === text ? prev : parseSongText(text).sheet));
  }, []);

  const addKeyChords = useCallback(() => {
    const key = KEY_BY_ID[keyId] ?? KEYS[0];
    const fresh = keyChords(key).filter(
      (c) => !chords.some((x) => x.root === c.root && x.quality === c.quality && x.bass === c.bass),
    );
    if (!fresh.length) {
      showToast('כל אקורדי הסולם כבר בסרגל');
      return;
    }
    setChords((prev) => [...prev, ...fresh]);
    showToast(fresh.length === 1 ? 'נוסף אקורד מהסולם' : `נוספו ${fresh.length} אקורדים מהסולם`);
  }, [keyId, chords, showToast]);

  const startDemo = useCallback(
    (demo: Demo) => {
      const list = parseChordList(demo.chords);
      if (!list.length) return;
      synth.ensure();
      setChords((prev) => [...prev, ...list]);
      setStep(2);
      showToast(`נוספו ${list.length} אקורדים`);
    },
    [showToast],
  );

  const previewChord = useCallback(
    (chord: Chord) => {
      synth.ensure();
      const { all } = chordNotes(chord, transpose, settings.octave, settings.bass, null, false);
      synth.preview(all);
    },
    [transpose, settings.octave, settings.bass],
  );

  const goStep = useCallback(
    (next: Step) => {
      setStep((prev) => {
        if (prev === next) return prev;
        if (next === 1) {
          synth.stop(0.2);
          synth.stopPreviews();
        }
        return next;
      });
    },
    [],
  );

  const transposeBy = useCallback(
    (delta: number) => {
      const next = Math.max(-12, Math.min(12, transpose + delta));
      if (next === transpose) {
        showToast(delta > 0 ? 'אי אפשר להזיז יותר מ־12' : 'אי אפשר להנמיך יותר מ־12');
        return;
      }
      setTranspose(next);
      showToast(next === 0 ? 'הטון חזר למקור' : `הטון הוזז ל־${iso(next > 0 ? `+${next}` : String(next))}`);
    },
    [transpose, showToast],
  );

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const dismissHint = useCallback(() => {
    setHintDismissed(true);
    try {
      localStorage.setItem(HINT_KEY, 'true');
    } catch {
      /* ignore */
    }
  }, []);

  const saveSong = useCallback(
    (name: string) => {
      if (!chords.length) {
        showToast('אין אקורדים לשמור');
        return;
      }
      const song: SavedSong = {
        id: `${Date.now()}`,
        name: name || 'השיר שלי',
        chords,
        transpose,
        lyrics,
        sheet,
      };
      setSavedSongs((prev) => [song, ...prev].slice(0, 30));
      showToast('השיר נשמר');
    },
    [chords, transpose, lyrics, sheet, showToast],
  );

  const loadSong = useCallback(
    (song: SavedSong) => {
      setChords(song.chords);
      setTranspose(song.transpose);
      setLyrics(song.lyrics);
      setSheet(song.sheet.length ? song.sheet : parseSongText(song.lyrics).sheet);
      showToast('השיר נטען');
    },
    [showToast],
  );

  const deleteSong = useCallback(
    (id: string) => {
      setSavedSongs((prev) => prev.filter((s) => s.id !== id));
      showToast('השיר נמחק');
    },
    [showToast],
  );

  return (
    <div className="app" data-step={step}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-logo" aria-hidden="true">
            ♪
          </span>
          <div className="brand-text">
            <strong>ChordPad</strong>
            <span className="brand-sub">סינט אקורדים</span>
          </div>
        </div>
        <StepBar step={step} onStep={goStep} />
      </header>

      <main>
        {step === 1 ? (
          <LibraryScreen
            chords={chords}
            accidental={accidental}
            transpose={transpose}
            keyId={keyId}
            savedSongs={savedSongs}
            onAddChord={addChord}
            onRemoveAt={removeAt}
            onAddMany={addMany}
            onReplaceMany={replaceMany}
            onClearAll={clearAll}
            onPlay={() => goStep(2)}
            onPreview={previewChord}
            onAddKeyChords={addKeyChords}
            onStartDemo={startDemo}
            onSaveSong={saveSong}
            onLoadSong={loadSong}
            onDeleteSong={deleteSong}
            onSetAccidental={setAccidental}
            onSetKey={setKeyId}
          />
        ) : (
          <PerformanceScreen
            chords={chords}
            transpose={transpose}
            settings={settings}
            lyrics={lyrics}
            sheet={sheet}
            hintDismissed={hintDismissed}
            onDismissHint={dismissHint}
            onTranspose={transposeBy}
            onUpdateSettings={updateSettings}
            onUpdateLyrics={updateLyrics}
            onEdit={() => goStep(1)}
            onStartDemo={startDemo}
            onGoLibrary={() => goStep(1)}
          />
        )}
      </main>

      <Toasts toast={toast} />
      <UndoSnackbar undo={undo} onUndo={applyUndo} />
    </div>
  );
}
