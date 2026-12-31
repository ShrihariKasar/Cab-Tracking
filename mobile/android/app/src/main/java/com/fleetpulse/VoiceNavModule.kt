package com.fleetpulse

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager
import java.util.Locale
import java.util.UUID

class VoiceNavModule(private val reactCtx: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactCtx), TextToSpeech.OnInitListener {

  @Volatile private var tts: TextToSpeech? = null
  @Volatile private var ready: Boolean = false
  @Volatile private var pendingText: String? = null
  @Volatile private var initializing: Boolean = false
  private var audioManager: AudioManager? = null
  private var focusRequest: AudioFocusRequest? = null

  override fun getName(): String = "VoiceNav"

  private fun ensureTts() {
    if (tts != null || initializing) return
    initializing = true
    UiThreadUtil.runOnUiThread {
      try {
        if (tts == null) {
          audioManager = reactCtx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
          tts = TextToSpeech(reactCtx.applicationContext, this)
        }
      } catch (_: Exception) {
        tts = null
        ready = false
      } finally {
        initializing = false
      }
    }
  }

  override fun onInit(status: Int) {
    if (status != TextToSpeech.SUCCESS) {
      ready = false
      return
    }
    try {
      val engine = tts ?: return
      val resIn = engine.setLanguage(Locale("en", "IN"))
      if (resIn == TextToSpeech.LANG_MISSING_DATA || resIn == TextToSpeech.LANG_NOT_SUPPORTED) {
        val resUs = engine.setLanguage(Locale.US)
        if (resUs == TextToSpeech.LANG_MISSING_DATA || resUs == TextToSpeech.LANG_NOT_SUPPORTED) {
          engine.setLanguage(Locale.getDefault())
        }
      }
      engine.setSpeechRate(1.02f)
      engine.setPitch(1.0f)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
        engine.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
        )
      }
      engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) {}
        override fun onDone(utteranceId: String?) {
          abandonFocus()
        }
        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) {
          abandonFocus()
        }
      })
      ready = true
      pendingText?.let { queued ->
        pendingText = null
        speakInternal(queued, true)
      }
    } catch (_: Exception) {
      ready = false
    }
  }

  private fun requestDuckFocus() {
    val am = audioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val req = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAcceptsDelayedFocusGain(false)
            .build()
            .also { focusRequest = it }
        am.requestAudioFocus(req)
      } else {
        @Suppress("DEPRECATION")
        am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
      }
    } catch (_: Exception) {
    }
  }

  private fun abandonFocus() {
    val am = audioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        focusRequest?.let { am.abandonAudioFocusRequest(it) }
      } else {
        @Suppress("DEPRECATION")
        am.abandonAudioFocus(null)
      }
    } catch (_: Exception) {
    }
  }

  private fun speakInternal(text: String, flush: Boolean) {
    val engine = tts ?: return
    val clean = text.trim()
    if (clean.isEmpty()) return
    requestDuckFocus()
    val mode = if (flush) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
    val uttId = UUID.randomUUID().toString()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
      val params = Bundle()
      engine.speak(clean, mode, params, uttId)
    } else {
      @Suppress("DEPRECATION")
      engine.speak(clean, mode, null)
    }
  }

  @ReactMethod
  fun speak(text: String, flush: Boolean) {
    try {
      ensureTts()
      if (!ready) {
        pendingText = text
        return
      }
      speakInternal(text, flush)
    } catch (_: Exception) {
    }
  }

  @ReactMethod
  fun stop() {
    try {
      pendingText = null
      tts?.stop()
      abandonFocus()
    } catch (_: Exception) {
    }
  }

  override fun invalidate() {
    UiThreadUtil.runOnUiThread {
      try {
        tts?.stop()
        tts?.shutdown()
        tts = null
        ready = false
        initializing = false
        abandonFocus()
      } catch (_: Exception) {
      }
    }
    super.invalidate()
  }
}

class VoiceNavPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
      listOf(VoiceNavModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
      emptyList()
}
