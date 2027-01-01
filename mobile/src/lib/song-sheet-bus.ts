import { Keyboard } from "react-native";
import { Song } from "@/types/api";

export interface SongSheetOptions {
  playlistId?: string;
  playlistName?: string;
}

export type SongSheetPayload = { song: Song; options?: SongSheetOptions } | null;
type SongSheetListener = (payload: SongSheetPayload) => void;

let listener: SongSheetListener | null = null;

export function registerSongSheetListener(fn: SongSheetListener | null) {
  listener = fn;
}

export function emitOpenSongSheet(song: Song, options?: SongSheetOptions) {
  Keyboard.dismiss();
  listener?.({ song, options });
}

export function emitCloseSongSheet() {
  listener?.(null);
}
