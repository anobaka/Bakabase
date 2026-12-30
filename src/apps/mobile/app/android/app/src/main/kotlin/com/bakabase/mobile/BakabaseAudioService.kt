package com.bakabase.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/**
 * Lightweight Android Foreground Service + MediaSession that keeps libmpv audio
 * alive when the screen locks or the app backgrounds, and surfaces standard
 * lock-screen, notification-shade, and Bluetooth headset controls.
 */
class BakabaseAudioService : Service() {
    companion object {
        const val CHANNEL_ID = "bakabase_audio_playback"
        const val NOTIFICATION_ID = 4201

        const val ACTION_UPDATE = "com.bakabase.mobile.audio.UPDATE"
        const val ACTION_STOP_SERVICE = "com.bakabase.mobile.audio.STOP_SERVICE"
        const val ACTION_CMD_PLAY = "com.bakabase.mobile.audio.CMD_PLAY"
        const val ACTION_CMD_PAUSE = "com.bakabase.mobile.audio.CMD_PAUSE"
        const val ACTION_CMD_NEXT = "com.bakabase.mobile.audio.CMD_NEXT"
        const val ACTION_CMD_PREV = "com.bakabase.mobile.audio.CMD_PREV"
        const val ACTION_CMD_STOP = "com.bakabase.mobile.audio.CMD_STOP"

        const val EXTRA_TITLE = "title"
        const val EXTRA_SUBTITLE = "subtitle"
        const val EXTRA_PLAYING = "playing"
        const val EXTRA_POSITION_MS = "positionMs"
        const val EXTRA_DURATION_MS = "durationMs"
        const val EXTRA_HAS_PREV = "hasPrev"
        const val EXTRA_HAS_NEXT = "hasNext"

        @Volatile
        var onMediaCommand: ((action: String, positionMs: Long?) -> Unit)? = null
    }

    private var mediaSession: MediaSession? = null
    private var wakeLock: PowerManager.WakeLock? = null

    private var currentTitle: String = "Bakabase"
    private var currentSubtitle: String = ""
    private var isPlaying: Boolean = false
    private var positionMs: Long = 0L
    private var durationMs: Long = 0L
    private var hasPrev: Boolean = false
    private var hasNext: Boolean = false

    override fun onCreate() {
        super.onCreate()
        ensureChannel()

        val session = MediaSession(this, "BakabaseAudioSession")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() {
                onMediaCommand?.invoke("play", null)
            }

            override fun onPause() {
                onMediaCommand?.invoke("pause", null)
            }

            override fun onSkipToNext() {
                onMediaCommand?.invoke("next", null)
            }

            override fun onSkipToPrevious() {
                onMediaCommand?.invoke("previous", null)
            }

            override fun onStop() {
                onMediaCommand?.invoke("stop", null)
                shutdownService()
            }

            override fun onSeekTo(pos: Long) {
                onMediaCommand?.invoke("seek", pos)
            }
        })
        session.isActive = true
        mediaSession = session
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_SERVICE -> {
                shutdownService()
                return START_NOT_STICKY
            }
            ACTION_CMD_PLAY -> {
                onMediaCommand?.invoke("play", null)
                return START_STICKY
            }
            ACTION_CMD_PAUSE -> {
                onMediaCommand?.invoke("pause", null)
                return START_STICKY
            }
            ACTION_CMD_NEXT -> {
                onMediaCommand?.invoke("next", null)
                return START_STICKY
            }
            ACTION_CMD_PREV -> {
                onMediaCommand?.invoke("previous", null)
                return START_STICKY
            }
            ACTION_CMD_STOP -> {
                onMediaCommand?.invoke("stop", null)
                shutdownService()
                return START_NOT_STICKY
            }
            ACTION_UPDATE, null -> {
                if (intent != null) {
                    currentTitle = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }
                        ?: currentTitle
                    currentSubtitle = intent.getStringExtra(EXTRA_SUBTITLE) ?: ""
                    isPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false)
                    positionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L).coerceAtLeast(0L)
                    durationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L).coerceAtLeast(0L)
                    hasPrev = intent.getBooleanExtra(EXTRA_HAS_PREV, false)
                    hasNext = intent.getBooleanExtra(EXTRA_HAS_NEXT, false)
                }
                updateWakeLock(isPlaying)
                updateSessionAndNotification()
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        releaseWakeLock()
        mediaSession?.isActive = false
        mediaSession?.release()
        mediaSession = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun shutdownService() {
        releaseWakeLock()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Bakabase Audio Playback",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Background audio playback controls"
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(channel)
    }

    private fun updateWakeLock(shouldHold: Boolean) {
        if (shouldHold) {
            if (wakeLock == null) {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "Bakabase::AudioPlaybackWakeLock"
                ).apply {
                    setReferenceCounted(false)
                }
            }
            if (wakeLock?.isHeld == false) {
                wakeLock?.acquire(4 * 60 * 60 * 1000L) // 4h safety cap
            }
        } else {
            releaseWakeLock()
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
            }
        } catch (_: Throwable) {
            // Ignore already-released wake lock.
        }
    }

    private fun updateSessionAndNotification() {
        val session = mediaSession ?: return

        val metadata = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentSubtitle)
            .apply {
                if (durationMs > 0L) {
                    putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs)
                }
            }
            .build()
        session.setMetadata(metadata)

        var actions = PlaybackState.ACTION_PLAY or
            PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_STOP or
            PlaybackState.ACTION_SEEK_TO
        if (hasPrev) actions = actions or PlaybackState.ACTION_SKIP_TO_PREVIOUS
        if (hasNext) actions = actions or PlaybackState.ACTION_SKIP_TO_NEXT

        val stateCode = if (isPlaying) {
            PlaybackState.STATE_PLAYING
        } else {
            PlaybackState.STATE_PAUSED
        }
        val playbackState = PlaybackState.Builder()
            .setActions(actions)
            .setState(stateCode, positionMs, if (isPlaying) 1.0f else 0.0f)
            .build()
        session.setPlaybackState(playbackState)

        val notification = buildNotification(session)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Throwable) {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.notify(NOTIFICATION_ID, notification)
        }
    }

    private fun buildNotification(session: MediaSession): Notification {
        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            this,
            0,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val compactIndices = mutableListOf<Int>()
        var actionIndex = 0

        if (hasPrev) {
            builder.addAction(
                serviceAction(
                    android.R.drawable.ic_media_previous,
                    "Previous",
                    ACTION_CMD_PREV,
                    101
                )
            )
            compactIndices.add(actionIndex++)
        }

        if (isPlaying) {
            builder.addAction(
                serviceAction(
                    android.R.drawable.ic_media_pause,
                    "Pause",
                    ACTION_CMD_PAUSE,
                    102
                )
            )
        } else {
            builder.addAction(
                serviceAction(
                    android.R.drawable.ic_media_play,
                    "Play",
                    ACTION_CMD_PLAY,
                    103
                )
            )
        }
        compactIndices.add(actionIndex++)

        if (hasNext) {
            builder.addAction(
                serviceAction(
                    android.R.drawable.ic_media_next,
                    "Next",
                    ACTION_CMD_NEXT,
                    104
                )
            )
            compactIndices.add(actionIndex++)
        }

        builder.addAction(
            serviceAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Stop",
                ACTION_CMD_STOP,
                105
            )
        )

        val mediaStyle = Notification.MediaStyle()
            .setMediaSession(session.sessionToken)
            .setShowActionsInCompactView(*compactIndices.take(3).toIntArray())

        return builder
            .setContentTitle(currentTitle)
            .setContentText(currentSubtitle)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(contentPendingIntent)
            .setOngoing(isPlaying)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setStyle(mediaStyle)
            .build()
    }

    private fun serviceAction(
        iconRes: Int,
        label: String,
        action: String,
        requestCode: Int
    ): Notification.Action {
        val intent = Intent(this, BakabaseAudioService::class.java).apply {
            this.action = action
        }
        val pi = PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Action.Builder(iconRes, label, pi).build()
    }
}
