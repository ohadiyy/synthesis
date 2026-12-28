import type { Chord, SheetLine } from './music/chords';
import type { PresetId } from './audio/synthEngine';

export interface Settings {
  preset: PresetId;
  /** 0 = warm and soft, 1 = bright and clear */
  warmth: number;
  /** 0 = silent, 1 = very loud */
  volume: number;
  bass: boolean;
  voiceLeading: boolean;
  octave: number;
  bpm: number;
  metronome: boolean;
}

export interface SavedSong {
  id: string;
  name: string;
  chords: Chord[];
  transpose: number;
  lyrics: string;
  sheet: SheetLine[];
}

export interface Demo {
  id: string;
  title: string;
  chords: string[];
}

export interface ToastMessage {
  id: number;
  text: string;
}

export interface UndoState {
  chords: Chord[];
  message: string;
}

export type Step = 1 | 2;
