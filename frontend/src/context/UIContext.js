import { createContext, useContext, useState, useCallback } from "react";

const UIContext = createContext(null);
export const useUI = () => useContext(UIContext);

export function UIProvider({ children }) {
  const [addToPlaylistSong, setAddToPlaylistSong] = useState(null);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [renamePlaylist, setRenamePlaylist] = useState(null);
  const [signInOpen, setSignInOpen] = useState(false);

  const openAddToPlaylist = useCallback((song) => setAddToPlaylistSong(song), []);
  const openCreatePlaylist = useCallback(() => setCreatePlaylistOpen(true), []);
  const openUpload = useCallback(() => setUploadOpen(true), []);
  const openFeedback = useCallback(() => setFeedbackOpen(true), []);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const openAbout = useCallback(() => setAboutOpen(true), []);
  const toggleQueue = useCallback(() => setQueueOpen((q) => !q), []);
  const openRename = useCallback((pl) => setRenamePlaylist(pl), []);
  const promptSignIn = useCallback(() => setSignInOpen(true), []);

  return (
    <UIContext.Provider value={{
      addToPlaylistSong, setAddToPlaylistSong, openAddToPlaylist,
      createPlaylistOpen, setCreatePlaylistOpen, openCreatePlaylist,
      uploadOpen, setUploadOpen, openUpload,
      feedbackOpen, setFeedbackOpen, openFeedback,
      helpOpen, setHelpOpen, openHelp,
      aboutOpen, setAboutOpen, openAbout,
      queueOpen, setQueueOpen, toggleQueue,
      renamePlaylist, setRenamePlaylist, openRename,
      signInOpen, setSignInOpen, promptSignIn,
    }}>
      {children}
    </UIContext.Provider>
  );
}
