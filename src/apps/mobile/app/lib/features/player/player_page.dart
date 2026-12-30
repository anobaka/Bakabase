import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';

import '../../core/generated/server_constants.dart';
import '../../core/models.dart';
import '../../core/native_platform.dart';
import '../../core/node_client.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../../playback/playback_launcher.dart';

enum _VideoGestureKind { none, brightness, volume, seek }

/// In-app video & dedicated audio player backed by libmpv (`media_kit`).
///
/// Video mode provides a mobile-native gesture & HUD layer (fullscreen,
/// orientation toggle, screen wakelock, anti-accidental-touch lock, left/right
/// brightness & volume swipes, horizontal scrub seek, double-tap ±10s, and
/// long-press 2x speed boost).
///
/// Audio mode binds to the native Android Foreground Service + MediaSession
/// (and iOS `UIBackgroundModes: audio`) for lock-screen, notification-shade,
/// and headset transport controls.
class PlayerPage extends StatefulWidget {
  const PlayerPage({
    super.key,
    required this.node,
    required this.resourceId,
    required this.resourceTitle,
    required this.items,
    this.initialIndex = 0,
    this.initialPositionSeconds,
    this.coverPath,
    this.onStarted,
  });

  final BakabaseNodeClient node;
  final int resourceId;
  final String resourceTitle;
  final List<ResourceMediaItem> items;
  final int initialIndex;
  final double? initialPositionSeconds;
  final String? coverPath;
  final VoidCallback? onStarted;

  @override
  State<PlayerPage> createState() => _PlayerPageState();
}

class _PlayerPageState extends State<PlayerPage> {
  static const _speeds = [0.75, 1.0, 1.25, 1.5, 2.0];

  late final Player _player = Player();
  late final VideoController _controller = VideoController(_player);

  late int _index = widget.initialIndex.clamp(
    0,
    widget.items.isEmpty ? 0 : widget.items.length - 1,
  );
  double _speed = 1.0;
  bool _started = false;
  bool _seekedInitial = false;
  String? _errorMessage;
  String? _activeSidecarKey;
  Duration _position = Duration.zero;
  Duration _duration = Duration.zero;
  bool _playing = false;

  // Video HUD, fullscreen, lock & gesture states
  bool _showControls = true;
  bool _locked = false;
  bool _showUnlockButton = false;
  bool _isFullscreen = false;
  bool _isLandscape = false;
  bool _boosting = false;
  bool _inPipMode = false;
  PlaybackRepeatMode _repeatMode = PlaybackRepeatMode.off;
  Duration? _sleepRemaining;
  bool _sleepEndOfTrack = false;
  Duration? _sliderPreviewPosition;

  _VideoGestureKind _activeGesture = _VideoGestureKind.none;
  double _gestureStartValue = 0.5;
  double _gestureCurrentValue = 0.5;
  double _gestureTotalDy = 0.0;
  double _gestureTotalDx = 0.0;
  Duration _seekStartPosition = Duration.zero;
  Duration _seekTargetPosition = Duration.zero;
  double _lastBrightness = 0.5;
  double _lastVolume = 0.5;
  double? _lastDoubleTapDx;
  String? _tapFeedbackBadge;

  Timer? _hideControlsTimer;
  Timer? _hideUnlockTimer;
  Timer? _tapFeedbackTimer;

  StreamSubscription<Duration>? _posSub;
  StreamSubscription<Duration>? _durSub;
  StreamSubscription<bool>? _playSub;
  StreamSubscription<String>? _errSub;
  StreamSubscription<bool>? _completedSub;
  StreamSubscription<AudioRemoteCommand>? _audioCmdSub;
  StreamSubscription<bool>? _pipSub;
  Timer? _progressTimer;
  Timer? _sleepTimer;

  ResourceMediaItem get _current => widget.items[_index];

  @override
  void initState() {
    super.initState();
    _initNativeValues();

    _audioCmdSub = NativePlatformBridge.instance.audioRemoteCommands.listen(
      _handleAudioRemoteCommand,
    );
    _pipSub = NativePlatformBridge.instance.pipModeEvents.listen((inPip) {
      if (!mounted) return;
      setState(() {
        _inPipMode = inPip;
        if (inPip) {
          _showControls = false;
        }
      });
    });

    _posSub = _player.stream.position.listen((position) {
      if (mounted) setState(() => _position = position);
      if (!_started && position > Duration.zero && _player.state.playing) {
        _started = true;
        widget.onStarted?.call();
        if (widget.resourceId > 0) {
          unawaited(
            widget.node
                .markPlayed(widget.resourceId, item: _current.key)
                .catchError((_) {}),
          );
        }
      }
    });

    _durSub = _player.stream.duration.listen((duration) {
      if (mounted) setState(() => _duration = duration);
      if (!_seekedInitial &&
          duration > Duration.zero &&
          widget.initialPositionSeconds != null &&
          widget.initialPositionSeconds! > 2 &&
          _index == widget.initialIndex) {
        _seekedInitial = true;
        final target = Duration(
          milliseconds: (widget.initialPositionSeconds! * 1000).round(),
        );
        if (target < duration - const Duration(seconds: 5)) {
          _player.seek(target);
        }
      }
      if (widget.items.isNotEmpty && _current.isAudio) {
        _syncAudioSession();
      }
    });

    _playSub = _player.stream.playing.listen((playing) {
      if (mounted) setState(() => _playing = playing);
      _syncWakelock();
      if (widget.items.isNotEmpty && _current.isAudio) {
        _syncAudioSession();
      } else if (playing && _showControls) {
        _scheduleAutoHideControls();
      }
      if (!playing) _persistProgress();
    });

    _errSub = _player.stream.error.listen((err) {
      if (err.trim().isNotEmpty && mounted) {
        setState(() => _errorMessage = err);
      }
    });

    _completedSub = _player.stream.completed.listen((completed) {
      if (completed) {
        _persistProgress(completed: true);
        if (_sleepEndOfTrack) {
          _cancelSleepTimer();
          _player.pause();
          if (widget.items.isNotEmpty && _current.isAudio) {
            _syncAudioSession(forcePlaying: false);
          }
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(
                  AppLocalizations.of(context)!.playerSleepStoppedToast,
                ),
              ),
            );
          }
          return;
        }
        final next = PlaybackQueueNavigator.nextIndex(
          currentIndex: _index,
          length: widget.items.length,
          mode: _repeatMode,
          userInitiated: false,
        );
        if (next != null) {
          if (next == _index) {
            _player.seek(Duration.zero);
            _player.play();
          } else {
            _openIndex(next);
          }
        } else if (widget.items.isNotEmpty && _current.isAudio) {
          _syncAudioSession(forcePlaying: false);
        }
      }
    });

    _progressTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      _persistProgress();
      if (widget.items.isNotEmpty && _current.isAudio && _playing) {
        _syncAudioSession();
      }
    });

    if (widget.items.isNotEmpty) {
      _openIndex(_index);
    }
  }

  Future<void> _initNativeValues() async {
    final brightness = await NativePlatformBridge.instance.getBrightness();
    final volume = await NativePlatformBridge.instance.getVolume();
    if (!mounted) return;
    if (brightness != null) _lastBrightness = brightness;
    if (volume != null) {
      _lastVolume = volume;
    } else {
      _lastVolume = (_player.state.volume / 100.0).clamp(0.0, 1.0);
    }
  }

  @override
  void dispose() {
    _hideControlsTimer?.cancel();
    _hideUnlockTimer?.cancel();
    _tapFeedbackTimer?.cancel();
    _progressTimer?.cancel();
    _sleepTimer?.cancel();
    _persistProgress();
    _posSub?.cancel();
    _durSub?.cancel();
    _playSub?.cancel();
    _errSub?.cancel();
    _completedSub?.cancel();
    _audioCmdSub?.cancel();
    _pipSub?.cancel();
    _restoreSystemUi();
    unawaited(NativePlatformBridge.instance.setWakelock(false));
    unawaited(NativePlatformBridge.instance.resetBrightness());
    unawaited(NativePlatformBridge.instance.stopAudioSession());
    _player.dispose();
    super.dispose();
  }

  void _restoreSystemUi() {
    unawaited(SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge));
    unawaited(SystemChrome.setPreferredOrientations(const []));
  }

  void _syncWakelock() {
    final keepAwake =
        widget.items.isNotEmpty && !_current.isAudio && _playing;
    unawaited(NativePlatformBridge.instance.setWakelock(keepAwake));
  }

  void _syncAudioSession({bool? forcePlaying}) {
    if (widget.items.isEmpty || !_current.isAudio) return;
    unawaited(
      NativePlatformBridge.instance.updateAudioSession(
        AudioSessionState(
          title: _current.displayName,
          subtitle: widget.resourceTitle,
          playing: forcePlaying ?? _playing,
          positionMs: _position.inMilliseconds,
          durationMs: _duration.inMilliseconds,
          hasPrev: _index > 0,
          hasNext: _index + 1 < widget.items.length,
        ),
      ),
    );
  }

  void _handleAudioRemoteCommand(AudioRemoteCommand cmd) {
    if (!mounted || widget.items.isEmpty || !_current.isAudio) return;
    switch (cmd.action) {
      case AudioRemoteAction.play:
        _player.play();
      case AudioRemoteAction.pause:
        _player.pause();
      case AudioRemoteAction.next:
        final next = PlaybackQueueNavigator.nextIndex(
          currentIndex: _index,
          length: widget.items.length,
          mode: _repeatMode,
          userInitiated: true,
        );
        if (next != null) {
          _openIndex(next);
        }
      case AudioRemoteAction.previous:
        final prev = PlaybackQueueNavigator.previousIndex(
          currentIndex: _index,
          length: widget.items.length,
          mode: _repeatMode,
        );
        if (_position > const Duration(seconds: 4) || prev == null) {
          _player.seek(Duration.zero);
        } else {
          _openIndex(prev);
        }
      case AudioRemoteAction.seek:
        if (cmd.positionMs != null) {
          final clamped = Duration(
            milliseconds: cmd.positionMs!.clamp(
              0,
              _duration.inMilliseconds > 0
                  ? _duration.inMilliseconds
                  : cmd.positionMs!,
            ),
          );
          _player.seek(clamped);
          _syncAudioSession();
        }
      case AudioRemoteAction.stop:
        _player.pause();
        unawaited(NativePlatformBridge.instance.stopAudioSession());
    }
  }

  Future<void> _toggleFullscreen() async {
    final next = !_isFullscreen;
    setState(() {
      _isFullscreen = next;
      _isLandscape = next;
    });
    if (next) {
      await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
      await SystemChrome.setPreferredOrientations(const [
        DeviceOrientation.landscapeLeft,
        DeviceOrientation.landscapeRight,
      ]);
      _scheduleAutoHideControls();
    } else {
      await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
      await SystemChrome.setPreferredOrientations(const []);
    }
  }

  Future<void> _toggleOrientation() async {
    final nextLandscape = !_isLandscape;
    setState(() => _isLandscape = nextLandscape);
    if (nextLandscape) {
      await SystemChrome.setPreferredOrientations(const [
        DeviceOrientation.landscapeLeft,
        DeviceOrientation.landscapeRight,
      ]);
    } else {
      await SystemChrome.setPreferredOrientations(const [
        DeviceOrientation.portraitUp,
      ]);
    }
    _scheduleAutoHideControls();
  }

  void _toggleLock() {
    final nextLocked = !_locked;
    setState(() {
      _locked = nextLocked;
      _showControls = !nextLocked;
      _showUnlockButton = nextLocked;
    });
    _hideControlsTimer?.cancel();
    if (nextLocked) {
      _scheduleHideUnlockButton();
    } else {
      _hideUnlockTimer?.cancel();
      _scheduleAutoHideControls();
    }
  }

  void _scheduleAutoHideControls() {
    _hideControlsTimer?.cancel();
    if (!_playing || _locked) return;
    _hideControlsTimer = Timer(const Duration(milliseconds: 3500), () {
      if (mounted && _playing && _activeGesture == _VideoGestureKind.none) {
        setState(() => _showControls = false);
      }
    });
  }

  void _scheduleHideUnlockButton() {
    _hideUnlockTimer?.cancel();
    _hideUnlockTimer = Timer(const Duration(seconds: 3), () {
      if (mounted && _locked) {
        setState(() => _showUnlockButton = false);
      }
    });
  }

  void _showTapFeedback(String label) {
    _tapFeedbackTimer?.cancel();
    setState(() => _tapFeedbackBadge = label);
    _tapFeedbackTimer = Timer(const Duration(milliseconds: 850), () {
      if (mounted) setState(() => _tapFeedbackBadge = null);
    });
  }

  void _seekRelative(Duration delta) {
    final raw = _position + delta;
    final target = raw.isNegative
        ? Duration.zero
        : (_duration > Duration.zero && raw > _duration ? _duration : raw);
    _player.seek(target);
    _showTapFeedback(PlayerGestureMath.formatSignedDelta(delta));
    _scheduleAutoHideControls();
  }

  Future<void> _openIndex(int index) async {
    setState(() {
      _index = index;
      _errorMessage = null;
      _activeSidecarKey = null;
      _position = Duration.zero;
      _duration = Duration.zero;
      _sliderPreviewPosition = null;
    });

    final item = widget.items[index];
    if (!item.isAudio) {
      unawaited(NativePlatformBridge.instance.stopAudioSession());
    }

    final target = await widget.node.resolvePlayableUrl(item);
    if (!mounted) return;
    await _player.open(
      Media(target, httpHeaders: widget.node.mediaHeaders),
    );
    await _player.setRate(_speed);
    _syncWakelock();

    if (item.isAudio) {
      _syncAudioSession(forcePlaying: true);
    } else {
      _scheduleAutoHideControls();
    }

    if (item.subtitles.isNotEmpty) {
      final first = item.subtitles.first;
      _activeSidecarKey = first.key;
      final subUri = await widget.node.resolveSubtitleUrl(first);
      if (mounted) {
        await _player.setSubtitleTrack(
          SubtitleTrack.uri(
            subUri,
            title: first.displayName,
            language: first.languageHint,
          ),
        );
      }
    }
  }

  void _persistProgress({bool completed = false}) {
    if (widget.items.isEmpty || widget.resourceId <= 0) return;
    final posSec = _position.inMilliseconds / 1000.0;
    final durSec = _duration.inMilliseconds / 1000.0;
    if (posSec <= 0 && !completed) return;

    final isDone = completed || (durSec > 10 && posSec / durSec >= 0.95);
    final progress = ConsumptionProgress(
      resourceId: widget.resourceId,
      itemKey: _current.key,
      mediaType: _current.isAudio ? MediaType.audio : MediaType.video,
      positionSeconds: posSec,
      durationSeconds: durSec > 0 ? durSec : null,
      completed: isDone,
    );
    unawaited(
      widget.node.saveConsumptionProgress(progress).catchError((_) => progress),
    );
  }

  void _cancelSleepTimer() {
    _sleepTimer?.cancel();
    _sleepTimer = null;
    if (mounted) {
      setState(() {
        _sleepRemaining = null;
        _sleepEndOfTrack = false;
      });
    }
  }

  void _startSleepCountdown(Duration duration) {
    _sleepTimer?.cancel();
    setState(() {
      _sleepEndOfTrack = false;
      _sleepRemaining = duration;
    });
    _sleepTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      final rem = _sleepRemaining;
      if (rem == null) {
        timer.cancel();
        return;
      }
      final next = rem - const Duration(seconds: 1);
      if (next <= Duration.zero) {
        timer.cancel();
        _sleepTimer = null;
        setState(() => _sleepRemaining = null);
        _player.pause();
        if (widget.items.isNotEmpty && _current.isAudio) {
          _syncAudioSession(forcePlaying: false);
        }
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(AppLocalizations.of(context)!.playerSleepStoppedToast),
          ),
        );
      } else {
        setState(() => _sleepRemaining = next);
      }
    });
  }

  String _formatSleepBadge(AppLocalizations l10n) {
    if (_sleepEndOfTrack) return l10n.playerSleepEndOfTrack;
    final rem = _sleepRemaining;
    if (rem == null) return '';
    final m = rem.inMinutes;
    final s = rem.inSeconds % 60;
    return l10n.playerSleepActiveBadge(
      '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}',
    );
  }

  IconData _repeatIcon() => switch (_repeatMode) {
    PlaybackRepeatMode.off => LucideIcons.arrowRight,
    PlaybackRepeatMode.all => LucideIcons.repeat,
    PlaybackRepeatMode.one => LucideIcons.repeat1,
    PlaybackRepeatMode.shuffle => LucideIcons.shuffle,
  };

  String _repeatLabel(AppLocalizations l10n) => switch (_repeatMode) {
    PlaybackRepeatMode.off => l10n.playerRepeatOff,
    PlaybackRepeatMode.all => l10n.playerRepeatAll,
    PlaybackRepeatMode.one => l10n.playerRepeatOne,
    PlaybackRepeatMode.shuffle => l10n.playerRepeatShuffle,
  };

  void _cycleRepeatMode() {
    final next = PlaybackQueueNavigator.cycle(_repeatMode);
    setState(() => _repeatMode = next);
    _showTapFeedback(_repeatLabel(AppLocalizations.of(context)!));
    _scheduleAutoHideControls();
  }

  Future<void> _enterPip() async {
    final l10n = AppLocalizations.of(context)!;
    final ok = await NativePlatformBridge.instance.enterPictureInPicture();
    if (!ok && mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(l10n.playerPipUnsupported)));
    }
  }

  Future<void> _pickSleepTimer() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    _hideControlsTimer?.cancel();
    await showBakaSheet<void>(
      context: context,
      title: l10n.playerSleepTimer,
      builder: (sheetCtx) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        children: [
          ListTile(
            title: Text(l10n.playerSleepOff, style: TextStyle(color: t.ink)),
            trailing: (_sleepRemaining == null && !_sleepEndOfTrack)
                ? Icon(LucideIcons.check, size: 18, color: t.accent)
                : null,
            onTap: () {
              _cancelSleepTimer();
              Navigator.of(sheetCtx).pop();
            },
          ),
          for (final mins in [15, 30, 45, 60])
            ListTile(
              title: Text(
                l10n.playerSleepMinutes(mins),
                style: TextStyle(color: t.ink),
              ),
              onTap: () {
                _startSleepCountdown(Duration(minutes: mins));
                Navigator.of(sheetCtx).pop();
              },
            ),
          ListTile(
            title: Text(
              l10n.playerSleepEndOfTrack,
              style: TextStyle(color: t.ink),
            ),
            trailing: _sleepEndOfTrack
                ? Icon(LucideIcons.check, size: 18, color: t.accent)
                : null,
            onTap: () {
              _sleepTimer?.cancel();
              _sleepTimer = null;
              setState(() {
                _sleepRemaining = null;
                _sleepEndOfTrack = true;
              });
              Navigator.of(sheetCtx).pop();
            },
          ),
        ],
      ),
    );
    _scheduleAutoHideControls();
  }

  Future<void> _openQueueDrawer() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    _hideControlsTimer?.cancel();
    await showBakaSheet<void>(
      context: context,
      title: '${l10n.playerQueueTitle} (${widget.items.length})',
      builder: (sheetCtx) => ListView.separated(
        shrinkWrap: true,
        padding: const EdgeInsets.all(12),
        itemCount: widget.items.length,
        separatorBuilder: (_, _) => const SizedBox(height: 4),
        itemBuilder: (ctx, i) {
          final item = widget.items[i];
          final active = i == _index;
          return BakaSurface(
            selected: active,
            onTap: () {
              Navigator.of(sheetCtx).pop();
              if (i != _index) {
                unawaited(_openIndex(i));
              }
            },
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: Row(
              children: [
                Text(
                  '${i + 1}'.padLeft(2, '0'),
                  style: TextStyle(
                    color: active ? t.accent : t.muted,
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    item.displayName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: active ? t.ink : t.text,
                      fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                      fontSize: 13.5,
                    ),
                  ),
                ),
                if (active) Icon(LucideIcons.volume2, size: 16, color: t.accent),
              ],
            ),
          );
        },
      ),
    );
    _scheduleAutoHideControls();
  }

  Future<void> _pickSpeed() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    _hideControlsTimer?.cancel();
    await showBakaSheet<void>(
      context: context,
      title: l10n.playerSpeed,
      builder: (sheetCtx) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        children: [
          for (final rate in _speeds)
            ListTile(
              title: Text(
                '${rate}x',
                style: TextStyle(
                  color: rate == _speed ? t.accent : t.ink,
                  fontWeight: rate == _speed
                      ? FontWeight.w700
                      : FontWeight.w500,
                  fontFeatures: BakaTokens.tabularFigures,
                ),
              ),
              trailing: rate == _speed
                  ? Icon(LucideIcons.check, size: 18, color: t.accent)
                  : null,
              onTap: () {
                setState(() => _speed = rate);
                _player.setRate(rate);
                Navigator.of(sheetCtx).pop();
              },
            ),
        ],
      ),
    );
    _scheduleAutoHideControls();
  }

  Future<void> _pickTracks() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    final tracks = _player.state.tracks;
    final activeSub = _player.state.track.subtitle;
    final activeAudio = _player.state.track.audio;
    _hideControlsTimer?.cancel();

    await showBakaSheet<void>(
      context: context,
      title: l10n.playerSubtitles,
      builder: (sheetCtx) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
        children: [
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.playerSubtitlesOff, style: TextStyle(color: t.ink)),
            trailing: _activeSidecarKey == null && activeSub.id == 'no'
                ? Icon(LucideIcons.check, size: 18, color: t.accent)
                : null,
            onTap: () {
              setState(() => _activeSidecarKey = null);
              _player.setSubtitleTrack(SubtitleTrack.no());
              Navigator.of(sheetCtx).pop();
            },
          ),
          for (final sub in _current.subtitles)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(LucideIcons.captions, size: 18, color: t.violet),
              title: Text(sub.displayName, style: TextStyle(color: t.ink)),
              subtitle: sub.languageHint != null
                  ? Text(sub.languageHint!, style: TextStyle(color: t.muted))
                  : null,
              trailing: _activeSidecarKey == sub.key
                  ? Icon(LucideIcons.check, size: 18, color: t.accent)
                  : null,
              onTap: () async {
                Navigator.of(sheetCtx).pop();
                setState(() => _activeSidecarKey = sub.key);
                final subUri = await widget.node.resolveSubtitleUrl(sub);
                await _player.setSubtitleTrack(
                  SubtitleTrack.uri(
                    subUri,
                    title: sub.displayName,
                    language: sub.languageHint,
                  ),
                );
              },
            ),
          for (final sub in tracks.subtitle)
            if (sub.id != 'auto' && sub.id != 'no')
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(
                  sub.title ?? sub.language ?? 'Subtitle #${sub.id}',
                  style: TextStyle(color: t.ink),
                ),
                trailing: _activeSidecarKey == null && activeSub.id == sub.id
                    ? Icon(LucideIcons.check, size: 18, color: t.accent)
                    : null,
                onTap: () {
                  setState(() => _activeSidecarKey = null);
                  _player.setSubtitleTrack(sub);
                  Navigator.of(sheetCtx).pop();
                },
              ),
          if (tracks.audio.where((a) => a.id != 'auto' && a.id != 'no').length >
              1) ...[
            const Divider(height: 24),
            BakaSectionHeader(title: l10n.playerAudioTrack),
            for (final audio in tracks.audio)
              if (audio.id != 'auto' && audio.id != 'no')
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    audio.title ?? audio.language ?? 'Audio #${audio.id}',
                    style: TextStyle(color: t.ink),
                  ),
                  trailing: activeAudio.id == audio.id
                      ? Icon(LucideIcons.check, size: 18, color: t.accent)
                      : null,
                  onTap: () {
                    _player.setAudioTrack(audio);
                    Navigator.of(sheetCtx).pop();
                  },
                ),
          ],
        ],
      ),
    );
    _scheduleAutoHideControls();
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final hasPrev = _index > 0;
    final hasNext = _index + 1 < widget.items.length;

    if (widget.items.isEmpty) {
      return Scaffold(
        backgroundColor: t.bg,
        appBar: AppBar(title: Text(widget.resourceTitle)),
        body: BakaEmptyState(title: l10n.noPlayableFiles),
      );
    }

    if (_current.isAudio) {
      return _buildAudioScaffold(t, l10n, hasPrev, hasNext);
    }

    return PopScope(
      canPop: !_isFullscreen,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _isFullscreen) {
          unawaited(_toggleFullscreen());
        }
      },
      child: Scaffold(
        backgroundColor: Colors.black,
        body: _errorMessage != null
            ? SafeArea(
                child: Column(
                  children: [
                    Align(
                      alignment: Alignment.centerLeft,
                      child: IconButton(
                        color: Colors.white,
                        icon: const Icon(LucideIcons.arrowLeft),
                        onPressed: () => Navigator.of(context).pop(),
                      ),
                    ),
                    Expanded(
                      child: BakaEmptyState(
                        icon: LucideIcons.circleAlert,
                        title: l10n.playerErrorTitle,
                        subtitle: _errorMessage,
                        actionLabel: l10n.retry,
                        onAction: () => _openIndex(_index),
                        secondaryLabel: widget.node.supportsExternalStreamUrl
                            ? l10n.playerTryExternal
                            : null,
                        onSecondary: widget.node.supportsExternalStreamUrl
                            ? () => showExternalPlayerSheet(
                                  context: context,
                                  node: widget.node,
                                  resourceId: widget.resourceId,
                                  item: _current,
                                  includeBuiltIn: false,
                                )
                            : null,
                      ),
                    ),
                  ],
                ),
              )
            : _buildVideoStage(t, l10n, hasPrev, hasNext),
      ),
    );
  }

  Widget _buildVideoStage(
    BakaTokens t,
    AppLocalizations l10n,
    bool hasPrev,
    bool hasNext,
  ) {
    final effectivePosition = _sliderPreviewPosition ?? _position;
    final maxMs = _duration.inMilliseconds > 0
        ? _duration.inMilliseconds.toDouble()
        : 1.0;
    final posMs =
        effectivePosition.inMilliseconds.clamp(0, maxMs.round()).toDouble();
    final boostRate = _speed < 2.0 ? 2.0 : _speed;

    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        final height = constraints.maxHeight;

        return Stack(
          fit: StackFit.expand,
          children: [
            // Video surface (libmpv renders subtitles directly; custom HUD below)
            Center(
              child: Video(
                controller: _controller,
                controls: NoVideoControls,
                wakelock: false,
              ),
            ),

            // Unified mobile touch & gesture layer
            Positioned.fill(
              child: GestureDetector(
                behavior: HitTestBehavior.translucent,
                onTap: () {
                  if (_locked) {
                    setState(() => _showUnlockButton = !_showUnlockButton);
                    if (_showUnlockButton) _scheduleHideUnlockButton();
                    return;
                  }
                  setState(() => _showControls = !_showControls);
                  if (_showControls) _scheduleAutoHideControls();
                },
                onDoubleTapDown: (details) {
                  _lastDoubleTapDx = details.localPosition.dx;
                },
                onDoubleTap: () {
                  if (_locked) return;
                  final dx = _lastDoubleTapDx ?? width / 2;
                  if (dx < width * 0.33) {
                    _seekRelative(const Duration(seconds: -10));
                  } else if (dx > width * 0.67) {
                    _seekRelative(const Duration(seconds: 10));
                  } else {
                    _player.playOrPause();
                  }
                },
                onLongPressStart: (_) {
                  if (_locked || !_playing) return;
                  setState(() => _boosting = true);
                  _player.setRate(boostRate);
                },
                onLongPressEnd: (_) {
                  if (!_boosting) return;
                  setState(() => _boosting = false);
                  _player.setRate(_speed);
                },
                onLongPressCancel: () {
                  if (!_boosting) return;
                  setState(() => _boosting = false);
                  _player.setRate(_speed);
                },
                onVerticalDragStart: (details) {
                  if (_locked) return;
                  final isLeft = details.localPosition.dx < width * 0.5;
                  _gestureTotalDy = 0.0;
                  if (isLeft) {
                    setState(() {
                      _activeGesture = _VideoGestureKind.brightness;
                      _gestureStartValue = _lastBrightness;
                      _gestureCurrentValue = _lastBrightness;
                    });
                    unawaited(
                      NativePlatformBridge.instance.getBrightness().then((v) {
                        if (v != null &&
                            mounted &&
                            _activeGesture == _VideoGestureKind.brightness &&
                            _gestureTotalDy == 0.0) {
                          _lastBrightness = v;
                          _gestureStartValue = v;
                        }
                      }),
                    );
                  } else {
                    setState(() {
                      _activeGesture = _VideoGestureKind.volume;
                      _gestureStartValue = _lastVolume;
                      _gestureCurrentValue = _lastVolume;
                    });
                    unawaited(
                      NativePlatformBridge.instance.getVolume().then((v) {
                        if (v != null &&
                            mounted &&
                            _activeGesture == _VideoGestureKind.volume &&
                            _gestureTotalDy == 0.0) {
                          _lastVolume = v;
                          _gestureStartValue = v;
                        }
                      }),
                    );
                  }
                },
                onVerticalDragUpdate: (details) {
                  if (_locked) return;
                  if (_activeGesture != _VideoGestureKind.brightness &&
                      _activeGesture != _VideoGestureKind.volume) {
                    return;
                  }
                  _gestureTotalDy += details.delta.dy;
                  final next = PlayerGestureMath.applyVerticalDelta(
                    startValue: _gestureStartValue,
                    totalDy: _gestureTotalDy,
                    surfaceHeight: height,
                    min: _activeGesture == _VideoGestureKind.brightness
                        ? 0.01
                        : 0.0,
                    max: 1.0,
                  );
                  setState(() => _gestureCurrentValue = next);
                  if (_activeGesture == _VideoGestureKind.brightness) {
                    _lastBrightness = next;
                    unawaited(NativePlatformBridge.instance.setBrightness(next));
                  } else {
                    _lastVolume = next;
                    if (NativePlatformBridge.instance.isAndroid) {
                      unawaited(NativePlatformBridge.instance.setVolume(next));
                    } else {
                      _player.setVolume(next * 100.0);
                    }
                  }
                },
                onVerticalDragEnd: (_) {
                  if (_activeGesture == _VideoGestureKind.brightness ||
                      _activeGesture == _VideoGestureKind.volume) {
                    setState(() => _activeGesture = _VideoGestureKind.none);
                  }
                },
                onVerticalDragCancel: () {
                  if (_activeGesture == _VideoGestureKind.brightness ||
                      _activeGesture == _VideoGestureKind.volume) {
                    setState(() => _activeGesture = _VideoGestureKind.none);
                  }
                },
                onHorizontalDragStart: (_) {
                  if (_locked) return;
                  _gestureTotalDx = 0.0;
                  _seekStartPosition = _position;
                  setState(() {
                    _activeGesture = _VideoGestureKind.seek;
                    _seekTargetPosition = _position;
                  });
                },
                onHorizontalDragUpdate: (details) {
                  if (_locked || _activeGesture != _VideoGestureKind.seek) {
                    return;
                  }
                  _gestureTotalDx += details.delta.dx;
                  final target = PlayerGestureMath.computeSeekTarget(
                    startPosition: _seekStartPosition,
                    duration: _duration,
                    totalDx: _gestureTotalDx,
                    surfaceWidth: width,
                  );
                  setState(() => _seekTargetPosition = target);
                },
                onHorizontalDragEnd: (_) {
                  if (_activeGesture != _VideoGestureKind.seek) return;
                  final target = _seekTargetPosition;
                  setState(() => _activeGesture = _VideoGestureKind.none);
                  _player.seek(target);
                },
                onHorizontalDragCancel: () {
                  if (_activeGesture == _VideoGestureKind.seek) {
                    setState(() => _activeGesture = _VideoGestureKind.none);
                  }
                },
              ),
            ),

            // Top speed-boost indicator while long-pressing
            if (_boosting)
              Positioned(
                top: MediaQuery.of(context).padding.top + 16,
                left: 0,
                right: 0,
                child: Center(
                  child: _VideoHudPill(
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          LucideIcons.fastForward,
                          size: 16,
                          color: t.primaryCtaBg,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          l10n.playerBoostSpeed(boostRate.toString()),
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            fontFeatures: BakaTokens.tabularFigures,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),

            // Center gesture HUD (brightness / volume / seek / double-tap)
            if (_activeGesture != _VideoGestureKind.none)
              Center(child: _buildGestureHud(t, l10n))
            else if (_tapFeedbackBadge != null)
              Center(
                child: _VideoHudPill(
                  child: Text(
                    _tapFeedbackBadge!,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      fontFeatures: BakaTokens.tabularFigures,
                    ),
                  ),
                ),
              ),

            // Top & bottom video HUD overlay (hidden while locked or in PiP)
            if (!_inPipMode && !_locked && _showControls) ...[
              // Top bar
              Positioned(
                top: 0,
                left: 0,
                right: 0,
                child: Container(
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Color(0xCC000000), Colors.transparent],
                    ),
                  ),
                  child: SafeArea(
                    bottom: false,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 4,
                      ),
                      child: Row(
                        children: [
                          IconButton(
                            color: Colors.white,
                            icon: const Icon(LucideIcons.arrowLeft, size: 21),
                            onPressed: () {
                              if (_isFullscreen) {
                                unawaited(_toggleFullscreen());
                              } else {
                                Navigator.of(context).pop();
                              }
                            },
                          ),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  _current.displayName,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 14.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                if (widget.items.length > 1)
                                  Text(
                                    '${_index + 1} / ${widget.items.length}',
                                    style: const TextStyle(
                                      color: Colors.white70,
                                      fontSize: 11,
                                      fontFeatures: BakaTokens.tabularFigures,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          TextButton(
                            onPressed: _pickSpeed,
                            style: TextButton.styleFrom(
                              minimumSize: const Size(44, 36),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                              ),
                            ),
                            child: Text(
                              '${_speed}x',
                              style: TextStyle(
                                color: t.primaryCtaBg,
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                                fontFeatures: BakaTokens.tabularFigures,
                              ),
                            ),
                          ),
                          if (widget.items.length > 1)
                            IconButton(
                              tooltip: l10n.playerQueueTitle,
                              color: Colors.white,
                              icon: const Icon(LucideIcons.listVideo, size: 19),
                              onPressed: _openQueueDrawer,
                            ),
                          IconButton(
                            tooltip: l10n.playerSleepTimer,
                            color: (_sleepRemaining != null || _sleepEndOfTrack)
                                ? t.primaryCtaBg
                                : Colors.white,
                            icon: const Icon(LucideIcons.timer, size: 19),
                            onPressed: _pickSleepTimer,
                          ),
                          if (NativePlatformBridge.instance.isAndroid)
                            IconButton(
                              tooltip: l10n.playerPipTooltip,
                              color: Colors.white,
                              icon: const Icon(
                                LucideIcons.pictureInPicture2,
                                size: 19,
                              ),
                              onPressed: _enterPip,
                            ),
                          IconButton(
                            tooltip: l10n.playerSubtitles,
                            color: Colors.white,
                            icon: const Icon(LucideIcons.captions, size: 20),
                            onPressed: _pickTracks,
                          ),
                          if (widget.node.supportsExternalStreamUrl)
                            IconButton(
                              tooltip: l10n.playerTryExternal,
                              color: Colors.white,
                              icon: const Icon(
                                LucideIcons.externalLink,
                                size: 19,
                              ),
                              onPressed: () => showExternalPlayerSheet(
                                context: context,
                                node: widget.node,
                                resourceId: widget.resourceId,
                                item: _current,
                                includeBuiltIn: false,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),

              // Left-edge lock button
              Positioned(
                left: 12,
                top: 0,
                bottom: 0,
                child: SafeArea(
                  child: Center(
                    child: _OverlayIconCircle(
                      tooltip: l10n.playerLockControls,
                      icon: LucideIcons.lockOpen,
                      onTap: _toggleLock,
                    ),
                  ),
                ),
              ),

              // Bottom transport bar
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                child: Container(
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.bottomCenter,
                      end: Alignment.topCenter,
                      colors: [Color(0xD9000000), Colors.transparent],
                    ),
                  ),
                  child: SafeArea(
                    top: false,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(12, 16, 12, 8),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          SliderTheme(
                            data: SliderTheme.of(context).copyWith(
                              trackHeight: 3,
                              thumbShape: const RoundSliderThumbShape(
                                enabledThumbRadius: 6,
                              ),
                              overlayShape: const RoundSliderOverlayShape(
                                overlayRadius: 14,
                              ),
                              activeTrackColor: t.primaryCtaBg,
                              inactiveTrackColor: Colors.white24,
                              thumbColor: t.primaryCtaBg,
                            ),
                            child: Slider(
                              value: posMs,
                              min: 0,
                              max: maxMs,
                              onChangeStart: (_) => _hideControlsTimer?.cancel(),
                              onChanged: (v) {
                                setState(() {
                                  _sliderPreviewPosition = Duration(
                                    milliseconds: v.round(),
                                  );
                                });
                              },
                              onChangeEnd: (v) {
                                final target = Duration(
                                  milliseconds: v.round(),
                                );
                                setState(() => _sliderPreviewPosition = null);
                                _player.seek(target);
                                _scheduleAutoHideControls();
                              },
                            ),
                          ),
                          Row(
                            children: [
                              IconButton(
                                color: Colors.white,
                                visualDensity: VisualDensity.compact,
                                icon: Icon(
                                  _playing
                                      ? LucideIcons.pause
                                      : LucideIcons.play,
                                  size: 21,
                                ),
                                onPressed: () {
                                  _player.playOrPause();
                                  _scheduleAutoHideControls();
                                },
                              ),
                              if (hasPrev)
                                IconButton(
                                  color: Colors.white,
                                  visualDensity: VisualDensity.compact,
                                  icon: const Icon(
                                    LucideIcons.skipBack,
                                    size: 18,
                                  ),
                                  onPressed: () => _openIndex(_index - 1),
                                ),
                              if (hasNext)
                                IconButton(
                                  color: Colors.white,
                                  visualDensity: VisualDensity.compact,
                                  icon: const Icon(
                                    LucideIcons.skipForward,
                                    size: 18,
                                  ),
                                  onPressed: () => _openIndex(_index + 1),
                                ),
                              const SizedBox(width: 4),
                              Expanded(
                                child: Text(
                                  '${ConsumptionProgress.formatDurationSeconds(posMs / 1000.0)} / ${ConsumptionProgress.formatDurationSeconds(_duration.inMilliseconds / 1000.0)}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 12,
                                    fontFeatures: BakaTokens.tabularFigures,
                                  ),
                                ),
                              ),
                              IconButton(
                                tooltip: _repeatLabel(l10n),
                                color: _repeatMode == PlaybackRepeatMode.off
                                    ? Colors.white70
                                    : t.primaryCtaBg,
                                visualDensity: VisualDensity.compact,
                                icon: Icon(_repeatIcon(), size: 18),
                                onPressed: _cycleRepeatMode,
                              ),
                              IconButton(
                                tooltip: l10n.playerRotateScreen,
                                color: Colors.white,
                                visualDensity: VisualDensity.compact,
                                icon: const Icon(
                                  LucideIcons.rotateCw,
                                  size: 18,
                                ),
                                onPressed: _toggleOrientation,
                              ),
                              IconButton(
                                tooltip: _isFullscreen
                                    ? l10n.playerExitFullscreen
                                    : l10n.playerFullscreen,
                                color: Colors.white,
                                visualDensity: VisualDensity.compact,
                                icon: Icon(
                                  _isFullscreen
                                      ? LucideIcons.minimize2
                                      : LucideIcons.maximize2,
                                  size: 19,
                                ),
                                onPressed: _toggleFullscreen,
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],

            // Unlock pill while screen is locked
            if (!_inPipMode && _locked && _showUnlockButton)
              Positioned(
                left: 14,
                top: 0,
                bottom: 0,
                child: SafeArea(
                  child: Center(
                    child: GestureDetector(
                      onTap: _toggleLock,
                      child: _VideoHudPill(
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              LucideIcons.lock,
                              size: 16,
                              color: t.primaryCtaBg,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              l10n.playerUnlockControls,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        );
      },
    );
  }

  Widget _buildGestureHud(BakaTokens t, AppLocalizations l10n) {
    if (_activeGesture == _VideoGestureKind.seek) {
      final delta = _seekTargetPosition - _seekStartPosition;
      final targetStr = ConsumptionProgress.formatDurationSeconds(
        _seekTargetPosition.inMilliseconds / 1000.0,
      );
      final totalStr = ConsumptionProgress.formatDurationSeconds(
        _duration.inMilliseconds / 1000.0,
      );
      return _VideoHudPill(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '$targetStr / $totalStr',
              style: const TextStyle(
                color: Colors.white,
                fontSize: 16,
                fontWeight: FontWeight.w700,
                fontFeatures: BakaTokens.tabularFigures,
              ),
            ),
            const SizedBox(height: 3),
            Text(
              PlayerGestureMath.formatSignedDelta(delta),
              style: TextStyle(
                color: t.primaryCtaBg,
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                fontFeatures: BakaTokens.tabularFigures,
              ),
            ),
          ],
        ),
      );
    }

    final isBrightness = _activeGesture == _VideoGestureKind.brightness;
    final pct = (_gestureCurrentValue * 100).round().clamp(0, 100);
    final icon = isBrightness
        ? LucideIcons.sun
        : (pct == 0 ? LucideIcons.volumeX : LucideIcons.volume2);

    return _VideoHudPill(
      child: SizedBox(
        width: 150,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(icon, size: 17, color: t.primaryCtaBg),
                const SizedBox(width: 7),
                Text(
                  '${isBrightness ? l10n.playerBrightness : l10n.playerVolume} $pct%',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(3),
              child: LinearProgressIndicator(
                value: _gestureCurrentValue.clamp(0.0, 1.0),
                minHeight: 5,
                backgroundColor: Colors.white24,
                valueColor: AlwaysStoppedAnimation<Color>(t.primaryCtaBg),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Scaffold _buildAudioScaffold(
    BakaTokens t,
    AppLocalizations l10n,
    bool hasPrev,
    bool hasNext,
  ) {
    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        backgroundColor: t.bg,
        foregroundColor: t.ink,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _current.displayName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: t.ink,
                fontSize: 15,
                fontWeight: FontWeight.w700,
              ),
            ),
            if (widget.items.length > 1)
              Text(
                '${_index + 1} / ${widget.items.length}',
                style: TextStyle(
                  color: t.muted,
                  fontSize: 11.5,
                  fontFeatures: BakaTokens.tabularFigures,
                ),
              ),
          ],
        ),
        actions: [
          if (widget.items.length > 1)
            IconButton(
              tooltip: l10n.playerQueueTitle,
              icon: const Icon(LucideIcons.listMusic, size: 19),
              onPressed: _openQueueDrawer,
            ),
          IconButton(
            tooltip: l10n.playerSleepTimer,
            color: (_sleepRemaining != null || _sleepEndOfTrack)
                ? t.primaryCtaBg
                : null,
            icon: const Icon(LucideIcons.timer, size: 19),
            onPressed: _pickSleepTimer,
          ),
          TextButton(
            onPressed: _pickSpeed,
            child: Text(
              '${_speed}x',
              style: TextStyle(
                color: t.primaryCtaBg,
                fontWeight: FontWeight.w700,
                fontFeatures: BakaTokens.tabularFigures,
              ),
            ),
          ),
          if (widget.node.supportsExternalStreamUrl)
            IconButton(
              tooltip: l10n.playerTryExternal,
              icon: const Icon(LucideIcons.externalLink, size: 19),
              onPressed: () => showExternalPlayerSheet(
                context: context,
                node: widget.node,
                resourceId: widget.resourceId,
                item: _current,
                includeBuiltIn: false,
              ),
            ),
        ],
      ),
      body: _errorMessage != null
          ? BakaEmptyState(
              icon: LucideIcons.circleAlert,
              title: l10n.playerErrorTitle,
              subtitle: _errorMessage,
              actionLabel: l10n.retry,
              onAction: () => _openIndex(_index),
            )
          : _buildAudioBody(t, l10n, hasPrev, hasNext),
    );
  }

  Widget _buildAudioBody(
    BakaTokens t,
    AppLocalizations l10n,
    bool hasPrev,
    bool hasNext,
  ) {
    final coverPath = widget.coverPath;
    final effectivePosition = _sliderPreviewPosition ?? _position;
    final maxMs = _duration.inMilliseconds > 0
        ? _duration.inMilliseconds.toDouble()
        : 1.0;
    final posMs =
        effectivePosition.inMilliseconds.clamp(0, maxMs.round()).toDouble();

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
        child: Column(
          children: [
            const Spacer(),
            Container(
              width: 240,
              height: 240,
              decoration: BoxDecoration(
                color: t.surface,
                borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
                border: Border.all(color: t.line),
              ),
              clipBehavior: Clip.antiAlias,
              child: coverPath != null && coverPath.isNotEmpty
                  ? BakaMediaImage(
                      image: widget.node.resolveThumbnail(coverPath, width: 640),
                      fit: BoxFit.cover,
                    )
                  : Center(
                      child: Icon(
                        LucideIcons.music,
                        size: 68,
                        color: t.violet,
                      ),
                    ),
            ),
            const SizedBox(height: 24),
            Text(
              _current.displayName,
              textAlign: TextAlign.center,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: t.ink,
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              widget.resourceTitle,
              textAlign: TextAlign.center,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: t.muted, fontSize: 13.5),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              alignment: WrapAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: t.tint,
                    borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(LucideIcons.headphones, size: 13, color: t.violet),
                      const SizedBox(width: 6),
                      Text(
                        l10n.playerBackgroundAudioBadge,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: t.muted,
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
                if (_sleepRemaining != null || _sleepEndOfTrack)
                  GestureDetector(
                    onTap: _pickSleepTimer,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: t.primaryCtaBg.withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                        border: Border.all(
                          color: t.primaryCtaBg.withValues(alpha: 0.5),
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            LucideIcons.timer,
                            size: 13,
                            color: t.primaryCtaBg,
                          ),
                          const SizedBox(width: 5),
                          Text(
                            _formatSleepBadge(l10n),
                            style: TextStyle(
                              color: t.primaryCtaBg,
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              fontFeatures: BakaTokens.tabularFigures,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 20),
            Slider(
              value: posMs,
              min: 0,
              max: maxMs,
              onChanged: (v) {
                setState(() {
                  _sliderPreviewPosition = Duration(milliseconds: v.round());
                });
              },
              onChangeEnd: (v) {
                final target = Duration(milliseconds: v.round());
                setState(() => _sliderPreviewPosition = null);
                _player.seek(target);
                _syncAudioSession();
              },
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  ConsumptionProgress.formatDurationSeconds(posMs / 1000.0),
                  style: TextStyle(
                    color: t.muted,
                    fontSize: 12,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
                Text(
                  ConsumptionProgress.formatDurationSeconds(
                    _duration.inMilliseconds / 1000.0,
                  ),
                  style: TextStyle(
                    color: t.muted,
                    fontSize: 12,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                IconButton(
                  iconSize: 26,
                  color: hasPrev ? t.ink : t.muted.withValues(alpha: 0.4),
                  icon: const Icon(LucideIcons.skipBack),
                  onPressed: hasPrev ? () => _openIndex(_index - 1) : null,
                ),
                const SizedBox(width: 8),
                IconButton(
                  iconSize: 24,
                  color: t.text,
                  icon: const Icon(LucideIcons.rotateCcw),
                  onPressed: () {
                    final target = _position - const Duration(seconds: 15);
                    _player.seek(target.isNegative ? Duration.zero : target);
                    _syncAudioSession();
                  },
                ),
                const SizedBox(width: 14),
                GestureDetector(
                  onTap: _player.playOrPause,
                  child: ClipPath(
                    clipper: const BakaPixelCutClipper(step: 2),
                    child: Container(
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(
                        color: t.primaryCtaBg,
                        border: Border(
                          bottom: BorderSide(
                            color: t.primaryCtaBevel,
                            width: 3,
                          ),
                        ),
                      ),
                      child: Icon(
                        _playing ? LucideIcons.pause : LucideIcons.play,
                        color: t.primaryCtaInk,
                        size: 28,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 14),
                IconButton(
                  iconSize: 24,
                  color: t.text,
                  icon: const Icon(LucideIcons.rotateCw),
                  onPressed: () {
                    final target = _position + const Duration(seconds: 15);
                    _player.seek(
                      _duration > Duration.zero && target > _duration
                          ? _duration
                          : target,
                    );
                    _syncAudioSession();
                  },
                ),
                const SizedBox(width: 8),
                IconButton(
                  iconSize: 26,
                  color: hasNext ? t.ink : t.muted.withValues(alpha: 0.4),
                  icon: const Icon(LucideIcons.skipForward),
                  onPressed: hasNext ? () => _openIndex(_index + 1) : null,
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                BakaChip(
                  label: _repeatLabel(l10n),
                  icon: _repeatIcon(),
                  selected: _repeatMode != PlaybackRepeatMode.off,
                  onTap: _cycleRepeatMode,
                ),
                if (widget.items.length > 1) ...[
                  const SizedBox(width: 8),
                  BakaChip(
                    label: '${l10n.playerQueueTitle} (${widget.items.length})',
                    icon: LucideIcons.listMusic,
                    onTap: _openQueueDrawer,
                  ),
                ],
              ],
            ),
            const Spacer(),
          ],
        ),
      ),
    );
  }
}

class _VideoHudPill extends StatelessWidget {
  const _VideoHudPill({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.72),
        borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
        border: Border.all(color: Colors.white.withValues(alpha: 0.14)),
      ),
      child: child,
    );
  }
}

class _OverlayIconCircle extends StatelessWidget {
  const _OverlayIconCircle({
    required this.icon,
    required this.tooltip,
    required this.onTap,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: Material(
        color: Colors.black.withValues(alpha: 0.56),
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Icon(icon, size: 18, color: Colors.white),
          ),
        ),
      ),
    );
  }
}
