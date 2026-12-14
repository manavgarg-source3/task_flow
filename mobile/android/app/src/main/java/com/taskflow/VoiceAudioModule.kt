package com.taskflow

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class VoiceAudioModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val mainHandler = Handler(Looper.getMainLooper())
  private val ioExecutor = Executors.newSingleThreadExecutor()

  // Recording state
  private var recorder: MediaRecorder? = null
  private var activeFilePath: String? = null
  private var activeLocalId: String? = null
  private var isRecording = false
  private var isPaused = false
  private var accumulatedDurationMs = 0L
  private var segmentStartElapsedMs = 0L
  private var recordFocusRequest: AudioFocusRequest? = null

  // Playback state
  private var player: MediaPlayer? = null
  private var isPlayerPrepared = false

  private val audioManager: AudioManager?
    get() = reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private val recordFocusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
    if (
      focusChange == AudioManager.AUDIOFOCUS_LOSS ||
      focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
    ) {
      mainHandler.post {
        if (isRecording && !isPaused) {
          pauseForInterruption("Microphone focus interrupted (call or another audio app)")
        }
      }
    }
  }

  private val recorderTicker = object : Runnable {
    override fun run() {
      if (!isRecording) return
      val durationMs = computeCurrentRecordingMs()
      val amp = try {
        val raw = recorder?.maxAmplitude ?: 0
        (raw.toDouble() / 32767.0).coerceIn(0.0, 1.0)
      } catch (_: Throwable) {
        0.0
      }

      val payload = Arguments.createMap().apply {
        putDouble("durationMs", durationMs.toDouble())
        putDouble("amplitude", if (isPaused) 0.0 else amp)
        putBoolean("isPaused", isPaused)
      }
      emitEvent("VoiceRecorderProgress", payload)
      if (isRecording) {
        mainHandler.postDelayed(this, 250L)
      }
    }
  }

  private val playerTicker = object : Runnable {
    override fun run() {
      val p = player ?: return
      if (!isPlayerPrepared) return
      val playing = try {
        p.isPlaying
      } catch (_: Throwable) {
        false
      }
      val posMs = try {
        p.currentPosition.coerceAtLeast(0)
      } catch (_: Throwable) {
        0
      }
      val durMs = try {
        p.duration.coerceAtLeast(0)
      } catch (_: Throwable) {
        0
      }

      val payload = Arguments.createMap().apply {
        putDouble("positionMs", posMs.toDouble())
        putDouble("durationMs", durMs.toDouble())
        putBoolean("isPlaying", playing)
      }
      emitEvent("VoicePlaybackProgress", payload)
      if (playing) {
        mainHandler.postDelayed(this, 250L)
      }
    }
  }

  override fun getName(): String = "VoiceAudioModule"

  @ReactMethod
  fun addListener(eventName: String?) {
    // Required for NativeEventEmitter
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter
  }

  @ReactMethod
  fun startRecording(localId: String, promise: Promise) {
    mainHandler.post {
      try {
        val hasPerm = ContextCompat.checkSelfPermission(
          reactApplicationContext,
          Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasPerm) {
          promise.reject("MIC_PERMISSION_DENIED", "Microphone permission is required to record.")
          return@post
        }

        if (isRecording) {
          promise.reject("ALREADY_RECORDING", "A voice recording session is already active.")
          return@post
        }

        val dir = ensureVoiceNotesDir()
        val outFile = File(dir, "$localId.m4a")
        if (outFile.exists()) {
          outFile.delete()
        }

        requestRecordAudioFocus()

        val mr = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          MediaRecorder(reactApplicationContext)
        } else {
          @Suppress("DEPRECATION")
          MediaRecorder()
        }

        mr.setAudioSource(MediaRecorder.AudioSource.MIC)
        mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        mr.setAudioEncodingBitRate(128000)
        mr.setAudioSamplingRate(44100)
        mr.setOutputFile(outFile.absolutePath)
        mr.setOnErrorListener { _, what, extra ->
          mainHandler.post {
            if (isRecording) {
              pauseForInterruption("Recorder hardware interrupted (code $what/$extra)")
            }
          }
        }
        mr.prepare()
        mr.start()

        recorder = mr
        activeFilePath = outFile.absolutePath
        activeLocalId = localId
        isRecording = true
        isPaused = false
        accumulatedDurationMs = 0L
        segmentStartElapsedMs = SystemClock.elapsedRealtime()

        try {
          VoiceRecordingService.startOrUpdate(
            reactApplicationContext,
            "Recording voice note • Explicit user session",
          )
        } catch (_: Throwable) {
          // Non-fatal if background restriction blocks foreground start when already in UI
        }

        mainHandler.removeCallbacks(recorderTicker)
        mainHandler.post(recorderTicker)

        val res = Arguments.createMap().apply {
          putString("filePath", outFile.absolutePath)
          putString("mimeType", "audio/mp4")
        }
        promise.resolve(res)
      } catch (t: Throwable) {
        cleanupRecorderInternal()
        promise.reject("RECORD_START_FAILED", t.message ?: "Unable to start microphone capture", t)
      }
    }
  }

  @ReactMethod
  fun pauseRecording(promise: Promise) {
    mainHandler.post {
      try {
        if (!isRecording || recorder == null) {
          promise.reject("NOT_RECORDING", "No active recording to pause")
          return@post
        }
        if (isPaused) {
          promise.resolve(computeCurrentRecordingMs().toDouble())
          return@post
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
          recorder?.pause()
          accumulatedDurationMs += (SystemClock.elapsedRealtime() - segmentStartElapsedMs).coerceAtLeast(0L)
          isPaused = true
          try {
            VoiceRecordingService.startOrUpdate(
              reactApplicationContext,
              "Voice recording paused",
            )
          } catch (_: Throwable) {}
          promise.resolve(accumulatedDurationMs.toDouble())
        } else {
          promise.reject("PAUSE_UNSUPPORTED", "Pause requires Android 7.0+")
        }
      } catch (t: Throwable) {
        promise.reject("RECORD_PAUSE_FAILED", t.message ?: "Failed to pause recording", t)
      }
    }
  }

  @ReactMethod
  fun resumeRecording(promise: Promise) {
    mainHandler.post {
      try {
        if (!isRecording || recorder == null) {
          promise.reject("NOT_RECORDING", "No active recording to resume")
          return@post
        }
        if (!isPaused) {
          promise.resolve(computeCurrentRecordingMs().toDouble())
          return@post
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
          requestRecordAudioFocus()
          recorder?.resume()
          segmentStartElapsedMs = SystemClock.elapsedRealtime()
          isPaused = false
          try {
            VoiceRecordingService.startOrUpdate(
              reactApplicationContext,
              "Recording voice note • Explicit user session",
            )
          } catch (_: Throwable) {}
          mainHandler.removeCallbacks(recorderTicker)
          mainHandler.post(recorderTicker)
          promise.resolve(accumulatedDurationMs.toDouble())
        } else {
          promise.reject("RESUME_UNSUPPORTED", "Resume requires Android 7.0+")
        }
      } catch (t: Throwable) {
        promise.reject("RECORD_RESUME_FAILED", t.message ?: "Failed to resume recording", t)
      }
    }
  }

  @ReactMethod
  fun stopRecording(promise: Promise) {
    mainHandler.post {
      try {
        if (!isRecording && activeFilePath == null) {
          promise.reject("NOT_RECORDING", "No active recording session")
          return@post
        }

        val finalDurationMs = computeCurrentRecordingMs()
        val path = activeFilePath
        try {
          recorder?.stop()
        } catch (_: Throwable) {
          // Safe finalize fallback if stopped shortly after start/pause
        }
        cleanupRecorderInternal()

        val outFile = if (path != null) File(path) else null
        if (outFile == null || !outFile.exists() || outFile.length() == 0L) {
          promise.reject("EMPTY_RECORDING", "Recorded audio file is empty or unavailable")
          return@post
        }

        val res = Arguments.createMap().apply {
          putString("filePath", outFile.absolutePath)
          putDouble("fileSizeBytes", outFile.length().toDouble())
          putDouble("durationMs", finalDurationMs.toDouble())
          putString("mimeType", "audio/mp4")
        }
        promise.resolve(res)
      } catch (t: Throwable) {
        cleanupRecorderInternal()
        promise.reject("RECORD_STOP_FAILED", t.message ?: "Failed to finalize recording", t)
      }
    }
  }

  @ReactMethod
  fun preparePlayer(sourceUrl: String, authToken: String?, promise: Promise) {
    mainHandler.post {
      try {
        stopPlayerInternal()
        val mp = MediaPlayer()
        mp.setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build(),
        )

        if (sourceUrl.startsWith("http://") || sourceUrl.startsWith("https://")) {
          val headers = hashMapOf("ngrok-skip-browser-warning" to "true")
          if (!authToken.isNullOrBlank()) {
            headers["Authorization"] = "Bearer $authToken"
          }
          mp.setDataSource(reactApplicationContext, Uri.parse(sourceUrl), headers)
        } else {
          val cleanPath = sourceUrl.removePrefix("file://")
          mp.setDataSource(cleanPath)
        }

        var settled = false
        mp.setOnPreparedListener { preparedPlayer ->
          isPlayerPrepared = true
          if (!settled) {
            settled = true
            val res = Arguments.createMap().apply {
              putDouble("durationMs", preparedPlayer.duration.coerceAtLeast(0).toDouble())
            }
            promise.resolve(res)
          }
        }

        mp.setOnCompletionListener { completedPlayer ->
          mainHandler.removeCallbacks(playerTicker)
          val dur = try {
            completedPlayer.duration.coerceAtLeast(0)
          } catch (_: Throwable) {
            0
          }
          val payload = Arguments.createMap().apply {
            putDouble("positionMs", dur.toDouble())
            putDouble("durationMs", dur.toDouble())
            putBoolean("isPlaying", false)
          }
          emitEvent("VoicePlaybackCompleted", payload)
        }

        mp.setOnErrorListener { _, what, extra ->
          mainHandler.removeCallbacks(playerTicker)
          isPlayerPrepared = false
          if (!settled) {
            settled = true
            promise.reject("PLAYER_PREPARE_ERROR", "Audio playback error ($what/$extra)")
          } else {
            val errMap = Arguments.createMap().apply {
              putString("message", "Audio playback failed ($what/$extra)")
            }
            emitEvent("VoicePlaybackError", errMap)
          }
          true
        }

        player = mp
        mp.prepareAsync()
      } catch (t: Throwable) {
        stopPlayerInternal()
        promise.reject("PLAYER_PREPARE_FAILED", t.message ?: "Unable to prepare audio player", t)
      }
    }
  }

  @ReactMethod
  fun playPlayer(promise: Promise) {
    mainHandler.post {
      try {
        val p = player
        if (p == null || !isPlayerPrepared) {
          promise.reject("PLAYER_NOT_READY", "Audio player is not prepared")
          return@post
        }
        p.start()
        mainHandler.removeCallbacks(playerTicker)
        mainHandler.post(playerTicker)
        promise.resolve(true)
      } catch (t: Throwable) {
        promise.reject("PLAYER_PLAY_FAILED", t.message ?: "Failed to start playback", t)
      }
    }
  }

  @ReactMethod
  fun pausePlayer(promise: Promise) {
    mainHandler.post {
      try {
        val p = player
        if (p != null && isPlayerPrepared && p.isPlaying) {
          p.pause()
        }
        mainHandler.removeCallbacks(playerTicker)
        promise.resolve(true)
      } catch (t: Throwable) {
        promise.reject("PLAYER_PAUSE_FAILED", t.message ?: "Failed to pause playback", t)
      }
    }
  }

  @ReactMethod
  fun seekPlayer(positionMs: Double, promise: Promise) {
    mainHandler.post {
      try {
        val p = player
        if (p == null || !isPlayerPrepared) {
          promise.reject("PLAYER_NOT_READY", "Audio player is not prepared")
          return@post
        }
        val targetMs = positionMs.toInt().coerceIn(0, p.duration.coerceAtLeast(0))
        p.seekTo(targetMs)
        val payload = Arguments.createMap().apply {
          putDouble("positionMs", targetMs.toDouble())
          putDouble("durationMs", p.duration.coerceAtLeast(0).toDouble())
          putBoolean("isPlaying", p.isPlaying)
        }
        emitEvent("VoicePlaybackProgress", payload)
        promise.resolve(targetMs.toDouble())
      } catch (t: Throwable) {
        promise.reject("PLAYER_SEEK_FAILED", t.message ?: "Failed to seek audio", t)
      }
    }
  }

  @ReactMethod
  fun stopPlayer(promise: Promise) {
    mainHandler.post {
      stopPlayerInternal()
      promise.resolve(true)
    }
  }

  @ReactMethod
  fun uploadLocalFile(
    uploadUrl: String,
    filePath: String,
    mimeType: String,
    authToken: String,
    uploadToken: String?,
    promise: Promise,
  ) {
    ioExecutor.execute {
      var conn: HttpURLConnection? = null
      try {
        val cleanPath = filePath.removePrefix("file://")
        val file = File(cleanPath)
        if (!file.exists() || !file.isFile || file.length() == 0L) {
          promise.reject("FILE_NOT_FOUND", "Local recording file does not exist or is empty")
          return@execute
        }

        val url = URL(uploadUrl)
        conn = (url.openConnection() as HttpURLConnection).apply {
          requestMethod = "PUT"
          doOutput = true
          connectTimeout = 20000
          readTimeout = 60000
          setFixedLengthStreamingMode(file.length())
          setRequestProperty("Content-Type", mimeType)
          setRequestProperty("Authorization", "Bearer $authToken")
          setRequestProperty("ngrok-skip-browser-warning", "true")
          if (!uploadToken.isNullOrBlank()) {
            setRequestProperty("x-voice-upload-token", uploadToken)
          }
        }

        FileInputStream(file).use { input ->
          conn.outputStream.use { output ->
            val buf = ByteArray(16384)
            while (true) {
              val read = input.read(buf)
              if (read <= 0) break
              output.write(buf, 0, read)
            }
            output.flush()
          }
        }

        val statusCode = conn.responseCode
        val responseStream = if (statusCode in 200..299) conn.inputStream else conn.errorStream
        val bodyText = responseStream?.bufferedReader()?.use { it.readText() } ?: ""

        val res = Arguments.createMap().apply {
          putInt("statusCode", statusCode)
          putString("body", bodyText)
        }
        promise.resolve(res)
      } catch (t: Throwable) {
        promise.reject("UPLOAD_FAILED", t.message ?: "Failed to upload audio binary", t)
      } finally {
        conn?.disconnect()
      }
    }
  }

  @ReactMethod
  fun statLocalFile(filePath: String, promise: Promise) {
    ioExecutor.execute {
      try {
        val file = File(filePath.removePrefix("file://"))
        if (!file.exists() || !file.isFile) {
          promise.resolve(null)
          return@execute
        }
        val res = Arguments.createMap().apply {
          putBoolean("exists", true)
          putDouble("fileSizeBytes", file.length().toDouble())
        }
        promise.resolve(res)
      } catch (t: Throwable) {
        promise.reject("STAT_FAILED", t.message, t)
      }
    }
  }

  @ReactMethod
  fun deleteLocalFile(filePath: String, promise: Promise) {
    ioExecutor.execute {
      try {
        val file = File(filePath.removePrefix("file://"))
        if (file.exists()) {
          file.delete()
        }
        promise.resolve(true)
      } catch (t: Throwable) {
        promise.reject("DELETE_LOCAL_FAILED", t.message, t)
      }
    }
  }

  @ReactMethod
  fun readRecoveryIndex(promise: Promise) {
    ioExecutor.execute {
      try {
        val indexFile = File(ensureVoiceNotesDir(), "voice_notes_index.json")
        if (!indexFile.exists()) {
          promise.resolve("[]")
          return@execute
        }
        promise.resolve(indexFile.readText(Charsets.UTF_8))
      } catch (t: Throwable) {
        promise.reject("READ_INDEX_FAILED", t.message, t)
      }
    }
  }

  @ReactMethod
  fun writeRecoveryIndex(jsonString: String, promise: Promise) {
    ioExecutor.execute {
      try {
        val dir = ensureVoiceNotesDir()
        val tmpFile = File(dir, "voice_notes_index.json.tmp")
        val targetFile = File(dir, "voice_notes_index.json")
        tmpFile.writeText(jsonString, Charsets.UTF_8)
        if (!tmpFile.renameTo(targetFile)) {
          tmpFile.copyTo(targetFile, overwrite = true)
          tmpFile.delete()
        }
        promise.resolve(true)
      } catch (t: Throwable) {
        promise.reject("WRITE_INDEX_FAILED", t.message, t)
      }
    }
  }

  private fun ensureVoiceNotesDir(): File {
    val dir = File(reactApplicationContext.filesDir, "voice_notes")
    if (!dir.exists()) {
      dir.mkdirs()
    }
    return dir
  }

  private fun computeCurrentRecordingMs(): Long {
    if (!isRecording) return accumulatedDurationMs
    if (isPaused) return accumulatedDurationMs
    val delta = (SystemClock.elapsedRealtime() - segmentStartElapsedMs).coerceAtLeast(0L)
    return accumulatedDurationMs + delta
  }

  private fun pauseForInterruption(reason: String) {
    if (!isRecording || isPaused) return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        recorder?.pause()
        accumulatedDurationMs += (SystemClock.elapsedRealtime() - segmentStartElapsedMs).coerceAtLeast(0L)
        isPaused = true
        try {
          VoiceRecordingService.startOrUpdate(
            reactApplicationContext,
            "Recording paused (interrupted)",
          )
        } catch (_: Throwable) {}
      } else {
        try {
          recorder?.stop()
        } catch (_: Throwable) {}
        cleanupRecorderInternal()
      }
    } catch (_: Throwable) {}

    val payload = Arguments.createMap().apply {
      putString("reason", reason)
      putDouble("durationMs", accumulatedDurationMs.toDouble())
      putBoolean("isPaused", isPaused)
      putString("filePath", activeFilePath)
    }
    emitEvent("VoiceRecorderInterrupted", payload)
  }

  private fun requestRecordAudioFocus() {
    val am = audioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build(),
        )
        .setOnAudioFocusChangeListener(recordFocusListener, mainHandler)
        .build()
      recordFocusRequest = req
      am.requestAudioFocus(req)
    } else {
      @Suppress("DEPRECATION")
      am.requestAudioFocus(
        recordFocusListener,
        AudioManager.STREAM_MUSIC,
        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT,
      )
    }
  }

  private fun abandonRecordAudioFocus() {
    val am = audioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      recordFocusRequest?.let { am.abandonAudioFocusRequest(it) }
      recordFocusRequest = null
    } else {
      @Suppress("DEPRECATION")
      am.abandonAudioFocus(recordFocusListener)
    }
  }

  private fun cleanupRecorderInternal() {
    mainHandler.removeCallbacks(recorderTicker)
    try {
      recorder?.release()
    } catch (_: Throwable) {}
    recorder = null
    isRecording = false
    isPaused = false
    abandonRecordAudioFocus()
    try {
      VoiceRecordingService.stop(reactApplicationContext)
    } catch (_: Throwable) {}
  }

  private fun stopPlayerInternal() {
    mainHandler.removeCallbacks(playerTicker)
    isPlayerPrepared = false
    try {
      player?.stop()
    } catch (_: Throwable) {}
    try {
      player?.release()
    } catch (_: Throwable) {}
    player = null
  }

  private fun emitEvent(eventName: String, params: com.facebook.react.bridge.WritableMap) {
    try {
      if (reactApplicationContext.hasActiveReactInstance()) {
        reactApplicationContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(eventName, params)
      }
    } catch (_: Throwable) {}
  }

  override fun invalidate() {
    if (isRecording) {
      try {
        recorder?.stop()
      } catch (_: Throwable) {}
    }
    cleanupRecorderInternal()
    stopPlayerInternal()
    super.invalidate()
  }
}
