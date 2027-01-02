import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(
  __dirname,
  "../node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/AudioControlsService.kt"
);

if (!fs.existsSync(target)) {
  process.exit(0);
}

let src = fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n");
let changed = false;

if (!src.includes("import androidx.media3.common.C")) {
  src = src.replace(
    "import androidx.media3.common.ForwardingPlayer",
    "import androidx.media3.common.C\nimport androidx.media3.common.ForwardingPlayer"
  );
  changed = true;
}

const prevOld = `.setSessionCommand(SessionCommand(ACTION_PREVIOUS_TRACK, Bundle.EMPTY))`;
const prevNew = `.setPlayerCommand(Player.COMMAND_SEEK_TO_PREVIOUS)`;
if (src.includes(prevOld)) {
  src = src.replace(prevOld, prevNew);
  changed = true;
}

const nextOld = `.setSessionCommand(SessionCommand(ACTION_NEXT_TRACK, Bundle.EMPTY))`;
const nextNew = `.setPlayerCommand(Player.COMMAND_SEEK_TO_NEXT)`;
if (src.includes(nextOld)) {
  src = src.replace(nextOld, nextNew);
  changed = true;
}

const cmdsOld = `      override fun getAvailableCommands(): Player.Commands {
        val commands = super.getAvailableCommands().buildUpon()
        if (isLive) {
          commands.remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        }
        return commands.build()
      }`;

const cmdsNew = `      override fun isCurrentMediaItemSeekable(): Boolean {
        return !isLive
      }

      override fun getPlaybackState(): Int {
        val state = super.getPlaybackState()
        if (state == Player.STATE_BUFFERING && playWhenReady) {
          return Player.STATE_READY
        }
        return state
      }

      override fun isPlaying(): Boolean {
        if (super.getPlaybackState() == Player.STATE_BUFFERING && playWhenReady) {
          return true
        }
        return super.isPlaying()
      }

      override fun getCurrentPosition(): Long {
        return if (super.getPlaybackState() == Player.STATE_BUFFERING && super.getDuration() == C.TIME_UNSET) 0L else super.getCurrentPosition()
      }

      override fun getAvailableCommands(): Player.Commands {
        val commands = super.getAvailableCommands().buildUpon()
        if (isLive) {
          commands.remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        } else {
          commands.add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        }
        if (playable.supportsPreviousTrack) {
          commands.add(Player.COMMAND_SEEK_TO_PREVIOUS)
          commands.add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
        }
        if (playable.supportsNextTrack) {
          commands.add(Player.COMMAND_SEEK_TO_NEXT)
          commands.add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
        }
        return commands.build()
      }

      override fun isCommandAvailable(command: Int): Boolean {
        if (!isLive && command == Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM) return true
        if (playable.supportsPreviousTrack && (command == Player.COMMAND_SEEK_TO_PREVIOUS || command == Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)) return true
        if (playable.supportsNextTrack && (command == Player.COMMAND_SEEK_TO_NEXT || command == Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)) return true
        return super.isCommandAvailable(command)
      }

      override fun hasNextMediaItem(): Boolean =
        if (playable.supportsNextTrack) true else super.hasNextMediaItem()

      override fun hasPreviousMediaItem(): Boolean =
        if (playable.supportsPreviousTrack) true else super.hasPreviousMediaItem()

      override fun seekToNext() {
        if (playable.supportsNextTrack) playable.nextTrack() else super.seekToNext()
      }

      override fun seekToNextMediaItem() {
        if (playable.supportsNextTrack) playable.nextTrack() else super.seekToNextMediaItem()
      }

      override fun seekToPrevious() {
        if (playable.supportsPreviousTrack) playable.previousTrack() else super.seekToPrevious()
      }

      override fun seekToPreviousMediaItem() {
        if (playable.supportsPreviousTrack) playable.previousTrack() else super.seekToPreviousMediaItem()
      }`;

if (src.includes(cmdsOld)) {
  src = src.replace(cmdsOld, cmdsNew);
  changed = true;
}

const setOptsOld = `  fun setPlayableOptions(
    playable: LockScreenPlayable,
    metadata: Metadata?,
    options: AudioLockScreenOptions?
  ) {
    if (playable == currentPlayable) {
      currentMetadata = metadata`;

const setOptsNew = `  fun setPlayableOptions(
    playable: LockScreenPlayable,
    metadata: Metadata?,
    options: AudioLockScreenOptions?
  ) {
    if (playable == currentPlayable) {
      if (mediaSession != null && options == currentOptions) {
        updateMetadataInternal(playable, metadata)
        updateSessionCustomLayout(playable.player.isPlaying)
        return
      }
      currentMetadata = metadata`;

if (src.includes(setOptsOld)) {
  src = src.replace(setOptsOld, setOptsNew);
  changed = true;
}

const stateOld = `      override fun onPlaybackStateChanged(playbackState: Int) {
        postOrStartForegroundNotification(startInForeground = false)
      }`;

const stateNew = `      override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == Player.STATE_READY) {
          updateSessionCustomLayout(playable.player.isPlaying)
          sessionMetadataPlayer?.forceRefreshMetadata()
        }
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPositionDiscontinuity(
        oldPosition: Player.PositionInfo,
        newPosition: Player.PositionInfo,
        reason: Int
      ) {
        sessionMetadataPlayer?.forceRefreshMetadata()
      }

      override fun onMediaItemTransition(mediaItem: androidx.media3.common.MediaItem?, reason: Int) {
        sessionMetadataPlayer?.forceRefreshMetadata()
      }`;

if (src.includes(stateOld)) {
  src = src.replace(stateOld, stateNew);
  changed = true;
}

const visOld = `      .setContentIntent(buildContentIntent())
      .setAutoCancel(false)
      .setCategory(NotificationCompat.CATEGORY_TRANSPORT)`;

const visNew = `      .setContentIntent(buildContentIntent())
      .setAutoCancel(false)
      .setOngoing(true)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setCategory(NotificationCompat.CATEGORY_TRANSPORT)`;

if (src.includes(visOld)) {
  src = src.replace(visOld, visNew);
  changed = true;
}

const sdkActionsOld = `    // Older Android system UI expects explicit notification actions for transport controls.
    if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.S_V2) {`;

const sdkActionsNew = `    // Attach explicit transport actions on ALL Android versions so both stock Media3 SystemUI
    // and OEM Control Centers (e.g. Transsion HiOS/XOS) see Prev / Play-Pause / Next as active.
    run {`;

if (src.includes(sdkActionsOld)) {
  src = src.replace(sdkActionsOld, sdkActionsNew);
  changed = true;
}

const layoutOld = `  private fun updateSessionCustomLayout(isPlaying: Boolean) {
    val session = mediaSession ?: return
    val mediaButtons = mutableListOf<CommandButton>()

    val playable = currentPlayable`;

const layoutNew = `  private fun updateSessionCustomLayout(isPlaying: Boolean) {
    val session = mediaSession ?: return
    val playable = currentPlayable

    if (
      currentOptions?.showPreviousTrack == true &&
      currentOptions?.showNextTrack == true &&
      playable?.supportsPreviousTrack == true &&
      playable?.supportsNextTrack == true
    ) {
      // Leave customLayout & mediaButtonPreferences empty so Media3 MediaSessionLegacyStub
      // preserves ACTION_SKIP_TO_PREVIOUS (16L) & ACTION_SKIP_TO_NEXT (32L) in PlaybackStateCompat.
      session.setCustomLayout(emptyList())
      session.setMediaButtonPreferences(emptyList())
      return
    }

    val mediaButtons = mutableListOf<CommandButton>()`;

if (src.includes(layoutOld)) {
  src = src.replace(layoutOld, layoutNew);
  changed = true;
}

if (changed) {
  fs.writeFileSync(target, src, "utf8");
  console.log("[patch-expo-audio] Applied MediaSession Prev/Next/Seek fix to AudioControlsService.kt");
}

// Add forceRefreshMetadata() to MetadataInjectingPlayer.kt so Song #1 duration & seek bar activate immediately on STATE_READY
const metaTarget = path.resolve(
  __dirname,
  "../node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/MetadataInjectingPlayer.kt"
);
if (fs.existsSync(metaTarget)) {
  let metaSrc = fs.readFileSync(metaTarget, "utf8").replace(/\r\n/g, "\n");
  if (!metaSrc.includes("fun forceRefreshMetadata()")) {
    const metaOld = `    currentListeners.forEach {
      it.onEvents(this, events)
    }
  }`;
    const metaNew = `    currentListeners.forEach {
      it.onEvents(this, events)
    }
  }

  fun forceRefreshMetadata() {
    if (Looper.myLooper() != applicationLooper) {
      handler.post { forceRefreshMetadata() }
      return
    }
    val current = mediaMetadata
    val state = playbackState
    val events = Player.Events(
      FlagSet.Builder()
        .add(Player.EVENT_MEDIA_METADATA_CHANGED)
        .add(Player.EVENT_TIMELINE_CHANGED)
        .add(Player.EVENT_PLAYBACK_STATE_CHANGED)
        .add(Player.EVENT_POSITION_DISCONTINUITY)
        .build()
    )
    val currentListeners = synchronized(listeners) {
      listeners.keys.toList()
    }
    currentListeners.forEach {
      it.onMediaMetadataChanged(current)
      it.onPlaybackStateChanged(state)
    }
    currentListeners.forEach {
      it.onEvents(this, events)
    }
  }`;
    if (metaSrc.includes(metaOld)) {
      metaSrc = metaSrc.replace(metaOld, metaNew);
      fs.writeFileSync(metaTarget, metaSrc, "utf8");
      console.log("[patch-expo-audio] Added forceRefreshMetadata() to MetadataInjectingPlayer.kt");
    }
  }
}

// Tune ExoPlayer LoadControl + 128MB local SimpleCache in AudioPlaylist.kt for instant 0ms seeking & Prev/Next
const playlistTarget = path.resolve(
  __dirname,
  "../node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioPlaylist.kt"
);
if (fs.existsSync(playlistTarget)) {
  let plSrc = fs.readFileSync(playlistTarget, "utf8").replace(/\r\n/g, "\n");
  let plChanged = false;
  if (!plSrc.includes("import androidx.media3.common.C")) {
    plSrc = plSrc.replace(
      "import androidx.media3.common.AudioAttributes",
      "import androidx.media3.common.AudioAttributes\nimport androidx.media3.common.C"
    );
    plChanged = true;
  }
  if (!plSrc.includes("import androidx.media3.exoplayer.DefaultLoadControl")) {
    plSrc = plSrc.replace(
      "import androidx.media3.exoplayer.ExoPlayer",
      "import androidx.media3.exoplayer.DefaultLoadControl\nimport androidx.media3.exoplayer.ExoPlayer"
    );
    plChanged = true;
  }
  if (!plSrc.includes("import androidx.media3.datasource.cache.SimpleCache")) {
    plSrc = plSrc.replace(
      "import androidx.media3.datasource.DataSource",
      "import androidx.media3.database.StandaloneDatabaseProvider\nimport androidx.media3.datasource.DataSource\nimport androidx.media3.datasource.cache.CacheDataSource\nimport androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor\nimport androidx.media3.datasource.cache.SimpleCache"
    );
    plChanged = true;
  }
  if (!plSrc.includes("import java.io.File")) {
    plSrc = plSrc.replace(
      "import java.lang.ref.WeakReference",
      "import java.io.File\nimport java.lang.ref.WeakReference"
    );
    plChanged = true;
  }
  const builderOld = `    .setHandleAudioBecomingNoisy(true)
    .setMediaSourceFactory(DefaultMediaSourceFactory(context).setDataSourceFactory(dataSourceFactory))`;
  const builderNew = `    .setHandleAudioBecomingNoisy(true)
    .setWakeMode(C.WAKE_MODE_NETWORK)
    .setLoadControl(
      DefaultLoadControl.Builder()
        .setBufferDurationsMs(15_000, 180_000, 100, 150)
        .setBackBuffer(60_000, true)
        .setPrioritizeTimeOverSizeThresholds(true)
        .build()
    )
    .setMediaSourceFactory(
      DefaultMediaSourceFactory(context).setDataSourceFactory(
        createCachedDataSourceFactory(context, dataSourceFactory)
      )
    )`;
  if (plSrc.includes(builderOld)) {
    plSrc = plSrc.replace(builderOld, builderNew);
    plChanged = true;
  }
  const releaseOld = `    serviceConnection.unbind()
    super.releasePlayer()
  }
}`;
  const releaseNew = `    serviceConnection.unbind()
    super.releasePlayer()
  }

  companion object {
    @Volatile
    private var sharedCache: SimpleCache? = null

    private fun getSharedCache(context: Context): SimpleCache {
      return sharedCache ?: synchronized(this) {
        sharedCache ?: SimpleCache(
          File(context.applicationContext.cacheDir, "auravibe_audio_cache"),
          LeastRecentlyUsedCacheEvictor(128L * 1024L * 1024L),
          StandaloneDatabaseProvider(context.applicationContext)
        ).also { sharedCache = it }
      }
    }

    private fun createCachedDataSourceFactory(
      context: Context,
      upstream: DataSource.Factory
    ): DataSource.Factory {
      return try {
        CacheDataSource.Factory()
          .setCache(getSharedCache(context))
          .setUpstreamDataSourceFactory(upstream)
          .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
      } catch (_: Exception) {
        upstream
      }
    }
  }
}`;
  if (!plSrc.includes("private var sharedCache: SimpleCache?") && plSrc.includes(releaseOld)) {
    plSrc = plSrc.replace(releaseOld, releaseNew);
    plChanged = true;
  }
  const navOld = `  fun next() {
    if (ref.hasNextMediaItem()) {
      ref.seekToNextMediaItem()
    } else if (loopMode == LoopMode.ALL && trackCount > 0) {
      ref.seekToDefaultPosition(0)
    }
  }

  fun previous() {
    if (ref.hasPreviousMediaItem()) {
      ref.seekToPreviousMediaItem()
    } else if (loopMode == LoopMode.ALL && trackCount > 0) {
      ref.seekToDefaultPosition(trackCount - 1)
    }
  }`;
  const navNew = `  fun next() {
    if (ref.hasNextMediaItem()) {
      ref.seekToNextMediaItem()
    } else if (loopMode == LoopMode.ALL && trackCount > 0) {
      ref.seekToDefaultPosition(0)
    }
    if (ref.playbackState == Player.STATE_IDLE) {
      ref.prepare()
    }
    requestPlay()
  }

  fun previous() {
    if (ref.hasPreviousMediaItem()) {
      ref.seekToPreviousMediaItem()
    } else if (loopMode == LoopMode.ALL && trackCount > 0) {
      ref.seekToDefaultPosition(trackCount - 1)
    }
    if (ref.playbackState == Player.STATE_IDLE) {
      ref.prepare()
    }
    requestPlay()
  }`;
  if (plSrc.includes(navOld)) {
    plSrc = plSrc.replace(navOld, navNew);
    plChanged = true;
  }
  if (plChanged) {
    fs.writeFileSync(playlistTarget, plSrc, "utf8");
    console.log("[patch-expo-audio] Applied instant-seek DefaultLoadControl to AudioPlaylist.kt");
  }
}

// Disable precompiled AAR for expo-audio so Gradle compiles our patched AudioControlsService.kt from source
const configPath = path.resolve(__dirname, "../node_modules/expo-audio/expo-module.config.json");
if (fs.existsSync(configPath)) {
  const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
  if (cfg?.android?.publication) {
    delete cfg.android.publication;
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
    console.log("[patch-expo-audio] Disabled precompiled AAR in expo-audio/expo-module.config.json (building from source)");
  }
}
