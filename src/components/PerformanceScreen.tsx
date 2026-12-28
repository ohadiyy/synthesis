import { useEffect, useRef, useState } from 'react';
import { PRESETS, synth, type PresetId } from '../audio/synthEngine';
import {
  chordNotes,
  displaySymbol,
  kindOf,
  qualityLabel,
  type Chord,
  type SheetChord,
  type SheetLine,
} from '../music/chords';
import { DEMOS } from '../music/songs';
import type { Demo, Settings } from '../types';

interface PerformanceScreenProps {
  chords: Chord[];
  transpose: number;
  settings: Settings;
  lyrics: string;
  sheet: SheetLine[];
  hintDismissed: boolean;
  onDismissHint: () => void;
  onTranspose: (delta: number) => void;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onUpdateLyrics: (lyrics: string) => void;
  onEdit: () => void;
  onStartDemo: (demo: Demo) => void;
  onGoLibrary: () => void;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface SwitchProps {
  checked: boolean;
  onChange: () => void;
  label: string;
  sub: string;
}

function Switch({ checked, onChange, label, sub }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`switch-row${checked ? ' on' : ''}`}
      onClick={onChange}
    >
      <span className="switch-text">
        <span className="setting-label">{label}</span>
        <span className="setting-sub">{sub}</span>
      </span>
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
    </button>
  );
}

/** Identity of a chord for highlighting and for matching a lyric chord to its pad. */
const chordKey = (c: Chord) => `${c.root}|${c.quality}|${c.bass ?? ''}|${c.flat ? 'b' : 's'}`;

const LYRICS_VIEW_KEY = 'chordpad.lyricsView.v1';

const readLyricsView = (): boolean => {
  try {
    return localStorage.getItem(LYRICS_VIEW_KEY) === 'true';
  } catch {
    return false;
  }
};

interface SheetChordButtonProps {
  chord: Chord;
  transpose: number;
  activeKey: string | null;
  onPlay: (chord: Chord) => void;
}

function SheetChordButton({ chord, transpose, activeKey, onPlay }: SheetChordButtonProps) {
  const sym = displaySymbol(chord, transpose);
  const active = activeKey === chordKey(chord);
  return (
    <button
      type="button"
      className={`sheet-chord kind-${kindOf(chord)}${active ? ' active' : ''}`}
      aria-pressed={active}
      aria-label={`נגן אקורד ${sym}`}
      onPointerDown={(e) => {
        e.preventDefault();
        onPlay(chord);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay(chord);
        }
      }}
    >
      <span className="chord-sym" dir="ltr">
        {sym}
      </span>
    </button>
  );
}

interface SheetViewProps {
  sheet: SheetLine[];
  transpose: number;
  activeKey: string | null;
  onPlay: (chord: Chord) => void;
}

/** Lyrics with a pressable chord above each word where the chord changes. */
function SheetView({ sheet, transpose, activeKey, onPlay }: SheetViewProps) {
  return (
    <>
      {sheet.map((line, li) => {
        const words = line.lyric ? line.lyric.trim().split(/\s+/).filter(Boolean) : [];
        if (!words.length) {
          if (!line.chords.length) return <div key={li} className="sheet-gap" aria-hidden="true" />;
          return (
            <div key={li} className="sheet-chordrow">
              {line.chords.map((sc, ci) => (
                <SheetChordButton
                  key={ci}
                  chord={sc.chord}
                  transpose={transpose}
                  activeKey={activeKey}
                  onPlay={onPlay}
                />
              ))}
            </div>
          );
        }

        const byWord: SheetChord[][] = words.map(() => []);
        for (const sc of line.chords) {
          const idx = Math.min(Math.max(sc.word, 0), words.length - 1);
          byWord[idx].push(sc);
        }

        return (
          <div key={li} className="sheet-line" dir="auto">
            {words.map((word, wi) => (
              <span key={wi} className="sheet-unit">
                {byWord[wi].length > 0 && (
                  <span className="sheet-chords">
                    {byWord[wi].map((sc, ci) => (
                      <SheetChordButton
                        key={ci}
                        chord={sc.chord}
                        transpose={transpose}
                        activeKey={activeKey}
                        onPlay={onPlay}
                      />
                    ))}
                  </span>
                )}
                <span className="sheet-word">{word}</span>
              </span>
            ))}
          </div>
        );
      })}
    </>
  );
}

interface Playing {
  key: string;
  chord: Chord;
  /** Index of the pad that started the chord, or null when it was started from the lyric sheet. */
  pad: number | null;
}

export function PerformanceScreen({
  chords,
  transpose,
  settings,
  lyrics,
  sheet,
  hintDismissed,
  onDismissHint,
  onTranspose,
  onUpdateSettings,
  onUpdateLyrics,
  onEdit,
  onStartDemo,
  onGoLibrary,
}: PerformanceScreenProps) {
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState<boolean>(readLyricsView);
  const playingRef = useRef<Playing | null>(null);
  const prevUpper = useRef<number[] | null>(null);
  const hasChords = chords.length > 0;
  const activeKey = playing?.key ?? null;
  const volPct = Math.round(settings.volume * 100);

  // Stop sound when leaving the performance screen.
  useEffect(
    () => () => {
      synth.stop(0.2);
      synth.stopPreviews();
    },
    [],
  );

  // A changed key/octave/voice-leading setting invalidates the sounding chord.
  useEffect(() => {
    prevUpper.current = null;
    if (playingRef.current) {
      synth.stop(0.25);
      playingRef.current = null;
      setPlaying(null);
    }
  }, [transpose, settings.octave, settings.voiceLeading]);

  // Keep the tablet screen awake during performance (silent fallback if unsupported).
  useEffect(() => {
    if (!hasChords) return undefined;
    let lock: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const request = async () => {
      try {
        const wakeLock = (
          navigator as Navigator & {
            wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
          }
        ).wakeLock;
        if (!wakeLock || document.visibilityState !== 'visible') return;
        const sentinel = await wakeLock.request('screen');
        if (cancelled) {
          void sentinel.release().catch(() => undefined);
          return;
        }
        lock = sentinel;
      } catch {
        /* wake lock not available: continue silently */
      }
    };

    void request();
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !lock) void request();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (lock) void lock.release().catch(() => undefined);
    };
  }, [hasChords]);

  /** Play a chord, or fade it out when it is already the sounding chord. */
  const playFromChord = (chord: Chord, pad: number | null) => {
    synth.ensure();
    const key = chordKey(chord);

    // Tapping the sounding chord again fades it out.
    if (playingRef.current && playingRef.current.key === key) {
      synth.stop(0.32);
      playingRef.current = null;
      setPlaying(null);
      return;
    }

    const { all, upper } = chordNotes(
      chord,
      transpose,
      settings.octave,
      settings.bass,
      prevUpper.current,
      settings.voiceLeading,
    );
    prevUpper.current = upper;
    synth.playChord(all);
    const next: Playing = { key, chord, pad };
    playingRef.current = next;
    setPlaying(next);
  };

  const togglePad = (index: number) => {
    const chord = chords[index];
    if (!chord) return;
    playFromChord(chord, index);
  };

  /** A chord tapped in the lyrics plays its pad when one exists, and highlights both. */
  const playSheetChord = (chord: Chord) => {
    const key = chordKey(chord);
    const pad = chords.findIndex((c) => chordKey(c) === key);
    playFromChord(chord, pad >= 0 ? pad : null);
  };

  const stopAll = () => {
    synth.stop(0.4);
    playingRef.current = null;
    prevUpper.current = null;
    setPlaying(null);
  };

  const choosePreset = (id: PresetId) => {
    if (id === settings.preset) return;
    onUpdateSettings({ preset: id });
    synth.setPreset(id);
    const current = playingRef.current;
    if (current) {
      synth.ensure();
      const { all, upper } = chordNotes(
        current.chord,
        transpose,
        settings.octave,
        settings.bass,
        null,
        false,
      );
      prevUpper.current = upper;
      synth.playChord(all);
    }
  };

  const toggleLyrics = () => {
    setLyricsOpen((v) => {
      const next = !v;
      try {
        localStorage.setItem(LYRICS_VIEW_KEY, String(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const transposeLabel = transpose > 0 ? `+${transpose}` : String(transpose);
  const sheetHasChords = sheet.some((line) => line.chords.length > 0);

  return (
    <div className="perf">
      {!hasChords ? (
        <section className="empty-state perf-empty">
          <div className="empty-icon" aria-hidden="true">
            🎹
          </div>
          <h2>עוד לא נבחרו אקורדים</h2>
          <p>בחר שיר הדגמה מהיר כדי להתחיל לנגן מיד, או חזור לבחירת אקורדים.</p>
          <div className="demo-pills">
            {DEMOS.map((d) => (
              <button key={d.id} type="button" className="pill demo" onClick={() => onStartDemo(d)}>
                {d.title}
              </button>
            ))}
          </div>
          <button type="button" className="btn primary" onClick={onGoLibrary}>
            לבחירת אקורדים
          </button>
        </section>
      ) : (
        <>
          {!hintDismissed && (
            <div className="hint-banner" role="status">
              <span>לחץ על אקורד כדי לנגן ברציפות · לחץ שוב או על 'עצור' להשתקה</span>
              <button type="button" className="btn tiny" onClick={onDismissHint}>
                הבנתי
              </button>
            </div>
          )}

          <div className={`stage${lyricsOpen ? ' with-lyrics' : ''}`}>
            <div className="pads-wrap">
              <div className="pads" data-count={chords.length}>
                {chords.map((chord, i) => {
                  const kind = kindOf(chord);
                  const isActive = activeKey === chordKey(chord);
                  return (
                    <button
                      key={`${chord.symbol}|${chord.quality}|${chord.bass ?? ''}|${i}`}
                      type="button"
                      className={`pad kind-${kind}${isActive ? ' active' : ''}`}
                      aria-pressed={isActive}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        togglePad(i);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          togglePad(i);
                        }
                      }}
                      aria-label={`נגן אקורד ${displaySymbol(chord, transpose)}`}
                    >
                      <span className="pad-index" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="pad-name chord-sym" dir="ltr">
                        {displaySymbol(chord, transpose)}
                      </span>
                      <span className="pad-tag">{qualityLabel(chord)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {lyricsOpen && (
              <section className="lyrics-pane" aria-label="מילות השיר עם אקורדים">
                <div className="lyrics-head">
                  <h2>מילים ואקורדים</h2>
                  {sheetHasChords && <span className="lyrics-hint">לחץ על אקורד כדי לנגן</span>}
                </div>
                <div className="lyrics-scroll">
                  {sheet.length ? (
                    <SheetView
                      sheet={sheet}
                      transpose={transpose}
                      activeKey={activeKey}
                      onPlay={playSheetChord}
                    />
                  ) : (
                    <p className="lyrics-empty">
                      אין עדיין מילים לשיר הזה. הדבק שיר שלם עם מילים ואקורדים בלחצן "הדבקה מהירה של שיר"
                      במסך בחירת האקורדים, או הקלד מילים בלשונית "הגדרות / מילים".
                    </p>
                  )}
                </div>
              </section>
            )}
          </div>
        </>
      )}

      {/* ---------------- Control bar ---------------- */}
      {hasChords && (
        <div className="playbar" role="toolbar" aria-label="שליטה בנגינה">
          <button type="button" className="btn ghost edit-btn" onClick={onEdit}>
            ✎ עריכה
          </button>

          <button
            type="button"
            className={`btn stop-btn${playing ? ' live' : ''}`}
            onClick={stopAll}
            aria-label="עצור נגינה"
          >
            <span aria-hidden="true">■</span> עצור
          </button>

          <div className="transpose-group">
            <span className="tg-label">שינוי טון (לקול שלך)</span>
            <div className="tg-controls">
              <button
                type="button"
                className="round-btn"
                onClick={() => onTranspose(-1)}
                aria-label="הורד טון בחצי צעד"
              >
                −
              </button>
              <span className="tg-value chord-sym" dir="ltr" aria-live="polite">
                {transposeLabel}
              </span>
              <button
                type="button"
                className="round-btn"
                onClick={() => onTranspose(1)}
                aria-label="העלה טון בחצי צעד"
              >
                +
              </button>
            </div>
          </div>

          <div className="presets" role="group" aria-label="צליל הנגינה">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pill preset${settings.preset === p.id ? ' active' : ''}`}
                onClick={() => choosePreset(p.id)}
                aria-pressed={settings.preset === p.id}
                title={p.hint}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`btn ghost lyrics-btn${lyricsOpen ? ' open' : ''}`}
            onClick={toggleLyrics}
            aria-expanded={lyricsOpen}
            aria-pressed={lyricsOpen}
            title="הצג את מילות השיר עם האקורדים מעליהן, לצד הכפתורים"
          >
            ♪ מילים
          </button>

          <div className="volume-group">
            <span className="tg-label">עוצמה</span>
            <div className="vol-controls">
              <span className="vol-ico" aria-hidden="true">
                🔊
              </span>
              <input
                className="range vol-range"
                dir="ltr"
                type="range"
                min={0}
                max={100}
                step={1}
                value={volPct}
                onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) / 100 })}
                aria-label="עוצמת השמע"
              />
              <span className="vol-value chord-sym" dir="ltr" aria-live="polite">
                {volPct}%
              </span>
            </div>
          </div>

          <button
            type="button"
            className={`btn ghost settings-btn${drawerOpen ? ' open' : ''}`}
            onClick={() => setDrawerOpen((v) => !v)}
            aria-expanded={drawerOpen}
          >
            הגדרות / מילים
          </button>
        </div>
      )}

      {/* ---------------- Settings + lyrics drawer ---------------- */}
      {drawerOpen && hasChords && (
        <>
          <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />
          <section className="drawer" aria-label="הגדרות ומילים">
            <div className="drawer-head">
              <h2>הגדרות / מילים</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="סגור הגדרות"
              >
                ✕
              </button>
            </div>

            <div className="drawer-grid">
              <div className="setting">
                <label className="setting-label" htmlFor="volume">
                  עוצמת שמע (ווליום)
                </label>
                <p className="setting-sub">גרור ימינה כדי להגביר. בקצה הימני הווליום חזק מאוד.</p>
                <input
                  id="volume"
                  className="range"
                  dir="ltr"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={volPct}
                  onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) / 100 })}
                />
                <div className="range-ends" aria-hidden="true">
                  <span>שקט</span>
                  <span>חזק מאוד</span>
                </div>
              </div>

              <div className="setting">
                <label className="setting-label" htmlFor="warmth">
                  חום ורכות צליל
                </label>
                <p className="setting-sub">בצד שמאל: חם ורך. בצד ימין: בהיר וצלול.</p>
                <input
                  id="warmth"
                  className="range"
                  dir="ltr"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={settings.warmth}
                  onChange={(e) => onUpdateSettings({ warmth: Number(e.target.value) })}
                />
                <div className="range-ends" aria-hidden="true">
                  <span>בהיר</span>
                  <span>חם ורך</span>
                </div>
              </div>

              <Switch
                checked={settings.bass}
                onChange={() => onUpdateSettings({ bass: !settings.bass })}
                label="בס עמוק יותר"
                sub="מוסיף צליל בס עמוק מתחת לכל אקורד"
              />

              <Switch
                checked={settings.voiceLeading}
                onChange={() => onUpdateSettings({ voiceLeading: !settings.voiceLeading })}
                label="מעברים חלקים בין אקורדים"
                sub="בוחר את הצלילים הקרובים ביותר לאקורד הקודם"
              />

              <div className="setting">
                <span className="setting-label">אוקטבה</span>
                <p className="setting-sub">גובה הצליל הכללי</p>
                <div className="segmented" role="group" aria-label="אוקטבה">
                  {[
                    { value: -1, label: 'נמוכה' },
                    { value: 0, label: 'רגילה' },
                    { value: 1, label: 'גבוהה' },
                  ].map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      className={`seg-btn${settings.octave === o.value ? ' active' : ''}`}
                      onClick={() => onUpdateSettings({ octave: o.value })}
                      aria-pressed={settings.octave === o.value}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting">
                <Switch
                  checked={settings.metronome}
                  onChange={() => onUpdateSettings({ metronome: !settings.metronome })}
                  label="מטרונום"
                  sub="תיקתוק קצבי ושקט ברקע"
                />
                {settings.metronome && (
                  <div className="bpm-row">
                    <input
                      className="range"
                      dir="ltr"
                      type="range"
                      min={50}
                      max={180}
                      step={1}
                      value={settings.bpm}
                      onChange={(e) => onUpdateSettings({ bpm: Number(e.target.value) })}
                      aria-label="קצב בדקות"
                    />
                    <span className="bpm-value chord-sym" dir="ltr">
                      {settings.bpm} BPM
                    </span>
                  </div>
                )}
              </div>

              <div className="setting lyrics-setting">
                <label className="setting-label" htmlFor="lyrics">
                  מילים
                </label>
                <p className="setting-sub">
                  מילים ואקורדים מההדבקה המהירה מוצגים במסך הנגינה בלחיצה על "מילים" בסרגל. אפשר גם
                  להקליד כאן אקורד בתוך סוגריים לפני מילה, למשל ‎[C]יש לי חלום‎.
                </p>
                <textarea
                  id="lyrics"
                  className="lyrics-area"
                  value={lyrics}
                  onChange={(e) => onUpdateLyrics(e.target.value)}
                  dir="auto"
                  placeholder="אפשר להקליד כאן מילים, או להדביק שיר שלם ב'הדבקה מהירה' במסך בחירת האקורדים"
                />
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
