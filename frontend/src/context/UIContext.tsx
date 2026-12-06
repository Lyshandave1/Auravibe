import React, { createContext, useContext, useState, useCallback, ReactNode } from "react";
import { Song, Playlist } from "@/types/api";

export interface UIContextType {
  addToPlaylistSong: Song | null;
  setAddToPlaylistSong: (song: Song | null) => void;
  openAddToPlaylist: (song: Song) => void;
  createPlaylistOpen: boolean;
  setCreatePlaylistOpen: (open: boolean) => void;
  openCreatePlaylist: () => void;
  uploadOpen: boolean;
  setUploadOpen: (open: boolean) => void;
  openUpload: () => void;
  feedbackOpen: boolean;
  setFeedbackOpen: (open: boolean) => void;
  openFeedback: () => void;
  helpOpen: boolean;
  setHelpOpen: (open: boolean) => void;
  openHelp: () => void;
  aboutOpen: boolean;
  setAboutOpen: (open: boolean) => void;
  openAbout: () => void;
  queueOpen: boolean;
  setQueueOpen: (open: boolean | ((q: boolean) => boolean)) => void;
  toggleQueue: () => void;
  renamePlaylist: Playlist | null;
  setRenamePlaylist: (pl: Playlist | null) => void;
  openRename: (pl: Playlist) => void;
  signInOpen: boolean;
  setSignInOpen: (open: boolean) => void;
  promptSignIn: () => void;
  premiumOpen: boolean;
  setPremiumOpen: (open: boolean) => void;
  openPremium: () => void;
}

const UIContext = createContext<UIContextType | null>(null);

export const useUI = () => {
  const context = useContext(UIContext);
  if (!context) {
    throw new Error("useUI must be used within a UIProvider");
  }
  return context;
};

export function UIProvider({ children }: { children: ReactNode }) {
  const [addToPlaylistSong, setAddToPlaylistSong] = useState<Song | null>(null);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [renamePlaylist, setRenamePlaylist] = useState<Playlist | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);

  const openAddToPlaylist = useCallback((song: Song) => setAddToPlaylistSong(song), []);
  const openCreatePlaylist = useCallback(() => setCreatePlaylistOpen(true), []);
  const openUpload = useCallback(() => setUploadOpen(true), []);
  const openFeedback = useCallback(() => setFeedbackOpen(true), []);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const openAbout = useCallback(() => setAboutOpen(true), []);
  const toggleQueue = useCallback(() => setQueueOpen((q) => !q), []);
  const openRename = useCallback((pl: Playlist) => setRenamePlaylist(pl), []);
  const promptSignIn = useCallback(() => setSignInOpen(true), []);
  const openPremium = useCallback(() => setPremiumOpen(true), []);

  return (
    <UIContext.Provider
      value={{
        addToPlaylistSong,
        setAddToPlaylistSong,
        openAddToPlaylist,
        createPlaylistOpen,
        setCreatePlaylistOpen,
        openCreatePlaylist,
        uploadOpen,
        setUploadOpen,
        openUpload,
        feedbackOpen,
        setFeedbackOpen,
        openFeedback,
        helpOpen,
        setHelpOpen,
        openHelp,
        aboutOpen,
        setAboutOpen,
        openAbout,
        queueOpen,
        setQueueOpen,
        toggleQueue,
        renamePlaylist,
        setRenamePlaylist,
        openRename,
        signInOpen,
        setSignInOpen,
        promptSignIn,
        premiumOpen,
        setPremiumOpen,
        openPremium,
      }}
    >
      {children}
    </UIContext.Provider>
  );
}
