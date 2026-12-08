package com.taskflow

import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class BuzzerSoundModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var mediaPlayer: MediaPlayer? = null
  private val handler = Handler(Looper.getMainLooper())
  private var replayRunnable: Runnable? = null

  override fun getName(): String = "BuzzerSoundModule"

  @ReactMethod
  fun playBuzzer(loop: Boolean, pace: String?, promise: Promise) {
    try {
      stopInternal()
      val context = reactApplicationContext
      val audioManager = context.getSystemService(AudioManager::class.java)
      val ringerMode = audioManager?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
      if (ringerMode != AudioManager.RINGER_MODE_NORMAL) {
        // Respect device silent / vibrate mode and DND restrictions
        promise.resolve(false)
        return
      }

      val normalizedPace = (pace ?: "NORMAL").uppercase()
      val volume = when (normalizedPace) {
        "SLOW" -> 0.70f
        "FAST" -> 1.0f
        else -> 0.90f
      }
      val pauseMs = when (normalizedPace) {
        "SLOW" -> 2200L
        "FAST" -> 0L
        else -> 900L
      }

      val player = MediaPlayer.create(context, R.raw.office_buzzer)
        ?: run {
          promise.resolve(false)
          return
        }

      player.apply {
        setVolume(volume, volume)
        isLooping = loop && pauseMs == 0L
        setOnCompletionListener { mp ->
          if (!loop) {
            stopInternal()
          } else if (pauseMs > 0L) {
            val r = Runnable {
              try {
                if (mediaPlayer === mp) {
                  mp.seekTo(0)
                  mp.start()
                }
              } catch (_: Exception) {
              }
            }
            replayRunnable = r
            handler.postDelayed(r, pauseMs)
          }
        }
        setOnErrorListener { _, _, _ ->
          stopInternal()
          true
        }
        start()
      }
      mediaPlayer = player
      promise.resolve(true)
    } catch (_: Exception) {
      stopInternal()
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun stopBuzzer(promise: Promise) {
    stopInternal()
    promise.resolve(true)
  }

  override fun invalidate() {
    stopInternal()
    super.invalidate()
  }

  @Synchronized
  private fun stopInternal() {
    replayRunnable?.let { handler.removeCallbacks(it) }
    replayRunnable = null
    mediaPlayer?.let { player ->
      try {
        if (player.isPlaying) {
          player.stop()
        }
      } catch (_: Exception) {
      }
      try {
        player.release()
      } catch (_: Exception) {
      }
    }
    mediaPlayer = null
  }
}
