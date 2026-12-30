const fs = require('node:fs');
const path = require('node:path');

const expoAudioRoot = path.join(__dirname, '..', 'node_modules', 'expo-audio', 'android', 'src', 'main', 'java', 'expo', 'modules', 'audio');
const callbackPath = path.join(expoAudioRoot, 'service', 'AudioMediaSessionCallback.kt');
const controlsServicePath = path.join(expoAudioRoot, 'service', 'AudioControlsService.kt');
const metadataPlayerPath = path.join(expoAudioRoot, 'service', 'MetadataInjectingPlayer.kt');
const playlistPath = path.join(expoAudioRoot, 'AudioPlaylist.kt');
const audioModulePath = path.join(expoAudioRoot, 'AudioModule.kt');

if (
  !fs.existsSync(callbackPath) ||
  !fs.existsSync(controlsServicePath) ||
  !fs.existsSync(metadataPlayerPath) ||
  !fs.existsSync(playlistPath) ||
  !fs.existsSync(audioModulePath)
) {
  // Web-only installs do not need the Android patch.
  process.exit(0);
}

// 1. AudioMediaSessionCallback.kt: route next/previous through guarded session commands
let callbackSource = fs.readFileSync(callbackPath, 'utf8');
const originalCallbackCommands = `        .apply {
          if (service.supportsPreviousTrack()) {
            add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
            add(Player.COMMAND_SEEK_TO_PREVIOUS)
          }
          if (service.supportsNextTrack()) {
            add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
            add(Player.COMMAND_SEEK_TO_NEXT)
          }
        }
        .build()`;
const guardedCallbackCommands = `        // Route track navigation through the custom session actions below.
        // The standard Media3 seek commands operate directly on the live
        // timeline and can request index N while the bounded queue has only N
        // items, crashing Media3 during rapid notification skips.
        .remove(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
        .remove(Player.COMMAND_SEEK_TO_PREVIOUS)
        .remove(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
        .remove(Player.COMMAND_SEEK_TO_NEXT)
        .build()`;

if (!callbackSource.includes(guardedCallbackCommands)) {
  if (!callbackSource.includes(originalCallbackCommands)) {
    throw new Error(
      'expo-audio MediaSession callback changed; review and update the guarded navigation patch.'
    );
  }
  callbackSource = callbackSource.replace(originalCallbackCommands, guardedCallbackCommands);
  fs.writeFileSync(callbackPath, callbackSource);
}

// 2. MetadataInjectingPlayer.kt: keep compressed artworkData in MediaMetadata
let metadataSource = fs.readFileSync(metadataPlayerPath, 'utf8');
const originalMetadataPlayer = `  private val handler = Handler(applicationLooper)
  private val listeners = IdentityHashMap<Player.Listener, Player.Listener>()
  private var injectedMetadata: Metadata? = null

  override fun addListener(listener: Player.Listener) {
    val forwardingListener = synchronized(listeners) {
      listeners.getOrPut(listener) { MetadataForwardingListener(listener) }
    }
    super.addListener(forwardingListener)
  }

  override fun removeListener(listener: Player.Listener) {
    val forwardingListener = synchronized(listeners) {
      listeners.remove(listener)
    }
    super.removeListener(forwardingListener ?: listener)
  }

  override fun getMediaMetadata(): MediaMetadata {
    val metadata = injectedMetadata
    return super.getMediaMetadata()
      .buildUpon()
      .setTitle(metadata?.title)
      .setArtist(metadata?.artist)
      .setAlbumTitle(metadata?.albumTitle)
      .setArtworkUri(metadata?.artworkUrl?.toString()?.toUri())
      .setArtworkData(null, null)
      .build()
  }

  fun updateMetadata(metadata: Metadata?) {
    if (Looper.myLooper() != applicationLooper) {
      handler.post { updateMetadata(metadata) }
      return
    }

    val previousMetadata = mediaMetadata
    injectedMetadata = metadata
    val newMetadata = mediaMetadata

    if (previousMetadata == newMetadata) {
      return
    }

    val events = Player.Events(
      FlagSet.Builder()
        .add(Player.EVENT_MEDIA_METADATA_CHANGED)
        .build()
    )
    val currentListeners = synchronized(listeners) {
      listeners.keys.toList()
    }

    currentListeners.forEach {
      it.onMediaMetadataChanged(newMetadata)
    }
    currentListeners.forEach {
      it.onEvents(this, events)
    }
  }`;

const patchedMetadataPlayer = `  private val handler = Handler(applicationLooper)
  private val listeners = IdentityHashMap<Player.Listener, Player.Listener>()
  private var injectedMetadata: Metadata? = null
  private var injectedArtworkData: ByteArray? = null

  override fun addListener(listener: Player.Listener) {
    val forwardingListener = synchronized(listeners) {
      listeners.getOrPut(listener) { MetadataForwardingListener(listener) }
    }
    super.addListener(forwardingListener)
  }

  override fun removeListener(listener: Player.Listener) {
    val forwardingListener = synchronized(listeners) {
      listeners.remove(listener)
    }
    super.removeListener(forwardingListener ?: listener)
  }

  override fun getMediaMetadata(): MediaMetadata {
    val metadata = injectedMetadata
    val artworkBytes = injectedArtworkData
    return super.getMediaMetadata()
      .buildUpon()
      .setTitle(metadata?.title)
      .setArtist(metadata?.artist)
      .setAlbumTitle(metadata?.albumTitle)
      .setArtworkUri(metadata?.artworkUrl?.toString()?.toUri())
      .setArtworkData(
        artworkBytes,
        if (artworkBytes != null) MediaMetadata.PICTURE_TYPE_FRONT_COVER else null
      )
      .build()
  }

  fun updateMetadata(metadata: Metadata?) {
    if (Looper.myLooper() != applicationLooper) {
      handler.post { updateMetadata(metadata) }
      return
    }

    val previousMetadata = mediaMetadata
    injectedMetadata = metadata
    dispatchMetadataIfChanged(previousMetadata)
  }

  fun updateArtworkData(artworkData: ByteArray?) {
    if (Looper.myLooper() != applicationLooper) {
      handler.post { updateArtworkData(artworkData) }
      return
    }

    val previousMetadata = mediaMetadata
    injectedArtworkData = artworkData
    dispatchMetadataIfChanged(previousMetadata)
  }

  private fun dispatchMetadataIfChanged(previousMetadata: MediaMetadata) {
    val newMetadata = mediaMetadata
    if (previousMetadata == newMetadata) {
      return
    }

    val events = Player.Events(
      FlagSet.Builder()
        .add(Player.EVENT_MEDIA_METADATA_CHANGED)
        .build()
    )
    val currentListeners = synchronized(listeners) {
      listeners.keys.toList()
    }

    currentListeners.forEach {
      it.onMediaMetadataChanged(newMetadata)
    }
    currentListeners.forEach {
      it.onEvents(this, events)
    }
  }`;

if (!metadataSource.includes('injectedArtworkData')) {
  if (!metadataSource.includes(originalMetadataPlayer)) {
    throw new Error('expo-audio MetadataInjectingPlayer.kt changed; review and update the artwork patch.');
  }
  metadataSource = metadataSource.replace(originalMetadataPlayer, patchedMetadataPlayer);
  fs.writeFileSync(metadataPlayerPath, metadataSource);
}

// Fix the actual Invalid PlayerInfo update crash: Kotlin's `by listener` does
// not forward Java interface default callbacks, including timeline changes.
let listenerSource = fs.readFileSync(metadataPlayerPath, 'utf8');
const originalListener = `  private inner class MetadataForwardingListener(
    private val listener: Player.Listener
  ) : Player.Listener by listener {
    override fun onMediaMetadataChanged(mediaMetadata: MediaMetadata) {
      listener.onMediaMetadataChanged(this@MetadataInjectingPlayer.mediaMetadata)
    }

    override fun onEvents(player: Player, events: Player.Events) {
      listener.onEvents(this@MetadataInjectingPlayer, events)
    }
  }`;
const fixedListener = `  @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
  private inner class MetadataForwardingListener(
    private val listener: Player.Listener
  ) : Player.Listener {
    override fun onTimelineChanged(timeline: Timeline, reason: Int) = listener.onTimelineChanged(timeline, reason)
    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) = listener.onMediaItemTransition(mediaItem, reason)
    override fun onTracksChanged(tracks: Tracks) = listener.onTracksChanged(tracks)
    override fun onMediaMetadataChanged(mediaMetadata: MediaMetadata) = listener.onMediaMetadataChanged(this@MetadataInjectingPlayer.mediaMetadata)
    override fun onPlaylistMetadataChanged(mediaMetadata: MediaMetadata) = listener.onPlaylistMetadataChanged(mediaMetadata)
    override fun onIsLoadingChanged(isLoading: Boolean) = listener.onIsLoadingChanged(isLoading)
    override fun onLoadingChanged(isLoading: Boolean) = listener.onLoadingChanged(isLoading)
    override fun onAvailableCommandsChanged(availableCommands: Player.Commands) = listener.onAvailableCommandsChanged(availableCommands)
    override fun onTrackSelectionParametersChanged(parameters: TrackSelectionParameters) = listener.onTrackSelectionParametersChanged(parameters)
    override fun onPlayerStateChanged(playWhenReady: Boolean, playbackState: Int) = listener.onPlayerStateChanged(playWhenReady, playbackState)
    override fun onPlaybackStateChanged(playbackState: Int) = listener.onPlaybackStateChanged(playbackState)
    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = listener.onPlayWhenReadyChanged(playWhenReady, reason)
    override fun onPlaybackSuppressionReasonChanged(playbackSuppressionReason: Int) = listener.onPlaybackSuppressionReasonChanged(playbackSuppressionReason)
    override fun onIsPlayingChanged(isPlaying: Boolean) = listener.onIsPlayingChanged(isPlaying)
    override fun onRepeatModeChanged(repeatMode: Int) = listener.onRepeatModeChanged(repeatMode)
    override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) = listener.onShuffleModeEnabledChanged(shuffleModeEnabled)
    override fun onPlayerError(error: PlaybackException) = listener.onPlayerError(error)
    override fun onPlayerErrorChanged(error: PlaybackException?) = listener.onPlayerErrorChanged(error)
    override fun onPositionDiscontinuity(reason: Int) = listener.onPositionDiscontinuity(reason)
    override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) = listener.onPositionDiscontinuity(oldPosition, newPosition, reason)
    override fun onPlaybackParametersChanged(playbackParameters: PlaybackParameters) = listener.onPlaybackParametersChanged(playbackParameters)
    override fun onSeekBackIncrementChanged(seekBackIncrementMs: Long) = listener.onSeekBackIncrementChanged(seekBackIncrementMs)
    override fun onSeekForwardIncrementChanged(seekForwardIncrementMs: Long) = listener.onSeekForwardIncrementChanged(seekForwardIncrementMs)
    override fun onMaxSeekToPreviousPositionChanged(maxSeekToPreviousPositionMs: Long) = listener.onMaxSeekToPreviousPositionChanged(maxSeekToPreviousPositionMs)
    override fun onAudioSessionIdChanged(audioSessionId: Int) = listener.onAudioSessionIdChanged(audioSessionId)
    override fun onAudioAttributesChanged(audioAttributes: AudioAttributes) = listener.onAudioAttributesChanged(audioAttributes)
    override fun onVolumeChanged(volume: Float) = listener.onVolumeChanged(volume)
    override fun onSkipSilenceEnabledChanged(skipSilenceEnabled: Boolean) = listener.onSkipSilenceEnabledChanged(skipSilenceEnabled)
    override fun onDeviceInfoChanged(deviceInfo: DeviceInfo) = listener.onDeviceInfoChanged(deviceInfo)
    override fun onDeviceVolumeChanged(volume: Int, muted: Boolean) = listener.onDeviceVolumeChanged(volume, muted)
    override fun onVideoSizeChanged(videoSize: VideoSize) = listener.onVideoSizeChanged(videoSize)
    override fun onSurfaceSizeChanged(width: Int, height: Int) = listener.onSurfaceSizeChanged(width, height)
    override fun onRenderedFirstFrame() = listener.onRenderedFirstFrame()
    override fun onCues(cues: List<Cue>) = listener.onCues(cues)
    override fun onCues(cueGroup: CueGroup) = listener.onCues(cueGroup)
    override fun onMetadata(metadata: androidx.media3.common.Metadata) = listener.onMetadata(metadata)
    override fun onEvents(player: Player, events: Player.Events) = listener.onEvents(this@MetadataInjectingPlayer, events)
  }`;

if (!listenerSource.includes('override fun onTimelineChanged(timeline: Timeline')) {
  if (!listenerSource.includes(originalListener)) {
    throw new Error('expo-audio MetadataForwardingListener changed; review the timeline callback patch.');
  }
  listenerSource = listenerSource
    .replace('import androidx.media3.common.FlagSet', `import androidx.media3.common.AudioAttributes
import androidx.media3.common.DeviceInfo
import androidx.media3.common.FlagSet`)
    .replace('import androidx.media3.common.MediaMetadata', `import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata`)
    .replace('import androidx.media3.common.Player', `import androidx.media3.common.Player
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Timeline
import androidx.media3.common.TrackSelectionParameters
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup`)
    .replace(originalListener, fixedListener);
  fs.writeFileSync(metadataPlayerPath, listenerSource);
}

// 3. AudioControlsService.kt: guarded commands, scaled artwork (prevents Binder TransactionTooLarge/OOM),
//    notification colorization, and artworkData injection for Android/HyperOS lock screen cards.
let controlsSource = fs.readFileSync(controlsServicePath, 'utf8');

if (!controlsSource.includes('import java.io.ByteArrayOutputStream')) {
  controlsSource = controlsSource.replace(
    'import java.net.URL',
    'import java.io.ByteArrayOutputStream\nimport java.net.URL'
  );
}

if (!controlsSource.includes('private var currentArtworkData: ByteArray? = null')) {
  controlsSource = controlsSource.replace(
    '  private var currentArtwork: Bitmap? = null',
    '  private var currentArtwork: Bitmap? = null\n  private var currentArtworkData: ByteArray? = null'
  );
}

if (!controlsSource.includes('.setColorized(true)')) {
  controlsSource = controlsSource.replace(
    '      .setLargeIcon(currentArtwork)\n',
    '      .setLargeIcon(currentArtwork)\n      .setColorized(true)\n'
  );
}

const unguardedSessionPlayer = `      override fun getAvailableCommands(): Player.Commands {
        val commands = super.getAvailableCommands().buildUpon()
        if (isLive) {
          commands.remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        }
        return commands.build()
      }`;
const guardedSessionPlayer = `      override fun getAvailableCommands(): Player.Commands {
        val commands = super.getAvailableCommands().buildUpon()
        // Never expose Media3's direct track-seek commands. Notification and
        // lock-screen navigation must use the guarded session actions instead.
        commands.remove(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
        commands.remove(Player.COMMAND_SEEK_TO_PREVIOUS)
        commands.remove(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
        commands.remove(Player.COMMAND_SEEK_TO_NEXT)
        if (isLive) {
          commands.remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        }
        return commands.build()
      }`;

if (!controlsSource.includes('commands.remove(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)')) {
  if (!controlsSource.includes(unguardedSessionPlayer)) {
    throw new Error('expo-audio session player changed; review and update the guarded navigation patch.');
  }
  controlsSource = controlsSource.replace(unguardedSessionPlayer, guardedSessionPlayer);
}

const unsafeNotifyBlock = `    } else {
      notificationManager.notify(notificationId, notification)
    }`;
const safeNotifyBlock = `    } else {
      try {
        notificationManager.notify(notificationId, notification)
      } catch (e: Exception) {
        appContext?.jsLogger?.warn(
          "Failed to update expo-audio notification",
          e
        )
      }
    }`;
if (!controlsSource.includes('"Failed to update expo-audio notification"')) {
  if (!controlsSource.includes(unsafeNotifyBlock)) {
    throw new Error('expo-audio notification notify block changed; review and update patch.');
  }
  controlsSource = controlsSource.replace(unsafeNotifyBlock, safeNotifyBlock);
}

const sessionPlayerAssignNeedle = `        mediaSession = session
        sessionMetadataPlayer = sessionPlayer`;
const sessionPlayerWithArtworkData = `        mediaSession = session
        sessionMetadataPlayer = sessionPlayer
        currentArtworkData?.let { sessionPlayer.updateArtworkData(it) }`;

if (!controlsSource.includes('currentArtworkData?.let { sessionPlayer.updateArtworkData(it) }')) {
  if (!controlsSource.includes(sessionPlayerAssignNeedle)) {
    throw new Error('expo-audio sessionPlayer assignment changed; review artwork patch.');
  }
  controlsSource = controlsSource.replaceAll(sessionPlayerAssignNeedle, sessionPlayerWithArtworkData);
}

const originalArtworkBlock = `  private fun loadArtworkFromUrl(url: URL, callback: (Bitmap?) -> Unit) {
    if (url != currentArtworkUrl) {
      currentArtworkUrl = url
      artworkLoadJob?.cancel()

      artworkLoadJob = scope.launch {
        try {
          val bitmap = url.openConnection().getInputStream().use {
            BitmapFactory.decodeStream(it)
          }

          if (isActive) {
            callback(bitmap)
          }
        } catch (e: Exception) {
          if (isActive) {
            callback(null)
          }
        }
      }
    }
  }

  private fun updateArtwork(metadata: Metadata?, postUpdate: Boolean = true) {
    val artworkUrl = metadata?.artworkUrl
    if (artworkUrl == null) {
      clearArtwork()
      if (postUpdate) {
        postOrStartForegroundNotification(startInForeground = false)
      }
      return
    }

    loadArtworkFromUrl(artworkUrl) { bitmap ->
      currentArtwork = bitmap
      postOrStartForegroundNotification(startInForeground = false)
    }
  }

  private fun clearArtwork() {
    artworkLoadJob?.cancel()
    artworkLoadJob = null
    currentArtworkUrl = null
    currentArtwork = null
  }`;

const patchedArtworkBlock = `  private fun decodeScaledArtwork(rawBytes: ByteArray, maxDimension: Int = 320): Pair<Bitmap, ByteArray?>? {
    if (rawBytes.isEmpty()) return null
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, bounds)
    val srcWidth = bounds.outWidth
    val srcHeight = bounds.outHeight
    if (srcWidth <= 0 || srcHeight <= 0) return null

    var sampleSize = 1
    while (srcWidth / (sampleSize * 2) >= maxDimension || srcHeight / (sampleSize * 2) >= maxDimension) {
      sampleSize *= 2
    }

    val decodeOpts = BitmapFactory.Options().apply {
      inSampleSize = sampleSize
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, decodeOpts) ?: return null
    val largestSide = maxOf(decoded.width, decoded.height)
    val scaled = if (largestSide > maxDimension && largestSide > 0) {
      val ratio = maxDimension.toFloat() / largestSide.toFloat()
      val targetW = (decoded.width * ratio).toInt().coerceAtLeast(1)
      val targetH = (decoded.height * ratio).toInt().coerceAtLeast(1)
      val resized = Bitmap.createScaledBitmap(decoded, targetW, targetH, true)
      if (resized != decoded) {
        decoded.recycle()
      }
      resized
    } else {
      decoded
    }

    val jpegBytes = try {
      ByteArrayOutputStream().use { out ->
        scaled.compress(Bitmap.CompressFormat.JPEG, 82, out)
        out.toByteArray()
      }
    } catch (_: Exception) {
      null
    }

    return Pair(scaled, jpegBytes)
  }

  private fun loadArtworkFromUrl(url: URL, callback: (Bitmap?, ByteArray?) -> Unit) {
    if (url != currentArtworkUrl) {
      currentArtworkUrl = url
      artworkLoadJob?.cancel()
      // Clear the previous track's cover before publishing new metadata. This
      // prevents the notification from pairing a new title with stale artwork.
      currentArtwork = null
      currentArtworkData = null
      sessionMetadataPlayer?.updateArtworkData(null)

      artworkLoadJob = scope.launch {
        try {
          val rawBytes = url.openConnection().getInputStream().use {
            it.readBytes()
          }
          val processed = decodeScaledArtwork(rawBytes)

          if (isActive) {
            appContext?.mainQueue?.launch {
              if (currentArtworkUrl == url) {
                callback(processed?.first, processed?.second)
              }
            } ?: run {
              if (currentArtworkUrl == url) {
                callback(processed?.first, processed?.second)
              }
            }
          }
        } catch (e: Exception) {
          if (isActive) {
            appContext?.mainQueue?.launch {
              if (currentArtworkUrl == url) {
                callback(null, null)
              }
            }
          }
        }
      }
    }
  }

  private fun updateArtwork(metadata: Metadata?, postUpdate: Boolean = true) {
    val artworkUrl = metadata?.artworkUrl
    if (artworkUrl == null) {
      clearArtwork()
      if (postUpdate) {
        postOrStartForegroundNotification(startInForeground = false)
      }
      return
    }

    loadArtworkFromUrl(artworkUrl) { bitmap, jpegBytes ->
      currentArtwork = bitmap
      currentArtworkData = jpegBytes
      sessionMetadataPlayer?.updateArtworkData(jpegBytes)
      postOrStartForegroundNotification(startInForeground = false)
    }
  }

  private fun clearArtwork() {
    artworkLoadJob?.cancel()
    artworkLoadJob = null
    currentArtworkUrl = null
    currentArtwork = null
    currentArtworkData = null
    sessionMetadataPlayer?.updateArtworkData(null)
  }`;

if (!controlsSource.includes('decodeScaledArtwork')) {
  if (!controlsSource.includes(originalArtworkBlock)) {
    throw new Error('expo-audio AudioControlsService.kt artwork block changed; review and update patch.');
  }
  controlsSource = controlsSource.replace(originalArtworkBlock, patchedArtworkBlock);
}

const artworkClearNeedle = `      currentArtworkUrl = url
      artworkLoadJob?.cancel()

      artworkLoadJob = scope.launch {`;
const artworkClearReplacement = `      currentArtworkUrl = url
      artworkLoadJob?.cancel()
      // Clear the previous track's cover before publishing new metadata. This
      // prevents the notification from pairing a new title with stale artwork.
      currentArtwork = null
      currentArtworkData = null
      sessionMetadataPlayer?.updateArtworkData(null)

      artworkLoadJob = scope.launch {`;
if (!controlsSource.includes("Clear the previous track's cover before publishing new metadata")) {
  if (!controlsSource.includes(artworkClearNeedle)) {
    throw new Error('expo-audio artwork loading block changed; review the stale-artwork fix.');
  }
  controlsSource = controlsSource.replace(artworkClearNeedle, artworkClearReplacement);
}

const originalMetadataUpdateBlock = `  private fun updateMetadataInternal(playable: LockScreenPlayable, metadata: Metadata?) {
    if (playable != currentPlayable || metadata == currentMetadata) {
      return
    }
    currentMetadata = metadata
    sessionMetadataPlayer?.updateMetadata(metadata)
    updateArtwork(metadata)
  }`;
const synchronizedMetadataUpdateBlock = `  private fun updateMetadataInternal(playable: LockScreenPlayable, metadata: Metadata?) {
    if (playable != currentPlayable || metadata == currentMetadata) {
      return
    }
    currentMetadata = metadata
    // Clear the previous image before changing the session title/artist. The
    // new cover is applied later by the guarded artwork callback.
    updateArtwork(metadata, postUpdate = false)
    sessionMetadataPlayer?.updateMetadata(metadata)
    postOrStartForegroundNotification(startInForeground = false)
  }`;
if (!controlsSource.includes('updateArtwork(metadata, postUpdate = false)\n    sessionMetadataPlayer?.updateMetadata(metadata)')) {
  if (!controlsSource.includes(originalMetadataUpdateBlock)) {
    throw new Error('expo-audio metadata update block changed; review the lock-screen artwork sync patch.');
  }
  controlsSource = controlsSource.replace(originalMetadataUpdateBlock, synchronizedMetadataUpdateBlock);
}

fs.writeFileSync(controlsServicePath, controlsSource);

// 4. AudioPlaylist.kt: safe timeline bounds + prepare() when transitioning from STATE_IDLE
let playlistSource = fs.readFileSync(playlistPath, 'utf8');
const unguardedPlaylistNavigation = `  fun next() {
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
const guardedPlaylistNavigation = `  override fun play() {
    if (ref.playbackState == Player.STATE_IDLE && ref.mediaItemCount > 0) {
      ref.prepare()
    }
    ref.play()
  }

  fun next() {
    // Check the concrete timeline bounds before issuing a seek. MediaSession
    // can race queue updates; hasNextMediaItem() alone may expose a stale next
    // command while the native playlist still contains only one item.
    val itemCount = ref.mediaItemCount
    val currentIndex = ref.currentMediaItemIndex
    if (currentIndex >= 0 && currentIndex + 1 < itemCount) {
      ref.seekToDefaultPosition(currentIndex + 1)
    } else if (loopMode == LoopMode.ALL && itemCount > 0) {
      ref.seekToDefaultPosition(0)
    }
  }

  fun previous() {
    val itemCount = ref.mediaItemCount
    val currentIndex = ref.currentMediaItemIndex
    if (currentIndex > 0 && currentIndex < itemCount) {
      ref.seekToDefaultPosition(currentIndex - 1)
    } else if (loopMode == LoopMode.ALL && itemCount > 0) {
      ref.seekToDefaultPosition(itemCount - 1)
    }
  }`;

// Older installs emitted an ambiguous `super.play()` because AudioPlaylist
// inherits the default through both BaseAudioPlayer and LockScreenPlayable.
if (playlistSource.includes('override fun play()') && playlistSource.includes('super.play()')) {
  playlistSource = playlistSource.replaceAll('super.play()', 'ref.play()');
  fs.writeFileSync(playlistPath, playlistSource);
}

if (!playlistSource.includes('override fun play()')) {
  if (playlistSource.includes(unguardedPlaylistNavigation)) {
    playlistSource = playlistSource.replace(unguardedPlaylistNavigation, guardedPlaylistNavigation);
  } else if (playlistSource.includes('  fun next() {\n    // Check the concrete timeline bounds')) {
    playlistSource = playlistSource.replace(
      '  fun next() {\n    // Check the concrete timeline bounds',
      `  override fun play() {
    if (ref.playbackState == Player.STATE_IDLE && ref.mediaItemCount > 0) {
      ref.prepare()
    }
    ref.play()
  }

  fun next() {\n    // Check the concrete timeline bounds`
    );
  } else if (playlistSource.includes('  fun next() {\r\n    // Check the concrete timeline bounds')) {
    playlistSource = playlistSource.replace(
      '  fun next() {\r\n    // Check the concrete timeline bounds',
      `  override fun play() {\r\n    if (ref.playbackState == Player.STATE_IDLE && ref.mediaItemCount > 0) {\r\n      ref.prepare()\r\n    }\r\n    ref.play()\r\n  }\r\n\r\n  fun next() {\r\n    // Check the concrete timeline bounds`
    );
  } else {
    throw new Error('expo-audio playlist navigation changed; review and update the guarded navigation patch.');
  }
  fs.writeFileSync(playlistPath, playlistSource);
}

// 5. AudioPlaylist.kt + AudioModule.kt: apply the app's five-band equalizer
// to the playlist's own Android audio session, leaving queue/player behavior
// and lock-screen controls unchanged.
playlistSource = fs.readFileSync(playlistPath, 'utf8');
if (!playlistSource.includes('private fun applyNativeEqualizer(): Boolean')) {
  const contextImport = 'import android.content.Context';
  if (!playlistSource.includes(contextImport)) {
    throw new Error('expo-audio AudioPlaylist imports changed; review the native equalizer patch.');
  }
  playlistSource = playlistSource.replace(
    contextImport,
    `${contextImport}\nimport android.media.audiofx.Equalizer\nimport kotlin.math.ln\nimport kotlin.math.roundToInt`
  );

  const stateAnchor = '  private var previousMediaItemIndex = 0';
  const equalizerState = `${stateAnchor}
  private var nativeEqualizer: Equalizer? = null
  private var nativeEqualizerSessionId = 0
  private var nativeEqualizerEnabled = false
  private var nativeEqualizerBandsDb = DoubleArray(5)

  private val equalizerFrequenciesHz = doubleArrayOf(60.0, 230.0, 910.0, 3600.0, 14000.0)

  fun setEqualizer(enabled: Boolean, bandsDb: List<Double>): Boolean {
    nativeEqualizerEnabled = enabled
    nativeEqualizerBandsDb = DoubleArray(5) { index ->
      bandsDb.getOrNull(index)?.coerceIn(-12.0, 12.0) ?: 0.0
    }
    if (!enabled) {
      releaseNativeEqualizer()
      return true
    }
    return applyNativeEqualizer()
  }

  private fun applyNativeEqualizer(): Boolean {
    if (!nativeEqualizerEnabled) return true
    val sessionId = ref.audioSessionId
    if (sessionId <= 0) return false

    return try {
      if (nativeEqualizerSessionId != sessionId) releaseNativeEqualizer()
      val effect = nativeEqualizer ?: Equalizer(0, sessionId).also {
        nativeEqualizer = it
        nativeEqualizerSessionId = sessionId
      }
      val range = effect.bandLevelRange
      val minimumLevel = range[0].toInt()
      val maximumLevel = range[1].toInt()
      for (band in 0 until effect.numberOfBands.toInt()) {
        val centerFrequencyHz = effect.getCenterFreq(band.toShort()).toDouble() / 1000.0
        val gainDb = interpolatedEqualizerGain(centerFrequencyHz)
        val millibels = (gainDb * 100.0).roundToInt().coerceIn(minimumLevel, maximumLevel)
        effect.setBandLevel(band.toShort(), millibels.toShort())
      }
      effect.enabled = true
      effect.enabled
    } catch (_: Exception) {
      releaseNativeEqualizer()
      false
    }
  }

  private fun interpolatedEqualizerGain(frequencyHz: Double): Double {
    if (frequencyHz <= equalizerFrequenciesHz.first()) return nativeEqualizerBandsDb.first()
    if (frequencyHz >= equalizerFrequenciesHz.last()) return nativeEqualizerBandsDb.last()
    for (index in 0 until equalizerFrequenciesHz.lastIndex) {
      val lowFrequency = equalizerFrequenciesHz[index]
      val highFrequency = equalizerFrequenciesHz[index + 1]
      if (frequencyHz <= highFrequency) {
        val position = (ln(frequencyHz) - ln(lowFrequency)) / (ln(highFrequency) - ln(lowFrequency))
        val lowGain = nativeEqualizerBandsDb[index]
        val highGain = nativeEqualizerBandsDb[index + 1]
        return lowGain + (highGain - lowGain) * position
      }
    }
    return 0.0
  }

  private fun releaseNativeEqualizer() {
    try {
      nativeEqualizer?.enabled = false
      nativeEqualizer?.release()
    } catch (_: Exception) {
      // An unavailable vendor AudioEffect must not interrupt music playback.
    }
    nativeEqualizer = null
    nativeEqualizerSessionId = 0
  }`;
  playlistSource = playlistSource.replace(stateAnchor, equalizerState);

  const loadingAnchor = '  override fun onLoadingChanged(isLoading: Boolean) {';
  const playbackStateHandler = `  override fun onPlaybackStateUpdated(playbackState: Int, justFinished: Boolean) {
    if (playbackState == Player.STATE_READY) applyNativeEqualizer()
    super.onPlaybackStateUpdated(playbackState, justFinished)
  }

${loadingAnchor}`;
  if (!playlistSource.includes(loadingAnchor)) {
    throw new Error('expo-audio AudioPlaylist loading callback changed; review the native equalizer patch.');
  }
  playlistSource = playlistSource.replace(loadingAnchor, playbackStateHandler);

  const changedTrackAnchor = '  override fun onMediaItemChanged(mediaItem: MediaItem?, reason: Int) {';
  if (!playlistSource.includes(changedTrackAnchor)) {
    throw new Error('expo-audio AudioPlaylist track callback changed; review the native equalizer patch.');
  }
  playlistSource = playlistSource.replace(
    changedTrackAnchor,
    `${changedTrackAnchor}\n    applyNativeEqualizer()`
  );

  const releaseAnchor = '  override fun releasePlayer() {\n    serviceConnection.release()';
  if (!playlistSource.includes(releaseAnchor)) {
    throw new Error('expo-audio AudioPlaylist release changed; review the native equalizer patch.');
  }
  playlistSource = playlistSource.replace(
    releaseAnchor,
    '  override fun releasePlayer() {\n    releaseNativeEqualizer()\n    serviceConnection.release()'
  );
  fs.writeFileSync(playlistPath, playlistSource);
}

let audioModuleSource = fs.readFileSync(audioModulePath, 'utf8');
if (!audioModuleSource.includes('Function("setEqualizer") { playlist: AudioPlaylist')) {
  const playlistClassStart = audioModuleSource.indexOf('    Class(AudioPlaylist::class) {');
  const playlistPlayFunction = audioModuleSource.indexOf(
    '      Function("play") { playlist: AudioPlaylist ->',
    playlistClassStart
  );
  if (playlistClassStart < 0 || playlistPlayFunction < 0) {
    throw new Error('expo-audio AudioPlaylist module definition changed; review the native equalizer patch.');
  }
  const equalizerFunction = `      Function("setEqualizer") { playlist: AudioPlaylist, enabled: Boolean, bandsDb: List<Double> ->
        runOnMain {
          playlist.setEqualizer(enabled, bandsDb)
        }
      }

`;
  audioModuleSource =
    audioModuleSource.slice(0, playlistPlayFunction) +
    equalizerFunction +
    audioModuleSource.slice(playlistPlayFunction);
  fs.writeFileSync(audioModulePath, audioModuleSource);
}

const { applyAudioSessionBridge } = require('./audio-session-bridge');
applyAudioSessionBridge(expoAudioRoot);
