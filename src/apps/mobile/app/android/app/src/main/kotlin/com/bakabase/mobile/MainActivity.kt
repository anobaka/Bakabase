package com.bakabase.mobile

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Rational
import android.view.KeyEvent
import android.view.WindowManager
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.io.File
import kotlin.math.roundToInt

class MainActivity : FlutterActivity() {
    companion object {
        private const val REQ_STORAGE_PERMISSION = 4101
        private const val REQ_NOTIFICATION_PERMISSION = 4102
        private const val REQ_DEVICE_CREDENTIAL = 4103
    }

    private var pendingStoragePermissionResult: MethodChannel.Result? = null
    private var pendingDeviceAuthResult: MethodChannel.Result? = null
    private var pendingSharedText: String? = null
    private var shareEventSink: EventChannel.EventSink? = null
    private var volumeKeyEventSink: EventChannel.EventSink? = null
    private var pipEventSink: EventChannel.EventSink? = null
    private var volumeKeyPagingEnabled = false
    private var audioSessionChannel: MethodChannel? = null
    private var peerServiceChannel: MethodChannel? = null
    private var askedNotificationPermission = false
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        captureShareIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureShareIntent(intent)
    }

    override fun onDestroy() {
        BakabaseAudioService.onMediaCommand = null
        BakabasePeerService.onStopRequested = null
        super.onDestroy()
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        mainHandler.post {
            pipEventSink?.success(isInPictureInPictureMode)
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_DEVICE_CREDENTIAL) {
            pendingDeviceAuthResult?.success(resultCode == Activity.RESULT_OK)
            pendingDeviceAuthResult = null
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (volumeKeyPagingEnabled) {
            if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
                volumeKeyEventSink?.success("up")
                return true
            }
            if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
                volumeKeyEventSink?.success("down")
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger

        // Existing device ABI channel preserved for backwards compatibility.
        MethodChannel(messenger, "com.bakabase.mobile/device_info")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "supportedAbis" -> result.success(Build.SUPPORTED_ABIS.toList())
                    else -> result.notImplemented()
                }
            }

        // Unified mobile platform bridge: wakelock, brightness/volume, storage
        // permissions, share sheet initial payload, and in-app APK installer.
        MethodChannel(messenger, "com.bakabase.mobile/platform")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "setWakelock" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        runOnUiThread {
                            if (enabled) {
                                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            } else {
                                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            }
                            result.success(null)
                        }
                    }

                    "getBrightness" -> {
                        val attrs = window.attributes
                        val current = if (attrs.screenBrightness >= 0f) {
                            attrs.screenBrightness.toDouble()
                        } else {
                            try {
                                val sys = Settings.System.getInt(
                                    contentResolver,
                                    Settings.System.SCREEN_BRIGHTNESS
                                )
                                (sys / 255.0).coerceIn(0.0, 1.0)
                            } catch (_: Throwable) {
                                0.5
                            }
                        }
                        result.success(current.coerceIn(0.0, 1.0))
                    }

                    "setBrightness" -> {
                        val value = (call.argument<Double>("value") ?: 0.5).coerceIn(0.01, 1.0)
                        runOnUiThread {
                            val attrs = window.attributes
                            attrs.screenBrightness = value.toFloat()
                            window.attributes = attrs
                            result.success(null)
                        }
                    }

                    "resetBrightness" -> {
                        runOnUiThread {
                            val attrs = window.attributes
                            attrs.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                            window.attributes = attrs
                            result.success(null)
                        }
                    }

                    "getVolume" -> {
                        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
                        val cur = am.getStreamVolume(AudioManager.STREAM_MUSIC)
                        result.success((cur.toDouble() / max.toDouble()).coerceIn(0.0, 1.0))
                    }

                    "setVolume" -> {
                        val value = (call.argument<Double>("value") ?: 0.5).coerceIn(0.0, 1.0)
                        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
                        val target = (value * max).roundToInt().coerceIn(0, max)
                        am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
                        result.success(null)
                    }

                    "checkStoragePermission" -> {
                        result.success(checkStoragePermissionStatus())
                    }

                    "requestStoragePermission" -> {
                        handleRequestStoragePermission(result)
                    }

                    "openAllFilesAccessSettings" -> {
                        openAllFilesAccessSettings()
                        result.success(null)
                    }

                    "getInitialSharedText" -> {
                        val text = pendingSharedText
                        pendingSharedText = null
                        result.success(text)
                    }

                    "canInstallPackages" -> {
                        val allowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            packageManager.canRequestPackageInstalls()
                        } else {
                            true
                        }
                        result.success(allowed)
                    }

                    "openInstallPermissionSettings" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            val intent = Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:$packageName")
                            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            try {
                                startActivity(intent)
                            } catch (_: Throwable) {
                                openAppDetailsSettings()
                            }
                        }
                        result.success(null)
                    }

                    "installApk" -> {
                        val filePath = call.argument<String>("filePath")
                        if (filePath.isNullOrBlank()) {
                            result.success(false)
                            return@setMethodCallHandler
                        }
                        result.success(launchApkInstaller(filePath))
                    }

                    "setVolumeKeyPaging" -> {
                        volumeKeyPagingEnabled = call.argument<Boolean>("enabled") ?: false
                        result.success(null)
                    }

                    "enterPipMode" -> {
                        val w = (call.argument<Number>("aspectWidth")?.toInt() ?: 16).coerceIn(1, 100)
                        val h = (call.argument<Number>("aspectHeight")?.toInt() ?: 9).coerceIn(1, 100)
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                            packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
                        ) {
                            runOnUiThread {
                                try {
                                    val params = PictureInPictureParams.Builder()
                                        .setAspectRatio(Rational(w, h))
                                        .build()
                                    val entered = enterPictureInPictureMode(params)
                                    result.success(entered)
                                } catch (_: Throwable) {
                                    result.success(false)
                                }
                            }
                        } else {
                            result.success(false)
                        }
                    }

                    "setSecureScreen" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        runOnUiThread {
                            if (enabled) {
                                window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                            } else {
                                window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                            }
                            result.success(null)
                        }
                    }

                    "canAuthenticateDeviceCredential" -> {
                        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
                        result.success(km?.isDeviceSecure == true)
                    }

                    "authenticateDeviceCredential" -> {
                        val title = call.argument<String>("title") ?: "Bakabase"
                        val description = call.argument<String>("description") ?: ""
                        launchDeviceCredentialAuth(title, description, result)
                    }

                    else -> result.notImplemented()
                }
            }

        EventChannel(messenger, "com.bakabase.mobile/share_events")
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    shareEventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    shareEventSink = null
                }
            })

        EventChannel(messenger, "com.bakabase.mobile/volume_keys")
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    volumeKeyEventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    volumeKeyEventSink = null
                }
            })

        EventChannel(messenger, "com.bakabase.mobile/pip_events")
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    pipEventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    pipEventSink = null
                }
            })

        val peerChannel = MethodChannel(messenger, "com.bakabase.mobile/peer_service")
        peerServiceChannel = peerChannel
        BakabasePeerService.onStopRequested = {
            mainHandler.post {
                peerServiceChannel?.invokeMethod("onStopRequested", null)
            }
        }
        peerChannel.setMethodCallHandler { call, result ->
            when (call.method) {
                "start" -> {
                    ensureNotificationPermissionRequested()
                    val intent = Intent(this, BakabasePeerService::class.java).apply {
                        action = BakabasePeerService.ACTION_START
                        putExtra(
                            BakabasePeerService.EXTRA_DEVICE_NAME,
                            call.argument<String>("deviceName") ?: "Bakabase Mobile"
                        )
                        putExtra(
                            BakabasePeerService.EXTRA_URL,
                            call.argument<String>("url") ?: ""
                        )
                    }
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(intent)
                        } else {
                            startService(intent)
                        }
                    } catch (_: Throwable) {
                        // Best-effort.
                    }
                    result.success(null)
                }

                "stop" -> {
                    val intent = Intent(this, BakabasePeerService::class.java).apply {
                        action = BakabasePeerService.ACTION_STOP_SERVICE
                    }
                    try {
                        stopService(intent)
                    } catch (_: Throwable) {}
                    result.success(null)
                }

                else -> result.notImplemented()
            }
        }

        val audioChannel = MethodChannel(messenger, "com.bakabase.mobile/audio_session")
        audioSessionChannel = audioChannel
        BakabaseAudioService.onMediaCommand = { action, positionMs ->
            mainHandler.post {
                val payload = mutableMapOf<String, Any>("action" to action)
                if (positionMs != null) {
                    payload["positionMs"] = positionMs
                }
                audioSessionChannel?.invokeMethod("onAction", payload)
            }
        }
        audioChannel.setMethodCallHandler { call, result ->
            when (call.method) {
                "startOrUpdate" -> {
                    ensureNotificationPermissionRequested()
                    val intent = Intent(this, BakabaseAudioService::class.java).apply {
                        action = BakabaseAudioService.ACTION_UPDATE
                        putExtra(
                            BakabaseAudioService.EXTRA_TITLE,
                            call.argument<String>("title") ?: "Bakabase"
                        )
                        putExtra(
                            BakabaseAudioService.EXTRA_SUBTITLE,
                            call.argument<String>("subtitle") ?: ""
                        )
                        putExtra(
                            BakabaseAudioService.EXTRA_PLAYING,
                            call.argument<Boolean>("playing") ?: false
                        )
                        putExtra(
                            BakabaseAudioService.EXTRA_POSITION_MS,
                            (call.argument<Number>("positionMs")?.toLong() ?: 0L)
                        )
                        putExtra(
                            BakabaseAudioService.EXTRA_DURATION_MS,
                            (call.argument<Number>("durationMs")?.toLong() ?: 0L)
                        )
                        putExtra(
                            BakabaseAudioService.EXTRA_HAS_PREV,
                            call.argument<Boolean>("hasPrev") ?: false
                        )
                        putExtra(
                            BakabaseAudioService.EXTRA_HAS_NEXT,
                            call.argument<Boolean>("hasNext") ?: false
                        )
                    }
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(intent)
                        } else {
                            startService(intent)
                        }
                    } catch (_: Throwable) {
                        // Best-effort when invoked from a restricted background state.
                    }
                    result.success(null)
                }

                "stop" -> {
                    val intent = Intent(this, BakabaseAudioService::class.java).apply {
                        action = BakabaseAudioService.ACTION_STOP_SERVICE
                    }
                    try {
                        stopService(intent)
                    } catch (_: Throwable) {
                        // Ignore if service was not running.
                    }
                    result.success(null)
                }

                else -> result.notImplemented()
            }
        }
    }

    private fun captureShareIntent(intent: Intent?) {
        if (intent == null) return
        if (intent.action != Intent.ACTION_SEND) return
        val type = intent.type ?: return
        if (!type.startsWith("text/")) return

        val shared = intent.getStringExtra(Intent.EXTRA_TEXT)
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim()?.takeIf { it.isNotEmpty() }
            ?: return

        val sink = shareEventSink
        if (sink != null) {
            mainHandler.post { sink.success(shared) }
        } else {
            pendingSharedText = shared
        }
    }

    private fun checkStoragePermissionStatus(): String {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> {
                if (Environment.isExternalStorageManager()) "granted" else "denied"
            }
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M -> {
                val granted = checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) ==
                    PackageManager.PERMISSION_GRANTED
                if (granted) "granted" else "denied"
            }
            else -> "granted"
        }
    }

    private fun handleRequestStoragePermission(result: MethodChannel.Result) {
        if (checkStoragePermissionStatus() == "granted") {
            result.success("granted")
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            openAllFilesAccessSettings()
            result.success(checkStoragePermissionStatus())
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingStoragePermissionResult?.success("denied")
            pendingStoragePermissionResult = result
            requestPermissions(
                arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE),
                REQ_STORAGE_PERMISSION
            )
            return
        }
        result.success("granted")
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_STORAGE_PERMISSION) {
            val granted = grantResults.isNotEmpty() &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED
            pendingStoragePermissionResult?.success(if (granted) "granted" else "denied")
            pendingStoragePermissionResult = null
        }
    }

    private fun ensureNotificationPermissionRequested() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (askedNotificationPermission) return
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        askedNotificationPermission = true
        try {
            requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQ_NOTIFICATION_PERMISSION
            )
        } catch (_: Throwable) {
            // Non-fatal: foreground playback still continues without notification.
        }
    }

    private fun openAllFilesAccessSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                val intent = Intent(
                    Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:$packageName")
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                return
            } catch (_: Throwable) {
                try {
                    val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    startActivity(fallback)
                    return
                } catch (_: Throwable) {
                    // Fall through to app details settings.
                }
            }
        }
        openAppDetailsSettings()
    }

    private fun openAppDetailsSettings() {
        val intent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:$packageName")
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            startActivity(intent)
        } catch (_: Throwable) {
            // Ignore on devices without a settings handler.
        }
    }

    @Suppress("DEPRECATION")
    private fun launchDeviceCredentialAuth(
        title: String,
        description: String,
        result: MethodChannel.Result
    ) {
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (km == null || !km.isDeviceSecure) {
            result.success(false)
            return
        }
        val intent = km.createConfirmDeviceCredentialIntent(title, description)
        if (intent == null) {
            result.success(false)
            return
        }
        pendingDeviceAuthResult?.success(false)
        pendingDeviceAuthResult = result
        try {
            startActivityForResult(intent, REQ_DEVICE_CREDENTIAL)
        } catch (_: Throwable) {
            pendingDeviceAuthResult = null
            result.success(false)
        }
    }

    private fun launchApkInstaller(filePath: String): Boolean {
        val file = File(filePath)
        if (!file.exists() || !file.isFile) return false
        return try {
            val uri = FileProvider.getUriForFile(
                this,
                "$packageName.fileprovider",
                file
            )
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Throwable) {
            false
        }
    }
}
