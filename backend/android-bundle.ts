export interface AndroidSourceFile {
  path: string;
  language: string;
  description: string;
  content: string;
}

export function getAndroidProjectFiles(appUrl: string): AndroidSourceFile[] {
  return [
    {
      path: "settings.gradle.kts",
      language: "kotlin",
      description: "Gradle project settings and Maven repositories for Android APK build.",
      content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "JARVIS-Android"
include(":app")
`,
    },
    {
      path: "build.gradle.kts",
      language: "kotlin",
      description: "Top-level Gradle build configuration.",
      content: `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.25" apply false
}
`,
    },
    {
      path: "app/build.gradle.kts",
      language: "kotlin",
      description: "Android 13 (SDK 33/34) app dependencies: WebKit, ML Kit OCR, OkHttp WebSocket.",
      content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.jarvis.os"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.jarvis.os"
        minSdk = 29
        targetSdk = 34
        versionCode = 3
        versionName = "2.1.0"

        buildConfigField("String", "JARVIS_WEB_URL", "\\"${appUrl}\\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.2")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("com.google.mlkit:barcode-scanning:17.3.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
}
`,
    },
    {
      path: "app/src/main/AndroidManifest.xml",
      language: "xml",
      description: "Android 13 permissions, TTS query intent, Foreground Services, Accessibility & Notification Listener.",
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.camera.flash" android:required="false" />

    <!-- Core Network & Audio/Vision -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_STATE" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <!-- Foreground Services (Android 13 / 14 compliant) -->
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <!-- Communication, Media, Files & Device Integration -->
    <uses-permission android:name="android.permission.CALL_PHONE" />
    <uses-permission android:name="android.permission.SEND_SMS" />
    <uses-permission android:name="android.permission.READ_CONTACTS" />
    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />
    <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.ACCESS_NOTIFICATION_POLICY" />
    <uses-permission android:name="android.permission.WRITE_SETTINGS" tools:ignore="ProtectedPermissions" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" tools:ignore="QueryAllPackagesPermission" />

    <!-- Required on Android 11+ (SDK 30+) for TTS Engine, SpeechRecognizer, App Launch, Email, Share & Calendar -->
    <queries>
        <intent>
            <action android:name="android.intent.action.TTS_SERVICE" />
        </intent>
        <intent>
            <action android:name="android.speech.RecognitionService" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
        <intent>
            <action android:name="android.media.action.IMAGE_CAPTURE" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="https" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SENDTO" />
            <data android:scheme="mailto" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SEND" />
            <data android:mimeType="text/plain" />
        </intent>
        <intent>
            <action android:name="android.intent.action.INSERT" />
            <data android:mimeType="vnd.android.cursor.dir/event" />
        </intent>
    </queries>

    <application
        android:allowBackup="false"
        android:label="J.A.R.V.I.S."
        android:icon="@android:drawable/ic_btn_speak_now"
        android:supportsRtl="true"
        android:theme="@style/Theme.AppCompat.DayNight.NoActionBar"
        android:usesCleartextTraffic="false">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTask"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.ASSIST" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
        </activity>

        <receiver
            android:name=".service.JarvisReminderReceiver"
            android:exported="false" />

        <service
            android:name=".service.JarvisVoiceService"
            android:exported="false"
            android:foregroundServiceType="microphone" />

        <service
            android:name=".vision.ScreenCaptureService"
            android:exported="false"
            android:foregroundServiceType="mediaProjection" />

        <service
            android:name=".service.JarvisNotificationService"
            android:exported="true"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>

        <service
            android:name=".service.JarvisAccessibilityService"
            android:exported="true"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/jarvis_accessibility_config" />
        </service>
    </application>
</manifest>
`,
    },
    {
      path: "app/src/main/res/xml/jarvis_accessibility_config.xml",
      language: "xml",
      description: "Accessibility Service configuration enabling lock screen and power dialog actions on Android 13.",
      content: `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault"
    android:canPerformGestures="false"
    android:canRetrieveWindowContent="false"
    android:description="@string/accessibility_service_description"
    android:notificationTimeout="100" />
`,
    },
    {
      path: "app/src/main/res/values/strings.xml",
      language: "xml",
      description: "Android string resources including Accessibility service description.",
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">J.A.R.V.I.S.</string>
    <string name="accessibility_service_description">Allows J.A.R.V.I.S. to lock the screen or open the Android system power menu when you request it.</string>
</resources>
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/MainActivity.kt",
      language: "kotlin",
      description: "Main Android Activity hosting unified WebView, native TTS/STT/Torch callbacks, MediaProjection, SAF document picker, and runtime permissions.",
      content: `package com.jarvis.os

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.jarvis.os.bridge.JarvisNativeBridge
import com.jarvis.os.service.JarvisVoiceService
import com.jarvis.os.vision.ScreenCaptureService
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var nativeBridge: JarvisNativeBridge

    private val screenResultReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val ocrText = intent?.getStringExtra("ocrText") ?: ""
            val imageBase64 = intent?.getStringExtra("imageBase64") ?: ""
            val payload = JSONObject().apply {
                put("ocrText", ocrText)
                put("imageBase64", imageBase64)
            }.toString()
            webView.post {
                webView.evaluateJavascript(
                    "window.__jarvisScreenCapture && window.__jarvisScreenCapture($payload);",
                    null
                )
            }
        }
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val micGranted = results[Manifest.permission.RECORD_AUDIO] == true
        if (micGranted) {
            startVoiceForegroundService()
        }
        val payload = JSONObject().apply {
            put("count", results.size)
            put("camera", results[Manifest.permission.CAMERA] == true)
            put("microphone", micGranted)
            put("contacts", results[Manifest.permission.READ_CONTACTS] == true)
        }.toString()
        webView.evaluateJavascript(
            "window.__jarvisNativeEvent && window.__jarvisNativeEvent('permissions:updated', $payload);",
            null
        )
    }

    private val documentPickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) {
            webView.evaluateJavascript(
                "window.__jarvisNativeEvent && window.__jarvisNativeEvent('file:cancelled', {});",
                null
            )
            return@registerForActivityResult
        }
        var displayName = uri.lastPathSegment ?: "document"
        var sizeBytes = 0L
        contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
            if (cursor.moveToFirst()) {
                if (nameIdx >= 0) displayName = cursor.getString(nameIdx) ?: displayName
                if (sizeIdx >= 0) sizeBytes = cursor.getLong(sizeIdx)
            }
        }
        val mimeType = contentResolver.getType(uri) ?: "application/octet-stream"
        val payload = JSONObject().apply {
            put("uri", uri.toString())
            put("name", displayName)
            put("sizeBytes", sizeBytes)
            put("mimeType", mimeType)
        }.toString()
        webView.evaluateJavascript(
            "window.__jarvisNativeEvent && window.__jarvisNativeEvent('file:picked', $payload);",
            null
        )
    }

    private val screenCaptureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val intent = Intent(this, ScreenCaptureService::class.java).apply {
                putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, result.data)
            }
            ContextCompat.startForegroundService(this, intent)
        } else {
            webView.evaluateJavascript(
                "window.__jarvisNativeEvent && window.__jarvisNativeEvent('vision:cancelled', {});",
                null
            )
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)

        nativeBridge = JarvisNativeBridge(
            activity = this,
            webView = webView,
            onRequestPermissions = { requestCorePermissions() },
            onRequestScreenVision = { launchMediaProjection() },
            onRequestDocumentPicker = { mimeType ->
                documentPickerLauncher.launch(arrayOf(mimeType.ifBlank { "*/*" }))
            }
        )

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.addJavascriptInterface(nativeBridge, "JarvisAndroid")
        webView.webViewClient = object : WebViewClient() {}
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread { request.grant(request.resources) }
            }
        }

        val targetUrl = BuildConfig.JARVIS_WEB_URL.ifBlank { "file:///android_asset/web/index.html" }
        webView.loadUrl(targetUrl)

        val filter = IntentFilter("com.jarvis.os.SCREEN_OCR_RESULT")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(screenResultReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(screenResultReceiver, filter)
        }

        requestCorePermissions()
    }

    private fun requestCorePermissions() {
        val needed = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CAMERA,
            Manifest.permission.READ_CONTACTS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
            needed.add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            permissionLauncher.launch(missing.toTypedArray())
        } else {
            startVoiceForegroundService()
        }
    }

    private fun startVoiceForegroundService() {
        val intent = Intent(this, JarvisVoiceService::class.java)
        ContextCompat.startForegroundService(this, intent)
    }

    private fun launchMediaProjection() {
        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        screenCaptureLauncher.launch(mgr.createScreenCaptureIntent())
    }

    override fun onResume() {
        super.onResume()
        nativeBridge.onActivityResume()
    }

    override fun onStop() {
        nativeBridge.onActivityStop()
        super.onStop()
    }

    override fun onDestroy() {
        nativeBridge.destroy()
        try {
            unregisterReceiver(screenResultReceiver)
        } catch (_: Exception) {}
        super.onDestroy()
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/bridge/JarvisNativeBridge.kt",
      language: "kotlin",
      description: "Modular Android 13 @JavascriptInterface delegating to PermissionManager, AppLauncher, BrightnessController, MediaController, FileManager, ReminderNotificationManager, Contacts, and Accessibility.",
      content: `package com.jarvis.os.bridge

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import com.jarvis.os.modules.AppLauncher
import com.jarvis.os.modules.BrightnessController
import com.jarvis.os.modules.FileManager
import com.jarvis.os.modules.MediaController
import com.jarvis.os.modules.PermissionManager
import com.jarvis.os.modules.ReminderNotificationManager
import com.jarvis.os.service.JarvisAccessibilityService
import com.jarvis.os.service.JarvisNotificationService
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

class JarvisNativeBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val onRequestPermissions: () -> Unit,
    private val onRequestScreenVision: () -> Unit,
    private val onRequestDocumentPicker: (String) -> Unit
) : TextToSpeech.OnInitListener {

    private val appLauncher = AppLauncher(activity)
    private val brightnessController = BrightnessController(activity)
    private val mediaController = MediaController(activity)
    private val fileManager = FileManager(activity, onRequestDocumentPicker)
    private val permissionManager = PermissionManager(activity)
    private val reminderNotificationManager = ReminderNotificationManager(activity)

    private val mainHandler = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var ttsStatusMessage = "Initializing Android Text-to-Speech..."
    private var speechRecognizer: SpeechRecognizer? = null
    @Volatile
    private var isListeningActive = false
    @Volatile
    private var manualStopRequested = false
    private var activeRecognitionSessionId = 0L
    private var hasRetriedSpeechError = false
    private var lastPreferOffline = false
    private var speechTimeoutRunnable: Runnable? = null

    private val cameraManager: CameraManager =
        activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    private var flashCameraId: String? = null
    @Volatile
    private var actualTorchEnabled = false

    private val torchCallback = object : CameraManager.TorchCallback() {
        override fun onTorchModeChanged(cameraId: String, enabled: Boolean) {
            if (flashCameraId == null || cameraId == flashCameraId) {
                actualTorchEnabled = enabled
                emitJs("torch:changed", JSONObject().put("enabled", enabled))
            }
        }

        override fun onTorchModeUnavailable(cameraId: String) {
            if (flashCameraId == null || cameraId == flashCameraId) {
                actualTorchEnabled = false
                emitJs("torch:unavailable", JSONObject().put("cameraId", cameraId))
            }
        }
    }

    init {
        flashCameraId = findFlashCapableCameraId()
        try {
            cameraManager.registerTorchCallback(torchCallback, mainHandler)
        } catch (_: Exception) {
            // Device may restrict torch callback if no flash hardware exists
        }
        activity.runOnUiThread {
            tts = TextToSpeech(activity.applicationContext, this)
        }
        Thread {
            try {
                appLauncher.buildInstalledAppIndex(forceRefresh = true)
            } catch (_: Exception) {}
        }.start()
    }

    private fun findFlashCapableCameraId(): String? {
        return try {
            var fallbackFlashId: String? = null
            for (id in cameraManager.cameraIdList) {
                val chars = cameraManager.getCameraCharacteristics(id)
                val hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
                if (!hasFlash) continue
                val facing = chars.get(CameraCharacteristics.LENS_FACING)
                if (facing == CameraCharacteristics.LENS_FACING_BACK) {
                    return id
                }
                if (fallbackFlashId == null) {
                    fallbackFlashId = id
                }
            }
            fallbackFlashId
        } catch (_: Exception) {
            null
        }
    }

    private fun mapResultStatus(ok: Boolean, errorCode: String?): String {
        if (ok) return "success"
        return when (errorCode) {
            "PERMISSION_DENIED" -> "permission_required"
            "APP_NOT_FOUND" -> "application_not_found"
            "NO_FLASH_HARDWARE", "NO_FLASH_CAMERA", "UNSUPPORTED", "RESTRICTED" -> "unsupported"
            else -> "failed"
        }
    }

    private fun jsonResult(
        ok: Boolean,
        message: String,
        errorCode: String? = null,
        extra: Map<String, Any?> = emptyMap()
    ): String {
        val obj = JSONObject()
        obj.put("ok", ok)
        obj.put("resultStatus", mapResultStatus(ok, errorCode))
        obj.put("message", message)
        if (errorCode != null) obj.put("errorCode", errorCode)
        for ((k, v) in extra) {
            obj.put(k, v)
        }
        return obj.toString()
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val engine = tts ?: return
            val langResult = engine.setLanguage(Locale.UK)
            if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                val fallback = engine.setLanguage(Locale.US)
                if (fallback == TextToSpeech.LANG_MISSING_DATA || fallback == TextToSpeech.LANG_NOT_SUPPORTED) {
                    ttsReady = false
                    ttsStatusMessage = "No English TTS voice pack installed on device."
                    emitJs("tts:error", JSONObject().put("message", ttsStatusMessage))
                    return
                }
            }
            val preferredVoice = engine.voices?.firstOrNull { v ->
                v.locale.language == "en" && !v.isNetworkConnectionRequired &&
                    (v.name.contains("male", true) || v.name.contains("gba", true) || v.name.contains("iol", true))
            }
            if (preferredVoice != null) {
                engine.voice = preferredVoice
            }
            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {
                    emitJs("tts:start", JSONObject().put("id", utteranceId ?: ""))
                }
                override fun onDone(utteranceId: String?) {
                    emitJs("tts:done", JSONObject().put("id", utteranceId ?: ""))
                }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    emitJs("tts:error", JSONObject().put("message", "Android TTS playback failed."))
                }
            })
            ttsReady = true
            ttsStatusMessage = "Android Text-to-Speech ready."
            emitJs("tts:ready", JSONObject().put("ready", true))
        } else {
            ttsReady = false
            ttsStatusMessage = "Android TTS initialization failed (code $status)."
            emitJs("tts:error", JSONObject().put("message", ttsStatusMessage))
        }
    }

    private fun emitJs(event: String, detail: JSONObject) {
        val quotedEvent = JSONObject.quote(event)
        val payload = detail.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.__jarvisNativeEvent && window.__jarvisNativeEvent($quotedEvent, $payload);",
                null
            )
        }
    }

    @JavascriptInterface
    fun isNativeAndroid(): Boolean = true

    @JavascriptInterface
    fun isTtsReady(): Boolean = ttsReady

    @JavascriptInterface
    fun getTtsStatus(): String = ttsStatusMessage

    @JavascriptInterface
    fun speak(text: String, speed: Float, pitch: Float): String {
        val engine = tts
        if (!ttsReady || engine == null) {
            return "ERROR:$ttsStatusMessage"
        }
        engine.setSpeechRate(speed.coerceIn(0.6f, 1.6f))
        engine.setPitch(pitch.coerceIn(0.6f, 1.4f))
        val id = UUID.randomUUID().toString()
        val params = Bundle().apply {
            putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, id)
        }
        val res = engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, id)
        return if (res == TextToSpeech.SUCCESS) "OK:$id" else "ERROR:TTS speak() returned $res"
    }

    @JavascriptInterface
    fun stopSpeaking() {
        tts?.stop()
        emitJs("tts:done", JSONObject())
    }

    @JavascriptInterface
    fun isSpeechRecognitionAvailable(): Boolean {
        return SpeechRecognizer.isRecognitionAvailable(activity)
    }

    private fun cancelSpeechTimeout() {
        speechTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        speechTimeoutRunnable = null
    }

    private fun releaseSpeechRecognizerInternal() {
        cancelSpeechTimeout()
        try {
            speechRecognizer?.setRecognitionListener(null)
        } catch (_: Exception) {}
        try {
            speechRecognizer?.cancel()
        } catch (_: Exception) {}
        try {
            speechRecognizer?.destroy()
        } catch (_: Exception) {}
        speechRecognizer = null
    }

    private fun buildSpeechIntent(preferOffline: Boolean, forceUsEnglish: Boolean = false): Intent {
        val deviceLocale = Locale.getDefault()
        val primaryLang = if (!forceUsEnglish && deviceLocale.language.equals("en", ignoreCase = true) && deviceLocale.country.equals("IN", ignoreCase = true)) {
            "en-IN"
        } else if (!forceUsEnglish) {
            "en-IN"
        } else {
            "en-US"
        }

        return Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, primaryLang)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, primaryLang)
            putExtra(RecognizerIntent.EXTRA_SUPPORTED_LANGUAGES, arrayListOf("en-IN", "en-US", "en-GB"))
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, activity.packageName)
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, preferOffline)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1300L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 900L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 450L)
        }
    }

    private fun startRecognitionSession(preferOffline: Boolean, forceUsEnglish: Boolean = false) {
        val sessionId = ++activeRecognitionSessionId
        manualStopRequested = false
        isListeningActive = true
        lastPreferOffline = preferOffline

        releaseSpeechRecognizerInternal()
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(activity).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    if (sessionId != activeRecognitionSessionId) return
                    emitJs("stt:ready", JSONObject())
                }

                override fun onBeginningOfSpeech() {}

                override fun onRmsChanged(rmsdB: Float) {
                    if (sessionId != activeRecognitionSessionId) return
                    val norm = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
                    emitJs("stt:rms", JSONObject().put("level", norm))
                }

                override fun onBufferReceived(buffer: ByteArray?) {}

                override fun onEndOfSpeech() {
                    if (sessionId != activeRecognitionSessionId) return
                    emitJs("stt:end", JSONObject())
                    // Safety watchdog if an OEM SpeechService hangs after onEndOfSpeech without calling onResults/onError
                    cancelSpeechTimeout()
                    val timeoutTask = Runnable {
                        if (sessionId == activeRecognitionSessionId && isListeningActive) {
                            isListeningActive = false
                            releaseSpeechRecognizerInternal()
                            emitJs(
                                "stt:error",
                                JSONObject()
                                    .put("message", "Speech recognition timed out waiting for final result.")
                                    .put("code", SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
                            )
                        }
                    }
                    speechTimeoutRunnable = timeoutTask
                    mainHandler.postDelayed(timeoutTask, 4500L)
                }

                override fun onError(error: Int) {
                    if (sessionId != activeRecognitionSessionId) return
                    cancelSpeechTimeout()

                    if (manualStopRequested && (error == SpeechRecognizer.ERROR_CLIENT || error == SpeechRecognizer.ERROR_NO_MATCH)) {
                        isListeningActive = false
                        releaseSpeechRecognizerInternal()
                        return
                    }

                    // Automatic single recovery for busy recognizer, missing offline locale, or offline fallback failure
                    if (!hasRetriedSpeechError) {
                        if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) {
                            hasRetriedSpeechError = true
                            releaseSpeechRecognizerInternal()
                            mainHandler.postDelayed({
                                if (!manualStopRequested && !activity.isFinishing) {
                                    startRecognitionSession(preferOffline, forceUsEnglish)
                                }
                            }, 180L)
                            return
                        }
                        if (error == 12 || error == 13 || (preferOffline && (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_SERVER))) {
                            hasRetriedSpeechError = true
                            releaseSpeechRecognizerInternal()
                            startRecognitionSession(false, forceUsEnglish = true)
                            return
                        }
                    }

                    isListeningActive = false
                    releaseSpeechRecognizerInternal()
                    val permissionRequired = error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS
                    val msg = when (error) {
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission not granted."
                        SpeechRecognizer.ERROR_NO_MATCH -> "No speech recognized. Tap Speak and try again."
                        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No speech detected before timeout."
                        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                            "Speech recognition network unavailable. Check internet or enable Offline-First."
                        SpeechRecognizer.ERROR_AUDIO -> "Audio recording error on microphone."
                        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Speech recognizer was busy. Tap Speak again."
                        SpeechRecognizer.ERROR_SERVER -> "Speech recognition service error. Try again."
                        SpeechRecognizer.ERROR_CLIENT -> "Speech recognition cancelled."
                        12, 13 -> "Requested English speech model is unavailable on this device."
                        else -> "Speech recognition error (code $error)."
                    }
                    emitJs(
                        "stt:error",
                        JSONObject()
                            .put("message", msg)
                            .put("code", error)
                            .put("permissionRequired", permissionRequired)
                    )
                }

                override fun onResults(results: Bundle?) {
                    if (sessionId != activeRecognitionSessionId) return
                    cancelSpeechTimeout()
                    isListeningActive = false
                    val candidates = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val text = candidates?.firstOrNull { it.isNotBlank() }?.trim() ?: ""
                    releaseSpeechRecognizerInternal()
                    emitJs("stt:result", JSONObject().put("transcript", text))
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    if (sessionId != activeRecognitionSessionId) return
                    val text = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim() ?: ""
                    if (text.isNotBlank()) {
                        emitJs("stt:partial", JSONObject().put("transcript", text))
                    }
                }

                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
        }

        speechRecognizer?.startListening(buildSpeechIntent(preferOffline, forceUsEnglish))
    }

    @JavascriptInterface
    fun startListening(preferOffline: Boolean) {
        activity.runOnUiThread {
            if (isListeningActive) {
                return@runOnUiThread
            }
            val hasMic = ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED
            if (!hasMic) {
                onRequestPermissions()
                emitJs(
                    "stt:error",
                    JSONObject()
                        .put("message", "Microphone permission is required. Please accept the permission dialog and tap Speak again.")
                        .put("code", SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS)
                        .put("permissionRequired", true)
                )
                return@runOnUiThread
            }
            if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
                emitJs(
                    "stt:error",
                    JSONObject()
                        .put("message", "Android SpeechRecognizer service is unavailable on this device. Install or enable Google Speech Services.")
                        .put("code", -1)
                )
                return@runOnUiThread
            }
            try {
                hasRetriedSpeechError = false
                startRecognitionSession(preferOffline, forceUsEnglish = false)
            } catch (e: Exception) {
                isListeningActive = false
                releaseSpeechRecognizerInternal()
                emitJs("stt:error", JSONObject().put("message", "Could not start microphone: \${e.message}"))
            }
        }
    }

    @JavascriptInterface
    fun stopListening() {
        activity.runOnUiThread {
            val wasActive = isListeningActive
            manualStopRequested = true
            isListeningActive = false
            activeRecognitionSessionId++
            releaseSpeechRecognizerInternal()
            if (wasActive) {
                emitJs("stt:cancelled", JSONObject())
            }
        }
    }

    @JavascriptInterface
    fun requestPermissions() {
        activity.runOnUiThread { onRequestPermissions() }
    }

    @JavascriptInterface
    fun getPermissionStatus(): String = permissionManager.getPermissionStatusJson()

    @JavascriptInterface
    fun startScreenVision() {
        activity.runOnUiThread { onRequestScreenVision() }
    }

    @JavascriptInterface
    fun getFlashlightState(): String {
        val hasFlashFeature = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)
        val camId = flashCameraId ?: findFlashCapableCameraId().also { flashCameraId = it }
        return JSONObject().apply {
            put("supported", hasFlashFeature && camId != null)
            put("enabled", actualTorchEnabled)
            put("cameraId", camId ?: "")
        }.toString()
    }

    @JavascriptInterface
    fun setFlashlight(enabled: Boolean): String {
        val hasFlashFeature = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)
        if (!hasFlashFeature) {
            return jsonResult(false, "This device does not have a hardware flashlight.", "NO_FLASH_HARDWARE", mapOf("enabled" to false))
        }

        val camPerm = ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA)
        if (camPerm != PackageManager.PERMISSION_GRANTED) {
            activity.runOnUiThread { onRequestPermissions() }
            return jsonResult(
                false,
                "Camera permission is required to control the flashlight on this device. Please allow the permission prompt and try again.",
                "PERMISSION_DENIED",
                mapOf("enabled" to actualTorchEnabled)
            )
        }

        val cameraId = flashCameraId ?: findFlashCapableCameraId().also { flashCameraId = it }
        if (cameraId == null) {
            return jsonResult(false, "No camera unit with flash capability was found.", "NO_FLASH_CAMERA", mapOf("enabled" to false))
        }

        return try {
            cameraManager.setTorchMode(cameraId, enabled)
            actualTorchEnabled = enabled
            jsonResult(
                true,
                if (enabled) "Flashlight turned on." else "Flashlight turned off.",
                null,
                mapOf("enabled" to enabled, "cameraId" to cameraId)
            )
        } catch (e: CameraAccessException) {
            val reason = when (e.reason) {
                CameraAccessException.CAMERA_IN_USE -> "Camera is currently in use by another app."
                CameraAccessException.MAX_CAMERAS_IN_USE -> "Maximum camera resources are currently in use."
                CameraAccessException.CAMERA_DISABLED -> "Camera is disabled by device policy."
                else -> e.message ?: "Camera hardware access failed."
            }
            jsonResult(false, "Failed to change flashlight state: $reason", "CAMERA_ACCESS_ERROR", mapOf("enabled" to actualTorchEnabled))
        } catch (e: SecurityException) {
            activity.runOnUiThread { onRequestPermissions() }
            jsonResult(false, "Camera permission denied for torch control.", "PERMISSION_DENIED", mapOf("enabled" to actualTorchEnabled))
        } catch (e: Exception) {
            jsonResult(false, "Flashlight error: \${e.message ?: "Unknown hardware failure"}", "HARDWARE_ERROR", mapOf("enabled" to actualTorchEnabled))
        }
    }

    @JavascriptInterface
    fun setAutoBrightness(enabled: Boolean): String = brightnessController.setAutoBrightness(enabled)

    @JavascriptInterface
    fun getBrightnessState(): String = brightnessController.getBrightnessState()

    @JavascriptInterface
    fun setBrightness(percent: Int): String = brightnessController.setBrightness(percent)

    @JavascriptInterface
    fun adjustBrightness(deltaPercent: Int): String = brightnessController.adjustBrightness(deltaPercent)

    @JavascriptInterface
    fun getDeviceTelemetry(): String {
        val bm = activity.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val batteryPct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val intentStatus = activity.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val statusExtra = intentStatus?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val isCharging = statusExtra == BatteryManager.BATTERY_STATUS_CHARGING ||
            statusExtra == BatteryManager.BATTERY_STATUS_FULL
        val tempTenths = intentStatus?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0
        val tempC = tempTenths / 10.0

        val am = activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        am.getMemoryInfo(memInfo)

        val stat = StatFs(Environment.getDataDirectory().path)

        var networkType = "offline"
        var downlinkMbps: Double? = null
        try {
            val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val net = cm.activeNetwork
            val caps = if (net != null) cm.getNetworkCapabilities(net) else null
            if (caps != null) {
                networkType = when {
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Cellular"
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
                    else -> "Connected"
                }
                if (caps.linkDownstreamBandwidthKbps > 0) {
                    downlinkMbps = Math.round((caps.linkDownstreamBandwidthKbps / 1000.0) * 10.0) / 10.0
                }
            }
        } catch (_: Exception) {}

        return JSONObject().apply {
            put("batteryPct", batteryPct)
            put("isCharging", isCharging)
            put("temperatureC", tempC)
            put("availRamMb", memInfo.availMem / (1024 * 1024))
            put("totalRamMb", memInfo.totalMem / (1024 * 1024))
            put("freeStorageGb", String.format(Locale.US, "%.1f", stat.availableBytes / 1e9))
            put("totalStorageGb", String.format(Locale.US, "%.1f", stat.totalBytes / 1e9))
            put("networkType", networkType)
            if (downlinkMbps != null) put("downlinkMbps", downlinkMbps)
            put("flashlightSupported", activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH))
            put("flashlightOn", actualTorchEnabled)
            put("model", android.os.Build.MODEL)
            put("androidVersion", android.os.Build.VERSION.RELEASE)
        }.toString()
    }

    @JavascriptInterface
    fun refreshAppIndex(): String = appLauncher.refreshAppIndex()

    @JavascriptInterface
    fun listInstalledApps(): String = appLauncher.listInstalledApps()

    @JavascriptInterface
    fun launchAppByNameOrPackage(query: String): String = appLauncher.launchAppByNameOrPackage(query)

    @JavascriptInterface
    fun openDeepLink(url: String): String = appLauncher.openDeepLink(url)

    @JavascriptInterface
    fun openPlayStore(query: String): String = appLauncher.openPlayStore(query)

    @JavascriptInterface
    fun mediaControl(action: String): String = mediaController.dispatchMediaAction(action)

    @JavascriptInterface
    fun listAccessibleFiles(query: String): String = fileManager.listAccessibleFiles(query)

    @JavascriptInterface
    fun openDocumentPicker(mimeType: String): String = fileManager.openDocumentPicker(mimeType)

    @JavascriptInterface
    fun postLocalNotification(title: String, body: String): String =
        reminderNotificationManager.postLocalNotification(title, body)

    @JavascriptInterface
    fun scheduleReminderNotification(title: String, body: String, delaySeconds: Int): String =
        reminderNotificationManager.scheduleReminderNotification(title, body, delaySeconds)

    @JavascriptInterface
    fun openSystemSettings(section: String): String {
        return try {
            val action = when (section.lowercase(Locale.US)) {
                "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
                "wifi", "wi-fi" -> Settings.ACTION_WIFI_SETTINGS
                "battery", "battery_saver" -> Settings.ACTION_BATTERY_SAVER_SETTINGS
                "notifications" -> Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
                "display" -> Settings.ACTION_DISPLAY_SETTINGS
                "sound" -> Settings.ACTION_SOUND_SETTINGS
                else -> Settings.ACTION_SETTINGS
            }
            val intent = Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            val label = if (section.equals("settings", true)) "Android Settings" else "\${section.replace('_', ' ')} settings"
            jsonResult(true, "Opened $label.")
        } catch (e: Exception) {
            jsonResult(false, "Could not open $section settings: \${e.message}", "SETTINGS_ERROR")
        }
    }

    @JavascriptInterface
    fun getRecentNotifications(): String {
        return JarvisNotificationService.getNotificationsJson()
    }

    @JavascriptInterface
    fun enableDoNotDisturb(enabled: Boolean): String {
        return try {
            val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (!nm.isNotificationPolicyAccessGranted) {
                val intent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(intent)
                return jsonResult(
                    false,
                    "Do Not Disturb access is required. Opened Android Notification Policy settings.",
                    "PERMISSION_DENIED"
                )
            }
            nm.setInterruptionFilter(
                if (enabled) NotificationManager.INTERRUPTION_FILTER_PRIORITY
                else NotificationManager.INTERRUPTION_FILTER_ALL
            )
            jsonResult(true, if (enabled) "Do Not Disturb enabled." else "Do Not Disturb disabled.")
        } catch (e: Exception) {
            jsonResult(false, "Do Not Disturb failed: \${e.message}", "DND_ERROR")
        }
    }

    private fun queryPhoneContacts(query: String): List<Pair<String, String>> {
        val results = mutableListOf<Pair<String, String>>()
        val hasPerm = ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasPerm) return results

        val selection = if (query.isNotBlank()) {
            "\${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?"
        } else null
        val selectionArgs = if (query.isNotBlank()) arrayOf("%$query%") else null

        activity.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            arrayOf(
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER
            ),
            selection,
            selectionArgs,
            "\${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
        )?.use { cursor ->
            val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
            val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
            while (cursor.moveToNext() && results.size < 15) {
                val n = if (nameIdx >= 0) cursor.getString(nameIdx) ?: "" else ""
                val p = if (numIdx >= 0) cursor.getString(numIdx) ?: "" else ""
                if (n.isNotBlank() && p.isNotBlank()) {
                    results.add(n to p)
                }
            }
        }
        return results
    }

    @JavascriptInterface
    fun searchContacts(query: String): String {
        val hasPerm = ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasPerm) {
            activity.runOnUiThread { onRequestPermissions() }
            return jsonResult(
                false,
                "Contacts permission is required to search phone contacts.",
                "PERMISSION_DENIED",
                mapOf("permitted" to false, "contacts" to JSONArray())
            )
        }
        return try {
            val matches = queryPhoneContacts(query.trim())
            val arr = JSONArray()
            for ((name, phone) in matches) {
                arr.put(JSONObject().put("name", name).put("phone", phone))
            }
            val msg = if (matches.isEmpty()) {
                if (query.isBlank()) "No contacts found on device." else "No contacts found matching '$query'."
            } else {
                val preview = matches.take(3).joinToString(", ") { "\${it.first} (\${it.second})" }
                "Found \${matches.size} contact(s): $preview"
            }
            JSONObject().apply {
                put("ok", true)
                put("permitted", true)
                put("contacts", arr)
                put("message", msg)
            }.toString()
        } catch (e: Exception) {
            jsonResult(false, "Contact search failed: \${e.message}", "CONTACTS_ERROR")
        }
    }

    private fun resolvePhoneNumber(phoneOrName: String): String {
        val digits = phoneOrName.replace(Regex("[^0-9+]"), "")
        if (digits.length >= 3) return digits
        val found = queryPhoneContacts(phoneOrName.trim()).firstOrNull()
        return found?.second?.replace(Regex("[^0-9+]"), "") ?: ""
    }

    @JavascriptInterface
    fun placeCall(phoneOrName: String): String {
        return try {
            val resolved = resolvePhoneNumber(phoneOrName)
            if (resolved.isEmpty()) {
                return jsonResult(false, "No phone number found for '$phoneOrName'. Grant Contacts permission or add the number in Settings.", "CONTACT_NOT_FOUND")
            }
            val hasPerm = ContextCompat.checkSelfPermission(activity, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
            val action = if (hasPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL
            val intent = Intent(action, Uri.parse("tel:" + Uri.encode(resolved))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            jsonResult(true, if (hasPerm) "Calling $resolved." else "Opened phone dialer for $resolved.")
        } catch (e: Exception) {
            jsonResult(false, "Call failed: \${e.message}", "CALL_ERROR")
        }
    }

    @JavascriptInterface
    fun sendSms(phoneOrName: String, message: String): String {
        return try {
            val resolved = resolvePhoneNumber(phoneOrName)
            if (resolved.isEmpty()) {
                return jsonResult(false, "No phone number found for '$phoneOrName'.", "CONTACT_NOT_FOUND")
            }
            val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(resolved))).apply {
                putExtra("sms_body", message)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
            jsonResult(true, "Prepared SMS message to $resolved in your Messages app.")
        } catch (e: Exception) {
            jsonResult(false, "SMS preparation failed: \${e.message}", "SMS_ERROR")
        }
    }

    @JavascriptInterface
    fun openWhatsApp(phoneOrQuery: String, message: String): String {
        return try {
            val resolved = resolvePhoneNumber(phoneOrQuery)
            val cleanPhone = resolved.replace(Regex("^\\\\+"), "")
            val uri = if (cleanPhone.isNotEmpty()) {
                Uri.parse("https://wa.me/$cleanPhone?text=" + Uri.encode(message))
            } else {
                Uri.parse("whatsapp://send?text=" + Uri.encode(message))
            }
            val intent = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            jsonResult(true, if (cleanPhone.isNotEmpty()) "Opened WhatsApp conversation for $phoneOrQuery." else "Opened WhatsApp message composer.")
        } catch (e: Exception) {
            jsonResult(false, "WhatsApp is not installed or could not be opened: \${e.message}", "WHATSAPP_ERROR")
        }
    }

    @JavascriptInterface
    fun openContactDetails(query: String): String {
        val hasPerm = ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasPerm) {
            activity.runOnUiThread { onRequestPermissions() }
            return jsonResult(false, "Contacts permission is required to open contact details.", "PERMISSION_DENIED")
        }
        return try {
            var contactUri: Uri? = null
            var displayName = query.trim()
            activity.contentResolver.query(
                ContactsContract.Contacts.CONTENT_URI,
                arrayOf(
                    ContactsContract.Contacts._ID,
                    ContactsContract.Contacts.LOOKUP_KEY,
                    ContactsContract.Contacts.DISPLAY_NAME
                ),
                "\${ContactsContract.Contacts.DISPLAY_NAME} LIKE ?",
                arrayOf("%\${query.trim()}%"),
                "\${ContactsContract.Contacts.DISPLAY_NAME} ASC"
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val id = cursor.getLong(0)
                    val lookupKey = cursor.getString(1)
                    displayName = cursor.getString(2) ?: displayName
                    contactUri = ContactsContract.Contacts.getLookupUri(id, lookupKey)
                }
            }
            if (contactUri == null) {
                return jsonResult(false, "No contact found matching '$query'.", "CONTACT_NOT_FOUND")
            }
            val intent = Intent(Intent.ACTION_VIEW, contactUri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            jsonResult(true, "Opened contact details for $displayName.")
        } catch (e: Exception) {
            jsonResult(false, "Could not open contact details: \${e.message}", "CONTACTS_ERROR")
        }
    }

    @JavascriptInterface
    fun draftEmail(to: String, subject: String, body: String): String {
        return try {
            val uri = Uri.parse("mailto:" + Uri.encode(to.trim()))
            val intent = Intent(Intent.ACTION_SENDTO, uri).apply {
                if (subject.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, subject)
                if (body.isNotBlank()) putExtra(Intent.EXTRA_TEXT, body)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
            jsonResult(true, if (to.isNotBlank()) "Opened email draft to $to." else "Opened email composer.")
        } catch (e: Exception) {
            jsonResult(false, "No email app available to compose draft: \${e.message}", "EMAIL_ERROR")
        }
    }

    @JavascriptInterface
    fun shareContent(title: String, text: String): String {
        return try {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, title)
                putExtra(Intent.EXTRA_TEXT, text)
            }
            val chooser = Intent.createChooser(sendIntent, title).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(chooser)
            jsonResult(true, "Opened Android share sheet.")
        } catch (e: Exception) {
            jsonResult(false, "Share failed: \${e.message}", "SHARE_ERROR")
        }
    }

    @JavascriptInterface
    fun createCalendarEvent(title: String, description: String, startMs: Long, endMs: Long): String {
        return try {
            val intent = Intent(Intent.ACTION_INSERT).apply {
                data = CalendarContract.Events.CONTENT_URI
                putExtra(CalendarContract.Events.TITLE, title)
                if (description.isNotBlank()) putExtra(CalendarContract.Events.DESCRIPTION, description)
                putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, startMs)
                putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endMs)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
            jsonResult(true, "Opened Calendar to create event '$title'.")
        } catch (e: Exception) {
            jsonResult(false, "No calendar app available: \${e.message}", "CALENDAR_ERROR")
        }
    }

    @JavascriptInterface
    fun setAlarm(hour: Int, minute: Int, label: String): String {
        return try {
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour)
                putExtra(AlarmClock.EXTRA_MINUTES, minute)
                putExtra(AlarmClock.EXTRA_MESSAGE, label)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
            jsonResult(true, "Alarm scheduled for $hour:\${minute.toString().padStart(2, '0')}.")
        } catch (e: Exception) {
            jsonResult(false, "Could not set alarm: \${e.message}", "ALARM_ERROR")
        }
    }

    @JavascriptInterface
    fun triggerPowerMenu(): String {
        val service = JarvisAccessibilityService.instance
        if (service == null) {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            return jsonResult(
                false,
                "J.A.R.V.I.S. Accessibility Service is not enabled yet. Opened Android Accessibility Settings so you can enable it for the power menu.",
                "PERMISSION_DENIED"
            )
        }
        val triggered = service.openPowerMenu()
        return if (triggered) {
            jsonResult(true, "Opened Android system power menu.")
        } else {
            jsonResult(false, "Android declined to open the power menu on this device.", "ACTION_FAILED")
        }
    }

    @JavascriptInterface
    fun lockDevice(): String {
        val service = JarvisAccessibilityService.instance
        if (service == null) {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            return jsonResult(
                false,
                "J.A.R.V.I.S. Accessibility Service is required to lock the screen. Opened Android Accessibility Settings.",
                "PERMISSION_DENIED"
            )
        }
        val locked = service.lockScreen()
        return if (locked) {
            jsonResult(true, "Device screen locked.")
        } else {
            jsonResult(false, "Android Accessibility lock action returned false on this device.", "ACTION_FAILED")
        }
    }

    fun onActivityResume() {
        Thread {
            try {
                appLauncher.buildInstalledAppIndex(forceRefresh = false)
            } catch (_: Exception) {}
        }.start()
    }

    fun onActivityStop() {
        activity.runOnUiThread {
            val wasActive = isListeningActive
            manualStopRequested = true
            isListeningActive = false
            activeRecognitionSessionId++
            releaseSpeechRecognizerInternal()
            if (wasActive) {
                emitJs("stt:cancelled", JSONObject())
            }
        }
    }

    fun destroy() {
        try {
            cameraManager.unregisterTorchCallback(torchCallback)
        } catch (_: Exception) {}
        cancelSpeechTimeout()
        isListeningActive = false
        releaseSpeechRecognizerInternal()
        tts?.stop()
        tts?.shutdown()
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/modules/PermissionManager.kt",
      language: "kotlin",
      description: "Inspects real Android 13 runtime and special permission states cleanly without bypassing security.",
      content: `package com.jarvis.os.modules

import android.Manifest
import android.app.Activity
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.jarvis.os.service.JarvisAccessibilityService
import com.jarvis.os.service.JarvisNotificationService
import org.json.JSONObject

class PermissionManager(private val activity: Activity) {

    fun getPermissionStatusJson(): String {
        val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val mediaGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED
        } else {
            ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        }
        val postNotifGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        } else true

        return JSONObject().apply {
            put("microphone", ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
            put("camera", ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
            put("contacts", ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED)
            put("callPhone", ContextCompat.checkSelfPermission(activity, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED)
            put("notifications", postNotifGranted)
            put("mediaAccess", mediaGranted)
            put("writeSettings", Settings.System.canWrite(activity))
            put("dndPolicy", nm.isNotificationPolicyAccessGranted)
            put("notificationListener", JarvisNotificationService.connected)
            put("accessibility", JarvisAccessibilityService.instance != null)
        }.toString()
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/modules/AppLauncher.kt",
      language: "kotlin",
      description: "Indexes installed launchable Android apps via PackageManager, matches aliases, and handles deep links and explicit Play Store queries.",
      content: `package com.jarvis.os.modules

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

class AppLauncher(private val activity: Activity) {

    data class IndexedApp(
        val label: String,
        val normalizedLabel: String,
        val packageName: String,
        val activityName: String
    )

    @Volatile
    private var appIndexCache: List<IndexedApp> = emptyList()

    private fun mapResultStatus(ok: Boolean, errorCode: String?): String {
        if (ok) return "success"
        return when (errorCode) {
            "PERMISSION_DENIED" -> "permission_required"
            "APP_NOT_FOUND" -> "application_not_found"
            "UNSUPPORTED", "RESTRICTED" -> "unsupported"
            else -> "failed"
        }
    }

    private fun jsonResult(
        ok: Boolean,
        message: String,
        errorCode: String? = null,
        extra: Map<String, Any?> = emptyMap()
    ): String {
        val obj = JSONObject()
        obj.put("ok", ok)
        obj.put("resultStatus", mapResultStatus(ok, errorCode))
        obj.put("message", message)
        if (errorCode != null) obj.put("errorCode", errorCode)
        for ((k, v) in extra) obj.put(k, v)
        return obj.toString()
    }

    private fun normalizeAppKey(input: String): String {
        return input
            .lowercase(Locale.US)
            .replace(Regex("[^a-z0-9\\\\s]"), " ")
            .replace(Regex("\\\\s+"), " ")
            .trim()
    }

    fun buildInstalledAppIndex(forceRefresh: Boolean = false): List<IndexedApp> {
        val current = appIndexCache
        if (!forceRefresh && current.isNotEmpty()) return current

        val pm = activity.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(mainIntent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong()))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(mainIntent, PackageManager.MATCH_ALL)
        }
        val seen = HashSet<String>()
        val built = ArrayList<IndexedApp>(resolved.size)

        for (ri in resolved) {
            val actInfo = ri.activityInfo ?: continue
            val pkg = actInfo.packageName ?: continue
            val actName = actInfo.name ?: continue
            if (pkg == activity.packageName) continue
            val key = "$pkg/$actName"
            if (!seen.add(key)) continue
            val label = ri.loadLabel(pm)?.toString()?.trim().orEmpty()
            val finalLabel = if (label.isNotEmpty()) label else pkg
            built.add(
                IndexedApp(
                    label = finalLabel,
                    normalizedLabel = normalizeAppKey(finalLabel),
                    packageName = pkg,
                    activityName = actName
                )
            )
        }

        val fallbackApps = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getInstalledApplications(PackageManager.ApplicationInfoFlags.of(PackageManager.GET_META_DATA.toLong()))
        } else {
            @Suppress("DEPRECATION")
            pm.getInstalledApplications(PackageManager.GET_META_DATA)
        }
        for (appInfo in fallbackApps) {
            val pkg = appInfo.packageName
            if (pkg == activity.packageName) continue
            if (built.any { it.packageName == pkg }) continue
            val launch = pm.getLaunchIntentForPackage(pkg) ?: continue
            val actName = launch.component?.className ?: ""
            val label = pm.getApplicationLabel(appInfo)?.toString()?.trim().orEmpty()
            val finalLabel = if (label.isNotEmpty()) label else pkg
            built.add(
                IndexedApp(
                    label = finalLabel,
                    normalizedLabel = normalizeAppKey(finalLabel),
                    packageName = pkg,
                    activityName = actName
                )
            )
        }

        val sorted = built.sortedBy { it.label.lowercase(Locale.US) }
        appIndexCache = sorted
        return sorted
    }

    fun refreshAppIndex(): String {
        return try {
            val apps = buildInstalledAppIndex(forceRefresh = true)
            jsonResult(true, "Indexed \${apps.size} launchable apps.", null, mapOf("count" to apps.size))
        } catch (e: Exception) {
            jsonResult(false, "App index refresh failed: \${e.message}", "INDEX_ERROR")
        }
    }

    fun listInstalledApps(): String {
        val apps = buildInstalledAppIndex(forceRefresh = false)
        val arr = JSONArray()
        for (app in apps.take(250)) {
            arr.put(JSONObject().apply {
                put("name", app.label)
                put("packageName", app.packageName)
                put("activityName", app.activityName)
            })
        }
        return arr.toString()
    }

    private fun launchIndexedApp(app: IndexedApp): String {
        val pm = activity.packageManager
        val launchIntent = if (app.activityName.isNotBlank()) {
            Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_LAUNCHER)
                component = ComponentName(app.packageName, app.activityName)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
            }
        } else {
            pm.getLaunchIntentForPackage(app.packageName)?.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
            }
        }

        if (launchIntent == null) {
            return jsonResult(false, "\${app.label} is installed, but has no launchable activity.", "NOT_LAUNCHABLE")
        }

        return try {
            activity.startActivity(launchIntent)
            jsonResult(true, "Opening \${app.label}.", null, mapOf("appName" to app.label, "packageName" to app.packageName))
        } catch (e: SecurityException) {
            val fallback = pm.getLaunchIntentForPackage(app.packageName)?.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
            }
            if (fallback != null) {
                try {
                    activity.startActivity(fallback)
                    return jsonResult(true, "Opening \${app.label}.", null, mapOf("appName" to app.label, "packageName" to app.packageName))
                } catch (_: Exception) {}
            }
            jsonResult(false, "Android denied permission to launch \${app.label}: \${e.message}", "PERMISSION_DENIED")
        } catch (e: ActivityNotFoundException) {
            jsonResult(false, "\${app.label} could not be launched.", "NOT_LAUNCHABLE")
        } catch (e: Exception) {
            jsonResult(false, "Could not launch \${app.label}: \${e.message}", "LAUNCH_ERROR")
        }
    }

    private fun matchAppFromIndex(cleanQuery: String, index: List<IndexedApp>): IndexedApp? {
        val qLower = cleanQuery.lowercase(Locale.US)
        val qNorm = normalizeAppKey(cleanQuery)
        if (qNorm.isEmpty()) return null

        val aliasCandidates = mapOf(
            "youtube" to listOf("youtube", "com.google.android.youtube", "com.vanced.android.youtube"),
            "yt" to listOf("youtube", "com.google.android.youtube"),
            "chrome" to listOf("chrome", "google chrome", "com.android.chrome"),
            "browser" to listOf("chrome", "internet", "browser", "com.android.chrome", "com.heytap.browser", "com.coloros.browser"),
            "instagram" to listOf("instagram", "com.instagram.android"),
            "ig" to listOf("instagram", "com.instagram.android"),
            "insta" to listOf("instagram", "com.instagram.android"),
            "minecraft" to listOf("minecraft", "com.mojang.minecraftpe"),
            "mc" to listOf("minecraft", "com.mojang.minecraftpe"),
            "whatsapp" to listOf("whatsapp", "com.whatsapp", "com.whatsapp.w4b"),
            "wa" to listOf("whatsapp", "com.whatsapp"),
            "spotify" to listOf("spotify", "com.spotify.music"),
            "gallery" to listOf("photos", "gallery", "google photos", "com.coloros.gallery3d", "com.oplus.gallery", "com.oneplus.gallery", "com.realme.gallery", "com.oppo.gallery3d", "com.sec.android.gallery3d", "com.miui.gallery", "com.google.android.apps.photos"),
            "photos" to listOf("photos", "gallery", "google photos", "com.google.android.apps.photos", "com.coloros.gallery3d", "com.oplus.gallery", "com.oneplus.gallery"),
            "album" to listOf("photos", "gallery", "com.coloros.gallery3d", "com.oplus.gallery", "com.google.android.apps.photos"),
            "camera" to listOf("camera", "com.oplus.camera", "com.oppo.camera", "com.oneplus.camera", "com.android.camera", "com.android.camera2", "com.sec.android.app.camera", "com.google.android.GoogleCamera"),
            "calculator" to listOf("calculator", "com.coloros.calculator", "com.oneplus.calculator", "com.google.android.calculator", "com.android.calculator2"),
            "settings" to listOf("settings", "com.android.settings"),
            "gmail" to listOf("gmail", "com.google.android.gm"),
            "maps" to listOf("maps", "google maps", "com.google.android.apps.maps"),
            "google maps" to listOf("maps", "google maps", "com.google.android.apps.maps"),
            "files" to listOf("files", "my files", "file manager", "com.google.android.apps.nbu.files", "com.coloros.filemanager", "com.oplus.filemanager", "com.android.documentsui"),
            "messages" to listOf("messages", "com.google.android.apps.messaging", "com.android.mms"),
            "phone" to listOf("phone", "dialer", "com.google.android.dialer", "com.android.dialer"),
            "clock" to listOf("clock", "com.coloros.alarmclock", "com.google.android.deskclock", "com.android.deskclock"),
            "bgmi" to listOf("battlegrounds mobile india", "bgmi", "com.pubg.imobile"),
            "genshin" to listOf("genshin impact", "com.HoYoverse.GenshinImpact"),
            "genshin impact" to listOf("genshin impact", "com.HoYoverse.GenshinImpact"),
            "telegram" to listOf("telegram", "org.telegram.messenger"),
            "play store" to listOf("google play store", "play store", "com.android.vending")
        )

        val candidates = listOf(qNorm, qLower) + (aliasCandidates[qNorm] ?: emptyList())
        for (c in candidates) index.firstOrNull { it.packageName.equals(c, ignoreCase = true) }?.let { return it }
        for (c in candidates) {
            val cNorm = normalizeAppKey(c)
            index.firstOrNull { it.normalizedLabel == cNorm || it.label.equals(c, ignoreCase = true) }?.let { return it }
        }
        for (c in candidates) {
            val cNorm = normalizeAppKey(c)
            if (cNorm.length < 2) continue
            index.firstOrNull { it.normalizedLabel.startsWith("$cNorm ") || it.normalizedLabel == cNorm }?.let { return it }
        }
        for (c in candidates) {
            val cNorm = normalizeAppKey(c)
            if (cNorm.length < 2) continue
            index.firstOrNull { it.normalizedLabel.split(" ").contains(cNorm) || it.normalizedLabel.contains(cNorm) }?.let { return it }
        }
        return null
    }

    fun launchAppByNameOrPackage(query: String): String {
        return try {
            val cleanQuery = query
                .trim()
                .replace(Regex("^(?:can you|could you|please|open|launch|start|run|take me to|go to|i want to use|my|the|app|application)\\\\s+", RegexOption.IGNORE_CASE), "")
                .replace(Regex("^(?:my|the|app|application)\\\\s+", RegexOption.IGNORE_CASE), "")
                .replace(Regex("\\\\s+(?:app|application)$", RegexOption.IGNORE_CASE), "")
                .trimEnd('.', '!', '?')
                .trim()

            if (cleanQuery.isEmpty()) {
                return jsonResult(false, "Please tell me which app to open.", "INVALID_QUERY")
            }

            val lower = cleanQuery.lowercase(Locale.US)
            val pm = activity.packageManager

            if (lower == "settings" || lower == "android settings" || lower == "device settings") {
                activity.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return jsonResult(true, "Opening Settings.", null, mapOf("appName" to "Settings", "packageName" to "com.android.settings"))
            }

            var index = buildInstalledAppIndex(forceRefresh = false)
            var matched = matchAppFromIndex(cleanQuery, index)
            if (matched == null) {
                index = buildInstalledAppIndex(forceRefresh = true)
                matched = matchAppFromIndex(cleanQuery, index)
            }
            if (matched != null) return launchIndexedApp(matched)

            val fallbackIntent: Intent? = when (lower) {
                "camera" -> Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)
                "calculator" -> Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CALCULATOR)
                "contacts" -> Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CONTACTS)
                "messages", "sms" -> Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_MESSAGING)
                "gallery", "photos", "album" -> Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_GALLERY)
                "clock", "alarm", "alarms" -> Intent(AlarmClock.ACTION_SHOW_ALARMS)
                "phone", "dialer" -> Intent(Intent.ACTION_DIAL)
                else -> null
            }

            if (fallbackIntent != null) {
                fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (fallbackIntent.resolveActivity(pm) != null) {
                    activity.startActivity(fallbackIntent)
                    return jsonResult(true, "Opening $cleanQuery.", null, mapOf("appName" to cleanQuery))
                }
            }

            jsonResult(false, "$cleanQuery is not installed or has no launchable activity on this device.", "APP_NOT_FOUND")
        } catch (e: Exception) {
            jsonResult(false, "Could not open '$query': \${e.message}", "LAUNCH_ERROR")
        }
    }

    fun openDeepLink(rawUrl: String): String {
        return try {
            val trimmed = rawUrl.trim()
            val normalized = if (trimmed.contains("://")) trimmed else "https://$trimmed"
            val uri = Uri.parse(normalized)
            val scheme = (uri.scheme ?: "").lowercase(Locale.US)
            if (scheme !in listOf("https", "http", "mailto", "tel", "geo", "whatsapp", "spotify")) {
                return jsonResult(false, "Unsupported URL scheme: $scheme", "INVALID_URI")
            }
            val intent = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            jsonResult(true, "Opened \${uri.host ?: normalized}.")
        } catch (e: Exception) {
            jsonResult(false, "Could not open link '$rawUrl': \${e.message}", "DEEP_LINK_ERROR")
        }
    }

    fun openPlayStore(query: String): String {
        return try {
            val clean = query.trim()
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=" + Uri.encode(clean)))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            jsonResult(true, "Opening Google Play Store for $clean.")
        } catch (_: Exception) {
            try {
                val webUri = Uri.parse("https://play.google.com/store/search?q=" + Uri.encode(query.trim()) + "&c=apps")
                activity.startActivity(Intent(Intent.ACTION_VIEW, webUri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                jsonResult(true, "Opened Google Play Store search for $query.")
            } catch (err: Exception) {
                jsonResult(false, "Could not open Google Play Store: \${err.message}", "PLAY_STORE_ERROR")
            }
        }
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/modules/BrightnessController.kt",
      language: "kotlin",
      description: "Controls Android manual and adaptive system screen brightness safely via Settings.System.canWrite.",
      content: `package com.jarvis.os.modules

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import org.json.JSONObject

class BrightnessController(private val activity: Activity) {

    private fun jsonResult(
        ok: Boolean,
        message: String,
        errorCode: String? = null,
        extra: Map<String, Any?> = emptyMap()
    ): String {
        val obj = JSONObject()
        obj.put("ok", ok)
        obj.put("resultStatus", if (ok) "success" else if (errorCode == "PERMISSION_DENIED") "permission_required" else "failed")
        obj.put("message", message)
        if (errorCode != null) obj.put("errorCode", errorCode)
        for ((k, v) in extra) obj.put(k, v)
        return obj.toString()
    }

    private fun openWriteSettingsPermission(): String {
        val intent = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS).apply {
            data = Uri.parse("package:" + activity.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(intent)
        return jsonResult(
            false,
            "Modify System Settings permission is required to adjust screen brightness. Opened Android permission settings.",
            "PERMISSION_DENIED"
        )
    }

    fun setAutoBrightness(enabled: Boolean): String {
        return try {
            if (!Settings.System.canWrite(activity)) return openWriteSettingsPermission()
            val mode = if (enabled) Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
            else Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            Settings.System.putInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, mode)
            if (enabled) {
                activity.runOnUiThread {
                    val lp = activity.window.attributes
                    lp.screenBrightness = -1.0f
                    activity.window.attributes = lp
                }
            }
            jsonResult(
                true,
                if (enabled) "Automatic brightness enabled." else "Automatic brightness disabled.",
                null,
                mapOf("auto" to enabled)
            )
        } catch (e: Exception) {
            jsonResult(false, "Auto-brightness change failed: \${e.message}", "BRIGHTNESS_ERROR")
        }
    }

    fun getBrightnessState(): String {
        return try {
            val canWrite = Settings.System.canWrite(activity)
            val mode = Settings.System.getInt(
                activity.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS_MODE,
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            )
            val raw = Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128)
            val pct = Math.round((raw / 255.0) * 100.0).toInt().coerceIn(1, 100)
            jsonResult(
                true,
                "Brightness is at $pct%.",
                null,
                mapOf(
                    "percent" to pct,
                    "auto" to (mode == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC),
                    "canWrite" to canWrite
                )
            )
        } catch (e: Exception) {
            jsonResult(false, "Could not read brightness: \${e.message}", "BRIGHTNESS_ERROR")
        }
    }

    fun setBrightness(percent: Int): String {
        return try {
            if (!Settings.System.canWrite(activity)) return openWriteSettingsPermission()
            val clamped = percent.coerceIn(5, 100)
            val value = Math.round((clamped / 100.0) * 255.0).toInt().coerceIn(10, 255)
            Settings.System.putInt(
                activity.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS_MODE,
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            )
            Settings.System.putInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, value)
            activity.runOnUiThread {
                val lp = activity.window.attributes
                lp.screenBrightness = (clamped / 100.0f).coerceIn(0.05f, 1.0f)
                activity.window.attributes = lp
            }
            val actualRaw = Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, value)
            val actualPct = Math.round((actualRaw / 255.0) * 100.0).toInt().coerceIn(5, 100)
            jsonResult(true, "Brightness set to $actualPct%.", null, mapOf("percent" to actualPct, "auto" to false))
        } catch (e: Exception) {
            jsonResult(false, "Brightness change failed: \${e.message}", "BRIGHTNESS_ERROR")
        }
    }

    fun adjustBrightness(deltaPercent: Int): String {
        return try {
            if (!Settings.System.canWrite(activity)) return openWriteSettingsPermission()
            val curRaw = Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128)
            val curPct = Math.round((curRaw / 255.0) * 100.0).toInt().coerceIn(5, 100)
            setBrightness((curPct + deltaPercent).coerceIn(5, 100))
        } catch (e: Exception) {
            jsonResult(false, "Brightness adjustment failed: \${e.message}", "BRIGHTNESS_ERROR")
        }
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/modules/MediaController.kt",
      language: "kotlin",
      description: "Dispatches standard Android AudioManager media key events for play, pause, next, previous, and stop.",
      content: `package com.jarvis.os.modules

import android.app.Activity
import android.content.Context
import android.media.AudioManager
import android.os.SystemClock
import android.view.KeyEvent
import org.json.JSONObject
import java.util.Locale

class MediaController(private val activity: Activity) {

    fun dispatchMediaAction(action: String): String {
        val keyCode = when (action.lowercase(Locale.US).trim()) {
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "play", "resume" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "next", "skip" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous", "prev", "rewind" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            "stop" -> KeyEvent.KEYCODE_MEDIA_STOP
            else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
        }

        return try {
            val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val now = SystemClock.uptimeMillis()
            am.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0))
            am.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0))
            JSONObject()
                .put("ok", true)
                .put("resultStatus", "success")
                .put("message", "Sent media '\${action.lowercase(Locale.US)}' command.")
                .toString()
        } catch (e: Exception) {
            JSONObject()
                .put("ok", false)
                .put("resultStatus", "failed")
                .put("errorCode", "MEDIA_ERROR")
                .put("message", "Media control failed: \${e.message}")
                .toString()
        }
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/modules/FileManager.kt",
      language: "kotlin",
      description: "Queries MediaStore documents within Android scoped storage permissions and opens Storage Access Framework document picker.",
      content: `package com.jarvis.os.modules

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

class FileManager(
    private val activity: Activity,
    private val onRequestDocumentPicker: (String) -> Unit
) {

    fun openDocumentPicker(mimeType: String): String {
        activity.runOnUiThread {
            onRequestDocumentPicker(mimeType.ifBlank { "*/*" })
        }
        return JSONObject()
            .put("ok", true)
            .put("resultStatus", "success")
            .put("message", "Opened Android document picker.")
            .toString()
    }

    fun listAccessibleFiles(query: String): String {
        val hasPerm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED
        } else {
            ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        }

        if (!hasPerm) {
            return JSONObject()
                .put("ok", false)
                .put("resultStatus", "permission_required")
                .put("errorCode", "PERMISSION_DENIED")
                .put("message", "Media storage permission is not granted. Use 'Open a file' to pick any document directly without broad storage permissions.")
                .put("files", JSONArray())
                .toString()
        }

        return try {
            val arr = JSONArray()
            val cleanQ = query.trim()
            val selection = if (cleanQ.isNotEmpty()) "\${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?" else null
            val args = if (cleanQ.isNotEmpty()) arrayOf("%$cleanQ%") else null

            activity.contentResolver.query(
                MediaStore.Files.getContentUri("external"),
                arrayOf(
                    MediaStore.MediaColumns.DISPLAY_NAME,
                    MediaStore.MediaColumns.MIME_TYPE,
                    MediaStore.MediaColumns.SIZE
                ),
                selection,
                args,
                "\${MediaStore.MediaColumns.DATE_MODIFIED} DESC"
            )?.use { cursor ->
                val nameIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME)
                val mimeIdx = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE)
                val sizeIdx = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE)
                while (cursor.moveToNext() && arr.length() < 15) {
                    val name = if (nameIdx >= 0) cursor.getString(nameIdx) ?: continue else continue
                    val mime = if (mimeIdx >= 0) cursor.getString(mimeIdx) ?: "" else ""
                    val size = if (sizeIdx >= 0) cursor.getLong(sizeIdx) else 0L
                    arr.put(JSONObject().apply {
                        put("name", name)
                        put("mimeType", mime)
                        put("sizeBytes", size)
                    })
                }
            }

            val msg = if (arr.length() == 0) {
                if (cleanQ.isNotEmpty()) "No accessible files matched '$cleanQ'." else "No accessible MediaStore files found. Use 'Open a file' for documents."
            } else {
                "Found \${arr.length()} accessible file(s)."
            }

            JSONObject()
                .put("ok", true)
                .put("resultStatus", "success")
                .put("message", msg)
                .put("files", arr)
                .toString()
        } catch (e: Exception) {
            JSONObject()
                .put("ok", false)
                .put("resultStatus", "failed")
                .put("errorCode", "FILE_ERROR")
                .put("message", "Could not list accessible files: \${e.message}")
                .toString()
        }
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/modules/ReminderNotificationManager.kt",
      language: "kotlin",
      description: "Posts local notifications on Android 13+ with POST_NOTIFICATIONS runtime check and schedules alarms/reminders cleanly.",
      content: `package com.jarvis.os.modules

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.jarvis.os.service.JarvisReminderReceiver
import org.json.JSONObject

class ReminderNotificationManager(private val activity: Activity) {

    private fun ensureChannel(nm: NotificationManager) {
        val channel = NotificationChannel(
            "jarvis_reminders",
            "J.A.R.V.I.S. Reminders & Alerts",
            NotificationManager.IMPORTANCE_HIGH
        )
        nm.createNotificationChannel(channel)
    }

    private fun hasPostNotificationPerm(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else true
    }

    fun postLocalNotification(title: String, body: String): String {
        if (!hasPostNotificationPerm()) {
            return JSONObject()
                .put("ok", false)
                .put("resultStatus", "permission_required")
                .put("errorCode", "PERMISSION_DENIED")
                .put("message", "POST_NOTIFICATIONS permission is required on Android 13+.")
                .toString()
        }
        val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ensureChannel(nm)
        val notification = NotificationCompat.Builder(activity, "jarvis_reminders")
            .setContentTitle(title.ifBlank { "J.A.R.V.I.S." })
            .setContentText(body)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setAutoCancel(true)
            .build()
        nm.notify((System.currentTimeMillis() % 100000).toInt(), notification)
        return JSONObject()
            .put("ok", true)
            .put("resultStatus", "success")
            .put("message", "Posted notification: $title.")
            .toString()
    }

    fun scheduleReminderNotification(title: String, body: String, delaySeconds: Int): String {
        if (!hasPostNotificationPerm()) {
            return JSONObject()
                .put("ok", false)
                .put("resultStatus", "permission_required")
                .put("errorCode", "PERMISSION_DENIED")
                .put("message", "POST_NOTIFICATIONS permission is required to schedule reminder notifications.")
                .toString()
        }
        val am = activity.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(activity, JarvisReminderReceiver::class.java).apply {
            putExtra("title", title)
            putExtra("body", body)
        }
        val reqCode = (System.currentTimeMillis() % 100000).toInt()
        val pending = PendingIntent.getBroadcast(
            activity,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val triggerAt = System.currentTimeMillis() + (delaySeconds.coerceAtLeast(1) * 1000L)
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
        return JSONObject()
            .put("ok", true)
            .put("resultStatus", "success")
            .put("message", "Scheduled reminder notification '$title' in \${delaySeconds}s.")
            .toString()
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/service/JarvisReminderReceiver.kt",
      language: "kotlin",
      description: "BroadcastReceiver delivering scheduled J.A.R.V.I.S. reminder notifications safely.",
      content: `package com.jarvis.os.service

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat

class JarvisReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra("title") ?: "J.A.R.V.I.S. Reminder"
        val body = intent.getStringExtra("body") ?: ""
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            "jarvis_reminders",
            "J.A.R.V.I.S. Reminders & Alerts",
            NotificationManager.IMPORTANCE_HIGH
        )
        nm.createNotificationChannel(channel)
        val notification = NotificationCompat.Builder(context, "jarvis_reminders")
            .setContentTitle(title)
            .setContentText(body)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setAutoCancel(true)
            .build()
        nm.notify((System.currentTimeMillis() % 100000).toInt(), notification)
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/service/JarvisNotificationService.kt",
      language: "kotlin",
      description: "NotificationListenerService allowing J.A.R.V.I.S. to read permitted device notifications.",
      content: `package com.jarvis.os.service

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

class JarvisNotificationService : NotificationListenerService() {
    companion object {
        private val recent = mutableListOf<JSONObject>()
        var connected = false

        fun getNotificationsJson(): String {
            if (!connected) {
                return JSONObject().put("permitted", false).put("items", JSONArray()).toString()
            }
            val arr = JSONArray()
            recent.take(15).forEach { arr.put(it) }
            return JSONObject().put("permitted", true).put("items", arr).toString()
        }
    }

    override fun onListenerConnected() {
        connected = true
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return
        val extras = sbn.notification.extras
        val title = extras.getCharSequence("android.title")?.toString() ?: ""
        val text = extras.getCharSequence("android.text")?.toString() ?: ""
        if (title.isBlank() && text.isBlank()) return
        recent.add(0, JSONObject().apply {
            put("app", sbn.packageName)
            put("title", title)
            put("text", text)
        })
        if (recent.size > 30) recent.removeAt(recent.lastIndex)
    }

    override fun onListenerDisconnected() {
        connected = false
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/service/JarvisVoiceService.kt",
      language: "kotlin",
      description: "Foreground microphone service for 'Hey JARVIS' wake-word detection on Android 13.",
      content: `package com.jarvis.os.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.IBinder
import androidx.core.app.NotificationCompat

class JarvisVoiceService : Service() {
    override fun onCreate() {
        super.onCreate()
        val channel = NotificationChannel(
            "jarvis_voice_channel",
            "J.A.R.V.I.S. Voice Service",
            NotificationManager.IMPORTANCE_LOW
        )
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val notification: Notification = NotificationCompat.Builder(this, "jarvis_voice_channel")
            .setContentTitle("J.A.R.V.I.S. Ready")
            .setContentText("Microphone service active when listening")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .build()
        startForeground(1001, notification)
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/service/JarvisAccessibilityService.kt",
      language: "kotlin",
      description: "Accessibility Service for official Android power menu and lock screen invocation.",
      content: `package com.jarvis.os.service

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

class JarvisAccessibilityService : AccessibilityService() {
    companion object {
        var instance: JarvisAccessibilityService? = null
    }
    override fun onServiceConnected() { instance = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() {}
    fun openPowerMenu(): Boolean = performGlobalAction(GLOBAL_ACTION_POWER_DIALOG)
    fun lockScreen(): Boolean = performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }
}
`,
    },
    {
      path: "app/src/main/java/com/jarvis/os/vision/ScreenCaptureService.kt",
      language: "kotlin",
      description: "MediaProjection foreground service returning frame + ML Kit OCR directly to WebView conversation.",
      content: `package com.jarvis.os.vision

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.media.projection.MediaProjectionManager
import android.os.IBinder
import android.util.Base64
import androidx.core.app.NotificationCompat
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.ByteArrayOutputStream

class ScreenCaptureService : Service() {
    companion object {
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val channel = NotificationChannel(
            "jarvis_vision_channel",
            "J.A.R.V.I.S. Screen Vision",
            NotificationManager.IMPORTANCE_LOW
        )
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val notification = NotificationCompat.Builder(this, "jarvis_vision_channel")
            .setContentTitle("J.A.R.V.I.S. Screen Vision")
            .setContentText("Analyzing screen with user permission")
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .build()
        startForeground(1002, notification)

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED) ?: Activity.RESULT_CANCELED
        @Suppress("DEPRECATION")
        val resultData = intent?.getParcelableExtra<Intent>(EXTRA_RESULT_DATA)
        if (resultCode == Activity.RESULT_OK && resultData != null) {
            captureOnce(resultCode, resultData)
        } else {
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun captureOnce(resultCode: Int, data: Intent) {
        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val projection = mgr.getMediaProjection(resultCode, data) ?: return
        val metrics = resources.displayMetrics
        val reader = ImageReader.newInstance(metrics.widthPixels, metrics.heightPixels, PixelFormat.RGBA_8888, 2)
        val vDisplay = projection.createVirtualDisplay(
            "JarvisScreenVision",
            metrics.widthPixels,
            metrics.heightPixels,
            metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            null,
            null
        )

        reader.setOnImageAvailableListener({ r ->
            val image = r.acquireLatestImage() ?: return@setOnImageAvailableListener
            val plane = image.planes[0]
            val rowPadding = plane.rowStride - plane.pixelStride * metrics.widthPixels
            val bitmap = Bitmap.createBitmap(
                metrics.widthPixels + rowPadding / plane.pixelStride,
                metrics.heightPixels,
                Bitmap.Config.ARGB_8888
            )
            bitmap.copyPixelsFromBuffer(plane.buffer)
            image.close()

            val scaled = Bitmap.createScaledBitmap(bitmap, 720, (720f * bitmap.height / bitmap.width).toInt(), true)
            val baos = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 80, baos)
            val base64Img = "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)

            val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
            recognizer.process(InputImage.fromBitmap(bitmap, 0))
                .addOnSuccessListener { visionText ->
                    sendBroadcast(Intent("com.jarvis.os.SCREEN_OCR_RESULT").apply {
                        putExtra("ocrText", visionText.text)
                        putExtra("imageBase64", base64Img)
                    })
                }
                .addOnCompleteListener {
                    vDisplay.release()
                    projection.stop()
                    stopSelf()
                }
        }, null)
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
`,
    },
    {
      path: ".github/workflows/build-apk.yml",
      language: "yaml",
      description: "GitHub Actions workflow to compile an installable Android APK without a PC.",
      content: `name: Build J.A.R.V.I.S. Android APK

on:
  push:
    branches: [ main ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          java-version: '17'
          distribution: 'temurin'
      - name: Setup Android SDK
        uses: android-actions/setup-android@v3
      - name: Setup Gradle
        uses: gradle/actions/setup-gradle@v4
      - name: Build Debug APK
        run: gradle assembleDebug --no-daemon
      - name: Upload JARVIS APK
        uses: actions/upload-artifact@v4
        with:
          name: jarvis-android-apk
          path: app/build/outputs/apk/debug/*.apk
`,
    },
  ];
}
