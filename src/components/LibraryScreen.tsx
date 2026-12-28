import { useMemo, useState } from 'react';
import {
  KEYS,
  KEY_BY_ID,
  QUALITIES,
  QUALITY_BY_ID,
  ROOT_PCS,
  dedupeChords,
  displaySymbol,
  isInKey,
  isSameChord,
  kindOf,
  makeChord,
  noteName,
  parseSongText,
  type Accidental,
  type Chord,
  type SheetLine,
} from '../music/chords';
import { DEMOS } from '../music/songs';
import type { Demo, SavedSong } from '../types';

type Filter = 'all' | 'major' | 'minor' | 'other';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'הכל' },
  { id: 'major', label: "מז'ור" },
  { id: 'minor', label: 'מינור' },
  { id: 'other', label: 'אחרים' },
];

function matchesFilter(chord: Chord, filter: Filter): boolean {
  return filter === 'all' ? true : kindOf(chord) === filter;
}

interface LibraryScreenProps {
  chords: Chord[];
  accidental: Accidental;
  transpose: number;
  keyId: string;
  savedSongs: SavedSong[];
  onAddChord: (chord: Chord) => void;
  onRemoveAt: (index: number) => void;
  onAddMany: (chords: Chord[], message?: string, lyrics?: string, sheet?: SheetLine[]) => void;
  onReplaceMany: (chords: Chord[], message?: string, lyrics?: string, sheet?: SheetLine[]) => void;
  onClearAll: () => void;
  onPlay: () => void;
  onPreview: (chord: Chord) => void;
  onAddKeyChords: () => void;
  onStartDemo: (demo: Demo) => void;
  onSaveSong: (name: string) => void;
  onLoadSong: (song: SavedSong) => void;
  onDeleteSong: (id: string) => void;
  onSetAccidental: (accidental: Accidental) => void;
  onSetKey: (keyId: string) => void;
}

interface ChordCardProps {
  chord: Chord;
  inKey: boolean;
  added: boolean;
  onAdd: () => void;
  onPreview: () => void;
}

function ChordCard({ chord, inKey, added, onAdd, onPreview }: ChordCardProps) {
  const q = QUALITY_BY_ID[chord.quality];
  return (
    <article className={`chord-card kind-${q.kind}${inKey ? ' in-key' : ''}${added ? ' added' : ''}`}>
      <div className="cc-top">
        <span className="cc-name chord-sym" dir="ltr">
          {chord.symbol}
        </span>
        <span className="cc-badges">
          {added && <span className="badge badge-added">נוסף ✓</span>}
          {inKey && !added && <span className="badge badge-key">בסולם</span>}
        </span>
      </div>
      <div className="cc-sub">
        {q.label} · {q.hint}
      </div>
      <div className="cc-actions">
        <button
          type="button"
          className="btn ghost play-btn"
          onPointerDown={(e) => {
            e.preventDefault();
            onPreview();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onPreview();
            }
          }}
          aria-label={`נגן דוגמית של ${chord.symbol}`}
        >
          <span aria-hidden="true">▶</span>
          דוגמית
        </button>
        <button
          type="button"
          className={`btn add-btn${added ? ' added' : ' primary'}`}
          onClick={onAdd}
          aria-label={added ? `${chord.symbol} כבר בסרגל` : `הוסף ${chord.symbol}`}
        >
          {added ? 'נוסף ✓' : 'הוסף +'}
        </button>
      </div>
    </article>
  );
}

export function LibraryScreen({
  chords,
  accidental,
  transpose,
  keyId,
  savedSongs,
  onAddChord,
  onRemoveAt,
  onAddMany,
  onReplaceMany,
  onClearAll,
  onPlay,
  onPreview,
  onAddKeyChords,
  onStartDemo,
  onSaveSong,
  onLoadSong,
  onDeleteSong,
  onSetAccidental,
  onSetKey,
}: LibraryScreenProps) {
  const [selectedRoot, setSelectedRoot] = useState(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [slashBass, setSlashBass] = useState<number | null>(null);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteDedupe, setPasteDedupe] = useState(false);

  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [songsOpen, setSongsOpen] = useState(false);

  const key = KEY_BY_ID[keyId] ?? KEYS[0];
  const searchQuery = search.trim().toLowerCase();
  const isSearching = searchQuery.length > 0;

  const list = useMemo<Chord[]>(() => {
    if (searchQuery) {
      const out: Chord[] = [];
      for (const root of ROOT_PCS) {
        for (const q of QUALITIES) {
          const chord = makeChord(root, q.id, accidental, slashBass);
          if (
            chord.symbol.toLowerCase().includes(searchQuery) ||
            q.label.toLowerCase().includes(searchQuery) ||
            q.hint.includes(searchQuery)
          ) {
            out.push(chord);
          }
        }
      }
      return out.filter((c) => matchesFilter(c, filter));
    }
    return QUALITIES.filter((q) => q.group === 'basic' || advancedOpen)
      .filter((q) => matchesFilter(makeChord(selectedRoot, q.id, accidental, slashBass), filter))
      .map((q) => makeChord(selectedRoot, q.id, accidental, slashBass));
  }, [searchQuery, accidental, slashBass, filter, advancedOpen, selectedRoot]);

  const isAdded = (chord: Chord) => chords.some((c) => isSameChord(c, chord));

  const parsed = useMemo(() => parseSongText(pasteText), [pasteText]);
  const parsedList = useMemo(
    () => (pasteDedupe ? dedupeChords(parsed.chords) : parsed.chords),
    [parsed, pasteDedupe],
  );

  const closePaste = () => setPasteOpen(false);

  const importAppend = () => {
    if (!parsedList.length) return;
    onAddMany(parsedList, undefined, parsed.lyrics || undefined, parsed.lyrics ? parsed.sheet : undefined);
    setPasteOpen(false);
    setPasteText('');
  };

  const importReplace = () => {
    if (!parsedList.length) return;
    onReplaceMany(parsedList, undefined, parsed.lyrics || undefined, parsed.lyrics ? parsed.sheet : undefined);
    setPasteOpen(false);
    setPasteText('');
  };

  const submitSave = () => {
    onSaveSong(saveName.trim());
    setSaveName('');
    setSaveOpen(false);
  };

  return (
    <div className="library">
      {/* ---------------- Tray: the user's current chords ---------------- */}
      <section className="tray panel" aria-label="האקורדים שלי">
        <div className="tray-head">
          <div className="tray-title">
            <h2>האקורדים שלי</h2>
            <span className="count-badge" aria-label={`${chords.length} אקורדים`}>
              {chords.length}
            </span>
            <span className="tray-hint">
              {chords.length ? 'לחץ על ✕ כדי להסיר אקורד' : 'האקורדים שתוסיף יופיעו כאן'}
            </span>
          </div>
          <div className="tray-actions">
            {chords.length > 0 && (
              <button type="button" className="btn ghost" onClick={() => setSaveOpen((v) => !v)} aria-expanded={saveOpen}>
                שמור שיר
              </button>
            )}
            {savedSongs.length > 0 && (
              <button type="button" className="btn ghost" onClick={() => setSongsOpen(true)}>
                השירים שלי ({savedSongs.length})
              </button>
            )}
            {chords.length > 0 && (
              <button type="button" className="btn ghost danger" onClick={onClearAll}>
                נקה הכל
              </button>
            )}
            <button type="button" className="btn primary play-cta" onClick={onPlay} disabled={chords.length === 0}>
              נגן ▶
            </button>
          </div>
        </div>

        {chords.length > 0 && (
          <div className="tray-chips">
            {chords.map((c, i) => {
              const sym = displaySymbol(c, transpose);
              return (
                <span key={`${sym}-${i}`} className={`chip kind-${kindOf(c)}`}>
                  <span className="chip-sym chord-sym" dir="ltr">
                    {sym}
                  </span>
                  <button
                    type="button"
                    className="chip-remove"
                    onClick={() => onRemoveAt(i)}
                    aria-label={`הסר ${sym}`}
                  >
                    ✕
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {saveOpen && (
          <form
            className="save-row"
            onSubmit={(e) => {
              e.preventDefault();
              submitSave();
            }}
          >
            <input
              className="text-input"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="שם השיר (אפשר להשאיר ריק)"
              aria-label="שם השיר"
              maxLength={40}
            />
            <button type="submit" className="btn primary">
              שמור
            </button>
            <button type="button" className="btn ghost" onClick={() => setSaveOpen(false)}>
              ביטול
            </button>
          </form>
        )}
      </section>

      {/* ---------------- Empty state with demo songs ---------------- */}
      {chords.length === 0 && (
        <section className="empty-state library-empty">
          <div className="empty-icon" aria-hidden="true">
            🎹
          </div>
          <h2>מתחילים בשיר</h2>
          <p>בחר שיר הדגמה מהיר והאקורדים יופיעו מיד, או הוסף אקורדים מהספרייה למטה.</p>
          <div className="demo-pills">
            {DEMOS.map((d) => (
              <button key={d.id} type="button" className="pill demo" onClick={() => onStartDemo(d)}>
                {d.title}
              </button>
            ))}
          </div>
          <button type="button" className="btn primary" onClick={() => setPasteOpen(true)}>
            📋 הדבקה מהירה של שיר
          </button>
        </section>
      )}

      {/* ---------------- Tools: search, filter, quick paste ---------------- */}
      <section className="panel toolbar" aria-label="חיפוש וסינון">
        <div className="search-wrap">
          <span className="search-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.6-3.6" />
            </svg>
          </span>
          <input
            className="search"
            type="search"
            placeholder="חיפוש אקורד (למשל F#m)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="חיפוש אקורד"
            dir="auto"
          />
        </div>
        <div className="pills filter-pills" role="group" aria-label="סינון סוגי אקורדים">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`pill${filter === f.id ? ' active' : ''}`}
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn accent-outline paste-trigger" onClick={() => setPasteOpen(true)}>
          📋 הדבקה מהירה של שיר
        </button>
      </section>

      {/* ---------------- Key / scale helper ---------------- */}
      <section className="panel key-panel" aria-label="עזרת סולם">
        <div className="key-head">
          <div className="key-text">
            <h3>איזה אקורדים משתלבים?</h3>
            <p>בחר סולם. אקורדים שמתאימים יחד יסומנו בתג "בסולם".</p>
          </div>
          <div className="key-controls">
            <select
              className="select"
              value={keyId}
              onChange={(e) => onSetKey(e.target.value)}
              aria-label="בחירת סולם"
            >
              {KEYS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
            <button type="button" className="btn ghost" onClick={onAddKeyChords}>
              הוסף אקורדי סולם
            </button>
          </div>
        </div>
      </section>

      {/* ---------------- Chord library ---------------- */}
      <section className="panel library-panel" aria-label="ספריית אקורדים">
        <div className="lib-head">
          <div>
            <h3>
              {isSearching ? (
                'תוצאות חיפוש'
              ) : (
                <>
                  אקורדים על <span className="chord-sym" dir="ltr">{noteName(selectedRoot, accidental)}</span>
                </>
              )}
            </h3>
            <p>
              {isSearching
                ? 'לחץ על דוגמית כדי לשמוע, ועל הוסף כדי להוסיף לסרגל.'
                : 'לחץ על דוגמית כדי לשמוע. לחץ על הוסף כדי להוסיף לסרגל.'}
            </p>
          </div>
          <div className="acc-toggle" role="group" aria-label="סימן דיאז או במול">
            <button
              type="button"
              className={`pill mini${accidental === 'sharp' ? ' active' : ''}`}
              onClick={() => onSetAccidental('sharp')}
              aria-pressed={accidental === 'sharp'}
              aria-label="שמות עם דיאז (#)"
            >
              #
            </button>
            <button
              type="button"
              className={`pill mini${accidental === 'flat' ? ' active' : ''}`}
              onClick={() => onSetAccidental('flat')}
              aria-pressed={accidental === 'flat'}
              aria-label="שמות עם במול (♭)"
            >
              ♭
            </button>
          </div>
        </div>

        {!isSearching && (
          <div className="root-pills" role="group" aria-label="בחירת תו בסיס">
            {ROOT_PCS.map((pc) => (
              <button
                key={pc}
                type="button"
                className={`pill root${selectedRoot === pc ? ' active' : ''}`}
                onClick={() => setSelectedRoot(pc)}
                aria-pressed={selectedRoot === pc}
              >
                <span className="chord-sym" dir="ltr">
                  {noteName(pc, accidental)}
                </span>
              </button>
            ))}
          </div>
        )}

        {list.length === 0 ? (
          <p className="muted center search-empty">
            לא נמצא אקורד בשם הזה. נסה שם אחר, למשל C או Am, או החלף בין # ל־♭.
          </p>
        ) : (
          <div className="chord-grid">
            {list.map((c) => (
              <ChordCard
                key={`${c.symbol}|${c.quality}|${c.bass ?? ''}`}
                chord={c}
                inKey={isInKey(c, key)}
                added={isAdded(c)}
                onAdd={() => onAddChord(c)}
                onPreview={() => onPreview(c)}
              />
            ))}
          </div>
        )}

        {!isSearching && (
          <button
            type="button"
            className={`btn subtle wide more-btn${advancedOpen ? ' open' : ''}`}
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
          >
            {advancedOpen ? 'פחות סוגי אקורדים −' : 'עוד סוגי אקורדים +'}
          </button>
        )}

        {advancedOpen && !isSearching && (
          <div className="advanced-box">
            <div className="slash-head">
              <strong>בס מנוגן (Slash)</strong>
              <span>מוסיף תו בס מתחת לאקורד, למשל C/G</span>
            </div>
            <div className="pills">
              <button
                type="button"
                className={`pill mini${slashBass === null ? ' active' : ''}`}
                onClick={() => setSlashBass(null)}
                aria-pressed={slashBass === null}
              >
                ללא
              </button>
              {ROOT_PCS.map((pc) => (
                <button
                  key={pc}
                  type="button"
                  className={`pill mini${slashBass === pc ? ' active' : ''}`}
                  onClick={() => setSlashBass(pc)}
                  aria-pressed={slashBass === pc}
                >
                  <span className="chord-sym" dir="ltr">
                    {noteName(pc, accidental)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ---------------- Quick paste modal ---------------- */}
      {pasteOpen && (
        <div className="modal-backdrop" role="presentation" onClick={closePaste}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="הדבקה מהירה של שיר"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <h2>הדבקה מהירה של שיר</h2>
              <button type="button" className="icon-btn" onClick={closePaste} aria-label="סגור">
                ✕
              </button>
            </div>
            <p className="muted">
              הדבק כאן טקסט שהועתק מאתר אקורדים. נזהה את האקורדים לבד, גם אם יש שורות מילים, פסים או רווחים.
            </p>
            <textarea
              className="paste-area"
              autoFocus
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              dir="auto"
              placeholder={'C      G      Am     F\nכאן אפשר להדביק גם מילים עם אקורדים מעליהן'}
              aria-label="טקסט השיר להדבקה"
            />
            <div className="parsed-preview" aria-live="polite">
              <span className="parsed-title">אקורדים שזוהו:</span>
              {parsedList.length ? (
                <div className="parsed-chips">
                  {parsedList.map((c, i) => (
                    <span key={`${c.symbol}-${i}`} className={`parsed-chip kind-${kindOf(c)} chord-sym`} dir="ltr">
                      {c.symbol}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="muted">
                  {pasteText.trim() ? 'לא זוהה אף אקורד. נסה להדביק שוב.' : 'האקורדים יופיעו כאן מיד לאחר ההדבקה.'}
                </span>
              )}
            </div>
            {parsed.lyrics.trim().length > 0 && (
              <div className="lyrics-note">
                זוהו גם מילים · במסך הנגינה אפשר להציג אותן עם האקורדים מעליהן וללחוץ על כל אקורד.
              </div>
            )}
            <label className="check-row">
              <input
                type="checkbox"
                checked={pasteDedupe}
                onChange={(e) => setPasteDedupe(e.target.checked)}
              />
              <span>הסר אקורדים כפולים</span>
            </label>
            <div className="modal-actions">
              <button type="button" className="btn primary" disabled={!parsedList.length} onClick={importAppend}>
                הוסף לסרגל
              </button>
              <button type="button" className="btn ghost" disabled={!parsedList.length} onClick={importReplace}>
                החלף את הסרגל
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- Saved songs modal ---------------- */}
      {songsOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => setSongsOpen(false)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="השירים שלי"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <h2>השירים שלי</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSongsOpen(false)}
                aria-label="סגור"
              >
                ✕
              </button>
            </div>
            {savedSongs.length === 0 ? (
              <p className="muted">עדיין אין שירים שמורים. בחר אקורדים ולחץ "שמור שיר".</p>
            ) : (
              <ul className="song-list">
                {savedSongs.map((song) => (
                  <li key={song.id} className="song-item">
                    <div className="song-info">
                      <strong>{song.name}</strong>
                      <span className="song-chords chord-sym" dir="ltr">
                        {song.chords.map((c) => displaySymbol(c, song.transpose)).join(' · ')}
                      </span>
                    </div>
                    <div className="song-actions">
                      <button
                        type="button"
                        className="btn primary sm"
                        onClick={() => {
                          onLoadSong(song);
                          setSongsOpen(false);
                        }}
                      >
                        טען
                      </button>
                      <button type="button" className="btn ghost sm" onClick={() => onDeleteSong(song.id)}>
                        מחק
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
