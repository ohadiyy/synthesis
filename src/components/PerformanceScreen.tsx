import { useEffect, useRef, useState } from 'react';
import { PRESETS, synth, type PresetId } from '../audio/synthEngine';
import { chordNotes, displaySymbol, kindOf, qualityLabel, type Chord } from '../music/chords';
import { DEMOS } from '../music/songs';
import type { Demo, Settings } from '../types';

interface PerformanceScreenProps {
  chords: Chord[];
  transpose: number;
  settings: Settings;
  lyrics: string;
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

export function PerformanceScreen({
  chords,
  transpose,
  settings,
  lyrics,
  hintDismissed,
  onDismissHint,
  onTranspose,
  onUpdateSettings,
  onUpdateLyrics,
  onEdit,
  onStartDemo,
  onGoLibrary,
}: PerformanceScreenProps) {
  const [active, setActive] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const activeRef = useRef<number | null>(null);
  const prevUpper = useRef<number[] | null>(null);
  const hasChords = chords.length > 0;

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
    if (activeRef.current !== null) {
      synth.stop(0.25);
      activeRef.current = null;
      setActive(null);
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

  const togglePad = (index: number) => {
    const chord = chords[index];
    if (!chord) return;
    synth.ensure();

    // Tapping the sounding pad again fades it out.
    if (activeRef.current === index) {
      synth.stop(0.32);
      activeRef.current = null;
      setActive(null);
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
    activeRef.current = index;
    setActive(index);
  };

  const stopAll = () => {
    synth.stop(0.4);
    activeRef.current = null;
    prevUpper.current = null;
    setActive(null);
  };

  const choosePreset = (id: PresetId) => {
    if (id === settings.preset) return;
    onUpdateSettings({ preset: id });
    synth.setPreset(id);
    const current = activeRef.current;
    if (current !== null && chords[current]) {
      synth.ensure();
      const { all, upper } = chordNotes(
        chords[current],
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

  const transposeLabel = transpose > 0 ? `+${transpose}` : String(transpose);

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

          <div className="pads-wrap">
            <div className="pads" data-count={chords.length}>
              {chords.map((chord, i) => {
                const kind = kindOf(chord);
                const isActive = active === i;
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
            className={`btn stop-btn${active !== null ? ' live' : ''}`}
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
