import 'dart:async';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';

import '../../core/generated/server_constants.dart';
import '../../core/models.dart';
import '../../core/node_client.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../../playback/playback_launcher.dart';

/// In-app video & dedicated audio player backed by libmpv (`media_kit`).
/// Works seamlessly for both remote HTTP streams and local offline files.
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

  StreamSubscription<Duration>? _posSub;
  StreamSubscription<Duration>? _durSub;
  StreamSubscription<bool>? _playSub;
  StreamSubscription<String>? _errSub;
  StreamSubscription<bool>? _completedSub;
  Timer? _progressTimer;

  ResourceMediaItem get _current => widget.items[_index];

  @override
  void initState() {
    super.initState();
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
    });

    _playSub = _player.stream.playing.listen((playing) {
      if (mounted) setState(() => _playing = playing);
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
        if (_index + 1 < widget.items.length) {
          _openIndex(_index + 1);
        }
      }
    });

    _progressTimer = Timer.periodic(
      const Duration(seconds: 10),
      (_) => _persistProgress(),
    );

    if (widget.items.isNotEmpty) {
      _openIndex(_index);
    }
  }

  @override
  void dispose() {
    _progressTimer?.cancel();
    _persistProgress();
    _posSub?.cancel();
    _durSub?.cancel();
    _playSub?.cancel();
    _errSub?.cancel();
    _completedSub?.cancel();
    _player.dispose();
    super.dispose();
  }

  Future<void> _openIndex(int index) async {
    setState(() {
      _index = index;
      _errorMessage = null;
      _activeSidecarKey = null;
      _position = Duration.zero;
      _duration = Duration.zero;
    });

    final item = widget.items[index];
    final target = await widget.node.resolvePlayableUrl(item);
    if (!mounted) return;
    await _player.open(
      Media(target, httpHeaders: widget.node.mediaHeaders),
    );
    await _player.setRate(_speed);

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

  Future<void> _pickSpeed() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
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
  }

  Future<void> _pickTracks() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    final tracks = _player.state.tracks;
    final activeSub = _player.state.track.subtitle;
    final activeAudio = _player.state.track.audio;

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
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;
    final hasPrev = _index > 0;
    final hasNext = _index + 1 < widget.items.length;

    return Scaffold(
      backgroundColor: _current.isAudio ? t.bg : Colors.black,
      appBar: AppBar(
        backgroundColor: _current.isAudio ? t.bg : Colors.black,
        foregroundColor: _current.isAudio ? t.ink : Colors.white,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _current.displayName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: _current.isAudio ? t.ink : Colors.white,
                fontSize: 15,
                fontWeight: FontWeight.w700,
              ),
            ),
            if (widget.items.length > 1)
              Text(
                '${_index + 1} / ${widget.items.length}',
                style: TextStyle(
                  color: _current.isAudio ? t.muted : Colors.white70,
                  fontSize: 11.5,
                  fontFeatures: BakaTokens.tabularFigures,
                ),
              ),
          ],
        ),
        actions: [
          if (hasPrev)
            IconButton(
              icon: const Icon(LucideIcons.skipBack, size: 20),
              onPressed: () => _openIndex(_index - 1),
            ),
          if (hasNext)
            IconButton(
              icon: const Icon(LucideIcons.skipForward, size: 20),
              onPressed: () => _openIndex(_index + 1),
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
          if (!_current.isAudio)
            IconButton(
              tooltip: l10n.playerSubtitles,
              icon: const Icon(LucideIcons.captions, size: 20),
              onPressed: _pickTracks,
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
            )
          : _current.isAudio
              ? _buildAudioBody(t, hasPrev, hasNext)
              : Center(child: Video(controller: _controller)),
    );
  }

  Widget _buildAudioBody(BakaTokens t, bool hasPrev, bool hasNext) {
    final coverPath = widget.coverPath;
    final maxMs = _duration.inMilliseconds > 0
        ? _duration.inMilliseconds.toDouble()
        : 1.0;
    final posMs = _position.inMilliseconds.clamp(0, maxMs.round()).toDouble();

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
            const SizedBox(height: 28),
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
            const SizedBox(height: 24),
            Slider(
              value: posMs,
              min: 0,
              max: maxMs,
              onChanged: (v) =>
                  _player.seek(Duration(milliseconds: v.round())),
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
            const Spacer(),
          ],
        ),
      ),
    );
  }
}
