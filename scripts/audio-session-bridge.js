const fs = require('node:fs');
const path = require('node:path');

function applyAudioSessionBridge(expoAudioRoot) {
  const controlsServicePath = path.join(expoAudioRoot, 'service', 'AudioControlsService.kt');
  const metadataPlayerPath = path.join(expoAudioRoot, 'service', 'MetadataInjectingPlayer.kt');
  const audioModulePath = path.join(expoAudioRoot, 'AudioModule.kt');

  if (
    !fs.existsSync(controlsServicePath) ||
    !fs.existsSync(metadataPlayerPath) ||
    !fs.existsSync(audioModulePath)
  ) {
    return;
  }

  // 1. MetadataInjectingPlayer.kt: allow dispatching timeline/command updates to MediaSession
  let metadataSource = fs.readFileSync(metadataPlayerPath, 'utf8');
  if (!metadataSource.includes('fun notifyExternalTimelineChanged()')) {
    const anchor = '  private fun dispatchMetadataIfChanged(previousMetadata: MediaMetadata) {';
    if (!metadataSource.includes(anchor)) {
      throw new Error('MetadataInjectingPlayer anchor not found for external timeline bridge.');
    }
    const helper = `  fun notifyExternalTimelineChanged() {
    if (Looper.myLooper() != applicationLooper) {
      handler.post { notifyExternalTimelineChanged() }
      return
    }
    val events = Player.Events(
      FlagSet.Builder()
        .add(Player.EVENT_TIMELINE_CHANGED)
        .add(Player.EVENT_POSITION_DISCONTINUITY)
        .add(Player.EVENT_AVAILABLE_COMMANDS_CHANGED)
        .add(Player.EVENT_IS_PLAYING_CHANGED)
        .build()
    )
    val currentListeners = synchronized(listeners) {
      listeners.keys.toList()
    }
    currentListeners.forEach {
      it.onAvailableCommandsChanged(availableCommands)
      it.onEvents(this, events)
    }
  }

${anchor}`;
    metadataSource = metadataSource.replace(anchor, helper);
    fs.writeFileSync(metadataPlayerPath, metadataSource);
  }

  // 2. AudioControlsService.kt: external timeline reporting + seek/next/previous callbacks
  let controlsSource = fs.readFileSync(controlsServicePath, 'utf8');
  if (!controlsSource.includes('import androidx.annotation.Keep')) {
    controlsSource = controlsSource.replace(
      'import android.app.PendingIntent',
      'import android.app.PendingIntent\nimport androidx.annotation.Keep'
    );
  }
  if (!controlsSource.includes('import android.os.SystemClock')) {
    controlsSource = controlsSource.replace(
      'import android.app.PendingIntent',
      'import android.app.PendingIntent\nimport android.os.Handler\nimport android.os.Looper\nimport android.os.SystemClock'
    );
  }
  controlsSource = controlsSource.replace(
    '    @Volatile var externalTimelineActive: Boolean = false',
    '    @Keep @JvmField @Volatile var externalTimelineActive: Boolean = false'
  );
  if (!controlsSource.includes('val stateChanged = (externalTimelineActive != active)')) {
    controlsSource = controlsSource.replace(
      `    fun updateExternalTimeline(
      active: Boolean,
      positionMs: Long,
      durationMs: Long,
      isPlaying: Boolean
    ) {
      externalTimelineActive = active
      externalPositionMs = positionMs.coerceAtLeast(0L)
      externalDurationMs = durationMs.coerceAtLeast(0L)
      externalIsPlaying = isPlaying
      externalPositionUpdatedAtMs = SystemClock.elapsedRealtime()
      Handler(Looper.getMainLooper()).post {
        activeServiceInstance?.sessionMetadataPlayer?.notifyExternalTimelineChanged()
      }
    }`,
      `    fun updateExternalTimeline(
      active: Boolean,
      positionMs: Long,
      durationMs: Long,
      isPlaying: Boolean
    ) {
      val stateChanged = (externalTimelineActive != active) || (externalIsPlaying != isPlaying)
      externalTimelineActive = active
      externalPositionMs = positionMs.coerceAtLeast(0L)
      externalDurationMs = durationMs.coerceAtLeast(0L)
      externalIsPlaying = isPlaying
      externalPositionUpdatedAtMs = SystemClock.elapsedRealtime()
      Handler(Looper.getMainLooper()).post {
        val service = activeServiceInstance
        service?.sessionMetadataPlayer?.notifyExternalTimelineChanged()
        if (stateChanged && service != null && service.currentPlayable != null) {
          service.updateSessionCustomLayout(isPlaying)
          service.postOrStartForegroundNotification(startInForeground = false)
        }
      }
    }`
    );
  }

  // Ensure notification & MediaSession customLayout honor externalTimelineActive for Next/Previous buttons
  controlsSource = controlsSource
    .replace(
      'if (currentOptions?.showPreviousTrack == true && currentPlayable?.supportsPreviousTrack == true)',
      'if (currentOptions?.showPreviousTrack == true && supportsPreviousTrack())'
    )
    .replace(
      'if (currentOptions?.showNextTrack == true && currentPlayable?.supportsNextTrack == true)',
      'if (currentOptions?.showNextTrack == true && supportsNextTrack())'
    )
    .replace(
      'if (currentOptions?.showPreviousTrack == true && playable?.supportsPreviousTrack == true)',
      'if (currentOptions?.showPreviousTrack == true && supportsPreviousTrack())'
    )
    .replace(
      'if (currentOptions?.showNextTrack == true && playable?.supportsNextTrack == true)',
      'if (currentOptions?.showNextTrack == true && supportsNextTrack())'
    );

  if (!controlsSource.includes('activeServiceInstance = this')) {
    controlsSource = controlsSource.replace(
      '  override fun onCreate() {\n    super.onCreate()',
      '  override fun onCreate() {\n    super.onCreate()\n    activeServiceInstance = this'
    );
    controlsSource = controlsSource.replace(
      '  override fun onDestroy() {\n    super.onDestroy()',
      '  override fun onDestroy() {\n    if (activeServiceInstance === this) activeServiceInstance = null\n    super.onDestroy()'
    );
  }

  if (!controlsSource.includes('override fun getDuration(): Long')) {
    const forwardingAnchor = '    return object : ForwardingPlayer(player) {';
    if (!controlsSource.includes(forwardingAnchor)) {
      throw new Error('AudioControlsService ForwardingPlayer anchor not found.');
    }
    const forwardingReplacement = `    return object : ForwardingPlayer(player) {
      override fun getDuration(): Long {
        if (externalTimelineActive && externalDurationMs > 0L) {
          return externalDurationMs
        }
        return super.getDuration()
      }

      override fun getCurrentPosition(): Long {
        if (externalTimelineActive) {
          val elapsed = if (externalIsPlaying && externalPositionUpdatedAtMs > 0L) {
            (SystemClock.elapsedRealtime() - externalPositionUpdatedAtMs).coerceAtLeast(0L)
          } else {
            0L
          }
          val pos = externalPositionMs + elapsed
          return if (externalDurationMs > 0L) pos.coerceIn(0L, externalDurationMs) else pos.coerceAtLeast(0L)
        }
        return super.getCurrentPosition()
      }

      override fun getBufferedPosition(): Long {
        if (externalTimelineActive && externalDurationMs > 0L) {
          return externalDurationMs
        }
        return super.getBufferedPosition()
      }

      override fun isCurrentMediaItemLive(): Boolean {
        if (externalTimelineActive) return false
        return super.isCurrentMediaItemLive()
      }

      override fun isCurrentMediaItemSeekable(): Boolean {
        if (externalTimelineActive) return externalDurationMs > 0L
        return super.isCurrentMediaItemSeekable()
      }

      override fun seekTo(positionMs: Long) {
        if (externalTimelineActive) {
          val maxMs = if (externalDurationMs > 0L) externalDurationMs else positionMs
          val clamped = positionMs.coerceIn(0L, maxMs)
          externalPositionMs = clamped
          externalPositionUpdatedAtMs = SystemClock.elapsedRealtime()
          sessionMetadataPlayer?.notifyExternalTimelineChanged()
          onExternalCommand?.invoke("seek", clamped / 1000.0)
          return
        }
        super.seekTo(positionMs)
      }`;
    controlsSource = controlsSource.replace(forwardingAnchor, forwardingReplacement);
  }

  if (!controlsSource.includes('if (externalTimelineActive && externalDurationMs > 0L)')) {
    const liveCommandsAnchor = `        if (isLive) {
          commands.remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        }`;
    if (!controlsSource.includes(liveCommandsAnchor)) {
      throw new Error('AudioControlsService availableCommands anchor not found.');
    }
    controlsSource = controlsSource.replace(
      liveCommandsAnchor,
      `        if (externalTimelineActive && externalDurationMs > 0L) {
          commands.add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        } else if (isLive) {
          commands.remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        }`
    );
  }

  if (!controlsSource.includes('onExternalCommand?.invoke("next"')) {
    const navAnchor = `  fun seekForward() {
    currentPlayable?.player?.let { player ->
      val intervalMs = seekIntervalMs(currentOptions?.seekForwardIntervalSeconds)
      player.seekTo(player.currentPosition + intervalMs)
    }
  }

  fun seekBackward() {
    currentPlayable?.player?.let { player ->
      val intervalMs = seekIntervalMs(currentOptions?.seekBackwardIntervalSeconds)
      player.seekTo((player.currentPosition - intervalMs).coerceAtLeast(0))
    }
  }

  fun nextTrack() {
    currentPlayable?.takeIf { it.supportsNextTrack }?.nextTrack()
  }

  fun previousTrack() {
    currentPlayable?.takeIf { it.supportsPreviousTrack }?.previousTrack()
  }

  fun supportsNextTrack(): Boolean {
    return currentPlayable?.supportsNextTrack == true
  }

  fun supportsPreviousTrack(): Boolean {
    return currentPlayable?.supportsPreviousTrack == true
  }`;
    if (!controlsSource.includes(navAnchor)) {
      throw new Error('AudioControlsService navigation anchor not found.');
    }
    const navReplacement = `  fun seekForward() {
    val intervalMs = seekIntervalMs(currentOptions?.seekForwardIntervalSeconds)
    if (externalTimelineActive) {
      val currentPos = sessionMetadataPlayer?.currentPosition ?: externalPositionMs
      val maxMs = if (externalDurationMs > 0L) externalDurationMs else (currentPos + intervalMs)
      val target = (currentPos + intervalMs).coerceIn(0L, maxMs)
      externalPositionMs = target
      externalPositionUpdatedAtMs = SystemClock.elapsedRealtime()
      sessionMetadataPlayer?.notifyExternalTimelineChanged()
      onExternalCommand?.invoke("seek", target / 1000.0)
      return
    }
    currentPlayable?.player?.let { player ->
      player.seekTo(player.currentPosition + intervalMs)
    }
  }

  fun seekBackward() {
    val intervalMs = seekIntervalMs(currentOptions?.seekBackwardIntervalSeconds)
    if (externalTimelineActive) {
      val currentPos = sessionMetadataPlayer?.currentPosition ?: externalPositionMs
      val target = (currentPos - intervalMs).coerceAtLeast(0L)
      externalPositionMs = target
      externalPositionUpdatedAtMs = SystemClock.elapsedRealtime()
      sessionMetadataPlayer?.notifyExternalTimelineChanged()
      onExternalCommand?.invoke("seek", target / 1000.0)
      return
    }
    currentPlayable?.player?.let { player ->
      player.seekTo((player.currentPosition - intervalMs).coerceAtLeast(0))
    }
  }

  fun nextTrack() {
    if (externalTimelineActive) {
      onExternalCommand?.invoke("next", 0.0)
      return
    }
    currentPlayable?.takeIf { it.supportsNextTrack }?.nextTrack()
  }

  fun previousTrack() {
    if (externalTimelineActive) {
      onExternalCommand?.invoke("previous", 0.0)
      return
    }
    currentPlayable?.takeIf { it.supportsPreviousTrack }?.previousTrack()
  }

  fun supportsNextTrack(): Boolean {
    return externalTimelineActive || currentPlayable?.supportsNextTrack == true
  }

  fun supportsPreviousTrack(): Boolean {
    return externalTimelineActive || currentPlayable?.supportsPreviousTrack == true
  }`;
    controlsSource = controlsSource.replace(navAnchor, navReplacement);
  }

  if (!controlsSource.includes('fun updateExternalTimeline(')) {
    const companionAnchor = '    const val ACTION_PREVIOUS_TRACK = "expo.modules.audio.action.PREVIOUS_TRACK"';
    if (!controlsSource.includes(companionAnchor)) {
      throw new Error('AudioControlsService companion anchor not found.');
    }
    const companionAddition = `${companionAnchor}

    @Keep @JvmField @Volatile var externalTimelineActive: Boolean = false
    @Volatile var externalDurationMs: Long = 0L
    @Volatile var externalPositionMs: Long = 0L
    @Volatile var externalIsPlaying: Boolean = false
    @Volatile var externalPositionUpdatedAtMs: Long = 0L
    @Volatile var onExternalCommand: ((String, Double) -> Unit)? = null
    @Volatile private var activeServiceInstance: AudioControlsService? = null

    fun updateExternalTimeline(
      active: Boolean,
      positionMs: Long,
      durationMs: Long,
      isPlaying: Boolean
    ) {
      val stateChanged = (externalTimelineActive != active) || (externalIsPlaying != isPlaying)
      externalTimelineActive = active
      externalPositionMs = positionMs.coerceAtLeast(0L)
      externalDurationMs = durationMs.coerceAtLeast(0L)
      externalIsPlaying = isPlaying
      externalPositionUpdatedAtMs = SystemClock.elapsedRealtime()
      Handler(Looper.getMainLooper()).post {
        val service = activeServiceInstance
        service?.sessionMetadataPlayer?.notifyExternalTimelineChanged()
        if (stateChanged && service != null && service.currentPlayable != null) {
          service.updateSessionCustomLayout(isPlaying)
          service.postOrStartForegroundNotification(startInForeground = false)
        }
      }
    }`;
    controlsSource = controlsSource.replace(companionAnchor, companionAddition);
  }

  fs.writeFileSync(controlsServicePath, controlsSource);

  // 3. AudioModule.kt: expose setExternalMediaTimeline & externalMediaCommand event
  let audioModuleSource = fs.readFileSync(audioModulePath, 'utf8');
  if (!audioModuleSource.includes('import expo.modules.audio.service.AudioControlsService')) {
    audioModuleSource = audioModuleSource.replace(
      'import expo.modules.kotlin.modules.Module',
      'import expo.modules.audio.service.AudioControlsService\nimport expo.modules.kotlin.modules.Module'
    );
  }
  if (!audioModuleSource.includes('Events("externalMediaCommand")')) {
    const nameAnchor = '    Name("ExpoAudio")';
    if (!audioModuleSource.includes(nameAnchor)) {
      throw new Error('AudioModule Name anchor not found.');
    }
    audioModuleSource = audioModuleSource.replace(
      nameAnchor,
      `${nameAnchor}\n\n    Events("externalMediaCommand")`
    );
  }
  if (!audioModuleSource.includes('AudioControlsService.onExternalCommand =')) {
    const onCreateAnchor = '      context.registerReceiver(ringerModeReceiver, IntentFilter(AudioManager.RINGER_MODE_CHANGED_ACTION))';
    if (!audioModuleSource.includes(onCreateAnchor)) {
      throw new Error('AudioModule OnCreate anchor not found.');
    }
    audioModuleSource = audioModuleSource.replace(
      onCreateAnchor,
      `${onCreateAnchor}
      AudioControlsService.onExternalCommand = { action, value ->
        appContext.mainQueue.launch {
          try {
            sendEvent("externalMediaCommand", mapOf("action" to action, "value" to value))
          } catch (_: Exception) {}
        }
      }`
    );
  }
  if (!audioModuleSource.includes('Function("setExternalMediaTimeline")')) {
    const setModeAnchor = '    AsyncFunction("setAudioModeAsync") { mode: AudioMode ->';
    if (!audioModuleSource.includes(setModeAnchor)) {
      throw new Error('AudioModule setAudioModeAsync anchor not found.');
    }
    audioModuleSource = audioModuleSource.replace(
      setModeAnchor,
      `    Function("setExternalMediaTimeline") { active: Boolean, positionSeconds: Double, durationSeconds: Double, isPlaying: Boolean ->
      runOnMain {
        AudioControlsService.updateExternalTimeline(
          active,
          (positionSeconds * 1000.0).toLong(),
          (durationSeconds * 1000.0).toLong(),
          isPlaying
        )
      }
    }

${setModeAnchor}`
    );
  }
  fs.writeFileSync(audioModulePath, audioModuleSource);

  // 4. RNCWebView.java: keep WebView window visibility active while external media timeline is running
  const rncWebViewPath = path.join(
    expoAudioRoot,
    '..', '..', '..', '..', '..', '..', '..',
    'react-native-webview', 'android', 'src', 'main', 'java',
    'com', 'reactnativecommunity', 'webview', 'RNCWebView.java'
  );
  if (fs.existsSync(rncWebViewPath)) {
    let webViewSource = fs.readFileSync(rncWebViewPath, 'utf8');
    if (!webViewSource.includes('protected void onWindowVisibilityChanged(int visibility)')) {
      const hostDestroyAnchor = `    @Override
    public void onHostDestroy() {
        cleanupCallbacksAndDestroy();
    }`;
      if (!webViewSource.includes(hostDestroyAnchor)) {
        throw new Error('RNCWebView.java onHostDestroy anchor not found.');
      }
      const visibilityOverride = `${hostDestroyAnchor}

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (visibility != android.view.View.VISIBLE) {
            try {
                Class<?> cls = Class.forName("expo.modules.audio.service.AudioControlsService");
                java.lang.reflect.Field field = cls.getField("externalTimelineActive");
                if (Boolean.TRUE.equals(field.get(null))) {
                    super.onWindowVisibilityChanged(android.view.View.VISIBLE);
                    return;
                }
            } catch (Throwable ignored) {}
        }
        super.onWindowVisibilityChanged(visibility);
    }`;
      webViewSource = webViewSource.replace(hostDestroyAnchor, visibilityOverride);
      fs.writeFileSync(rncWebViewPath, webViewSource);
    }
  }
}

module.exports = { applyAudioSessionBridge };
