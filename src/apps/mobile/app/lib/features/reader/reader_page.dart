import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/analytics.dart';
import '../../core/generated/server_constants.dart';
import '../../core/models.dart';
import '../../core/native_platform.dart';
import '../../core/node_client.dart';
import '../../core/preferences.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Multi-mode comic / gallery reader (`ltr`, `rtl`, `webtoon`) with P2 mobile
/// ergonomics:
/// - Immersive fullscreen system UI toggle synced with top/bottom chrome
/// - 3-zone tap navigation (left/right page turn, center toggle chrome)
/// - Double-tap zoom (1x ↔ 2.5x) with PageView swipe lock while zoomed
/// - Double-page spread mode (manual toggle + wide-screen friendly)
/// - Hardware volume key paging on Android (toggleable in top bar)
class ReaderPage extends ConsumerStatefulWidget {
  const ReaderPage({
    super.key,
    required this.node,
    required this.resourceId,
    required this.title,
    required this.pages,
    this.chapterKey,
    this.initialIndex = 0,
    this.initialReadingMode,
  });

  final BakabaseNodeClient node;
  final int resourceId;
  final String title;
  final List<ResourceMediaItem> pages;
  final String? chapterKey;
  final int initialIndex;
  final String? initialReadingMode;

  @override
  ConsumerState<ReaderPage> createState() => _ReaderPageState();
}

class _ReaderPageState extends ConsumerState<ReaderPage> {
  late PageController _pageController;
  final ScrollController _webtoonScroll = ScrollController();
  late int _index;
  late String _mode;
  bool _chromeVisible = true;
  bool _opened = false;
  bool _doublePage = false;
  bool _userPickedSpread = false;
  bool _volumeKeyPaging = true;
  bool _isZoomed = false;
  Timer? _saveDebounce;
  StreamSubscription<VolumeKeyDirection>? _volumeSub;
  late final AnalyticsBinding? _analytics = widget.node.analytics;

  List<List<int>> get _spreads => ReaderSpreadLayout.buildSpreads(
    widget.pages.length,
    doublePage: _mode != 'webtoon' && _doublePage,
  );

  int get _currentSpreadIndex =>
      ReaderSpreadLayout.spreadIndexForPage(_spreads, _index);

  @override
  void initState() {
    super.initState();
    _index = widget.initialIndex.clamp(
      0,
      widget.pages.isEmpty ? 0 : widget.pages.length - 1,
    );
    _mode = widget.initialReadingMode ??
        ref.read(mobilePreferencesProvider).defaultReaderMode;
    _pageController = PageController(initialPage: _index);

    unawaited(NativePlatformBridge.instance.setVolumeKeyPaging(_volumeKeyPaging));
    _volumeSub = NativePlatformBridge.instance.volumeKeyEvents.listen(
      _onVolumeKey,
    );

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.pages.isNotEmpty) {
        _precacheAround(_index);
      }
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_userPickedSpread && _mode != 'webtoon') {
      final isWide = MediaQuery.sizeOf(context).width >= 680;
      if (isWide != _doublePage) {
        _applyDoublePage(isWide, userAction: false);
      }
    }
  }

  @override
  void dispose() {
    _volumeSub?.cancel();
    unawaited(NativePlatformBridge.instance.setVolumeKeyPaging(false));
    unawaited(SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge));
    _saveDebounce?.cancel();
    _persistProgress();
    _pageController.dispose();
    _webtoonScroll.dispose();
    super.dispose();
  }

  void _setChromeVisible(bool visible) {
    if (_chromeVisible == visible) return;
    setState(() => _chromeVisible = visible);
    unawaited(
      SystemChrome.setEnabledSystemUIMode(
        visible ? SystemUiMode.edgeToEdge : SystemUiMode.immersiveSticky,
      ),
    );
  }

  void _onVolumeKey(VolumeKeyDirection direction) {
    if (!mounted || !_volumeKeyPaging || widget.pages.isEmpty) return;
    if (direction == VolumeKeyDirection.down) {
      _stepForward();
    } else {
      _stepBackward();
    }
  }

  void _stepForward() {
    if (_mode == 'webtoon') {
      if (_webtoonScroll.hasClients) {
        final delta = MediaQuery.sizeOf(context).height * 0.78;
        final target = (_webtoonScroll.offset + delta).clamp(
          0.0,
          _webtoonScroll.position.maxScrollExtent,
        );
        _webtoonScroll.animateTo(
          target,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
      return;
    }
    final nextSpread = _currentSpreadIndex + 1;
    if (nextSpread < _spreads.length) {
      _jumpToSpread(nextSpread, animate: true);
    }
  }

  void _stepBackward() {
    if (_mode == 'webtoon') {
      if (_webtoonScroll.hasClients) {
        final delta = MediaQuery.sizeOf(context).height * 0.78;
        final target = (_webtoonScroll.offset - delta).clamp(
          0.0,
          _webtoonScroll.position.maxScrollExtent,
        );
        _webtoonScroll.animateTo(
          target,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
      return;
    }
    final prevSpread = _currentSpreadIndex - 1;
    if (prevSpread >= 0) {
      _jumpToSpread(prevSpread, animate: true);
    }
  }

  void _handleTapAt(double localDx, double surfaceWidth) {
    if (_isZoomed) {
      _setChromeVisible(!_chromeVisible);
      return;
    }
    final ratio = surfaceWidth > 0 ? localDx / surfaceWidth : 0.5;
    if (ratio < 0.30) {
      if (_mode == 'rtl') {
        _stepForward();
      } else {
        _stepBackward();
      }
    } else if (ratio > 0.70) {
      if (_mode == 'rtl') {
        _stepBackward();
      } else {
        _stepForward();
      }
    } else {
      _setChromeVisible(!_chromeVisible);
    }
  }

  BakaImageRef _imageAt(int index) =>
      widget.node.resolveImageItem(widget.pages[index]);

  void _precacheAround(int index) {
    for (final neighbor in [index - 1, index + 1, index + 2, index + 3]) {
      if (neighbor >= 0 && neighbor < widget.pages.length) {
        precacheImage(_imageAt(neighbor).toImageProvider(), context);
      }
    }
  }

  void _onSpreadChanged(int spreadIdx) {
    final spreads = _spreads;
    if (spreadIdx < 0 || spreadIdx >= spreads.length) return;
    final pageIdx = spreads[spreadIdx].first;
    setState(() {
      _index = pageIdx;
      _isZoomed = false;
    });
    _precacheAround(pageIdx);
    _scheduleProgressSave();
  }

  void _scheduleProgressSave() {
    _saveDebounce?.cancel();
    _saveDebounce = Timer(const Duration(milliseconds: 900), _persistProgress);
  }

  void _persistProgress() {
    if (widget.pages.isEmpty) return;
    final completed = _index >= widget.pages.length - 1;
    final progress = ConsumptionProgress(
      resourceId: widget.resourceId,
      itemKey: widget.chapterKey ?? widget.pages[_index].key,
      mediaType: MediaType.image,
      pageIndex: _index,
      totalPages: widget.pages.length,
      readingMode: _mode,
      completed: completed,
    );
    unawaited(
      widget.node.saveConsumptionProgress(progress).catchError((_) => progress),
    );
  }

  void _applyDoublePage(bool nextDouble, {required bool userAction}) {
    if (userAction) _userPickedSpread = true;
    final nextSpreads = ReaderSpreadLayout.buildSpreads(
      widget.pages.length,
      doublePage: _mode != 'webtoon' && nextDouble,
    );
    final nextSpreadIdx = ReaderSpreadLayout.spreadIndexForPage(
      nextSpreads,
      _index,
    );
    setState(() {
      _doublePage = nextDouble;
      _isZoomed = false;
      if (_mode != 'webtoon') {
        _pageController.dispose();
        _pageController = PageController(initialPage: nextSpreadIdx);
      }
    });
  }

  void _setMode(String mode) {
    if (mode == _mode) return;
    final nextSpreads = ReaderSpreadLayout.buildSpreads(
      widget.pages.length,
      doublePage: mode != 'webtoon' && _doublePage,
    );
    final targetSpread = ReaderSpreadLayout.spreadIndexForPage(
      nextSpreads,
      _index,
    );
    setState(() {
      _mode = mode;
      _isZoomed = false;
      if (mode != 'webtoon') {
        _pageController.dispose();
        _pageController = PageController(initialPage: targetSpread);
      }
    });
    ref.read(mobilePreferencesProvider.notifier).setDefaultReaderMode(mode);
    _scheduleProgressSave();
  }

  void _jumpToSpread(int spreadIdx, {bool animate = false}) {
    final spreads = _spreads;
    if (spreads.isEmpty) return;
    final clamped = spreadIdx.clamp(0, spreads.length - 1);
    final pageIdx = spreads[clamped].first;
    setState(() {
      _index = pageIdx;
      _isZoomed = false;
    });
    if (_mode != 'webtoon' && _pageController.hasClients) {
      if (animate) {
        _pageController.animateToPage(
          clamped,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      } else {
        _pageController.jumpToPage(clamped);
      }
    }
    _precacheAround(pageIdx);
    _scheduleProgressSave();
  }

  void _jumpToPage(int target) {
    final clamped = target.clamp(0, widget.pages.length - 1);
    setState(() {
      _index = clamped;
      _isZoomed = false;
    });
    if (_mode != 'webtoon' && _pageController.hasClients) {
      final spreadIdx = ReaderSpreadLayout.spreadIndexForPage(
        _spreads,
        clamped,
      );
      _pageController.jumpToPage(spreadIdx);
    }
    _precacheAround(clamped);
    _scheduleProgressSave();
  }

  void _recordOpenedIfNeeded(int index) {
    if (_opened || index != _index) return;
    _opened = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _analytics?.capture('reader_opened', {
        'media_kind': 'image',
        'page_count_bucket': MobileAnalytics.countBucket(widget.pages.length),
      });
      unawaited(
        widget.node
            .markPlayed(
              widget.resourceId,
              item: widget.chapterKey ?? widget.pages.first.key,
            )
            .catchError((_) {}),
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    if (widget.pages.isEmpty) {
      return Scaffold(
        backgroundColor: Colors.black,
        appBar: AppBar(
          backgroundColor: Colors.black,
          foregroundColor: Colors.white,
          title: Text(widget.title),
        ),
        body: BakaEmptyState(title: l10n.noPlayableFiles),
      );
    }

    final spreads = _spreads;
    final activeSpread =
        _mode == 'webtoon' || spreads.isEmpty
            ? <int>[_index]
            : spreads[_currentSpreadIndex.clamp(0, spreads.length - 1)];
    final pageRangeLabel = activeSpread.length == 2
        ? '${activeSpread.first + 1}-${activeSpread.last + 1} / ${widget.pages.length}'
        : '${_index + 1} / ${widget.pages.length}';

    return Scaffold(
      backgroundColor: Colors.black,
      body: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth;
          return Stack(
            fit: StackFit.expand,
            children: [
              _mode == 'webtoon'
                  ? GestureDetector(
                      behavior: HitTestBehavior.translucent,
                      onTapUp: (d) => _handleTapAt(d.localPosition.dx, width),
                      child: _buildWebtoonBody(),
                    )
                  : _buildPagedBody(spreads, width),

              // Top overlay chrome
              AnimatedPositioned(
                duration: BakaTokens.motion(context),
                top: _chromeVisible ? 0 : -120,
                left: 0,
                right: 0,
                child: Container(
                  color: Colors.black.withValues(alpha: 0.84),
                  padding: EdgeInsets.only(
                    top: MediaQuery.paddingOf(context).top + 4,
                    bottom: 8,
                    left: 6,
                    right: 8,
                  ),
                  child: Row(
                    children: [
                      IconButton(
                        icon: const Icon(
                          LucideIcons.arrowLeft,
                          color: Colors.white,
                        ),
                        onPressed: () => Navigator.of(context).pop(),
                      ),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              widget.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 14.5,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            Text(
                              pageRangeLabel,
                              style: TextStyle(
                                color: t.primaryCtaBg,
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                fontFeatures: BakaTokens.tabularFigures,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (_mode != 'webtoon' && widget.pages.length > 1)
                        IconButton(
                          tooltip: _doublePage
                              ? l10n.readerDoublePage
                              : l10n.readerSinglePage,
                          icon: Icon(
                            _doublePage
                                ? LucideIcons.columns2
                                : LucideIcons.rectangleVertical,
                            size: 19,
                            color: _doublePage
                                ? t.primaryCtaBg
                                : Colors.white70,
                          ),
                          onPressed: () =>
                              _applyDoublePage(!_doublePage, userAction: true),
                        ),
                      if (NativePlatformBridge.instance.isAndroid)
                        IconButton(
                          tooltip: l10n.readerVolumeKeys,
                          icon: Icon(
                            _volumeKeyPaging
                                ? LucideIcons.volume2
                                : LucideIcons.volumeX,
                            size: 19,
                            color: _volumeKeyPaging
                                ? t.primaryCtaBg
                                : Colors.white54,
                          ),
                          onPressed: () {
                            final next = !_volumeKeyPaging;
                            setState(() => _volumeKeyPaging = next);
                            unawaited(
                              NativePlatformBridge.instance.setVolumeKeyPaging(
                                next,
                              ),
                            );
                          },
                        ),
                    ],
                  ),
                ),
              ),

              // Bottom overlay chrome
              AnimatedPositioned(
                duration: BakaTokens.motion(context),
                bottom: _chromeVisible ? 0 : -210,
                left: 0,
                right: 0,
                child: Container(
                  color: Colors.black.withValues(alpha: 0.88),
                  padding: EdgeInsets.fromLTRB(
                    16,
                    10,
                    16,
                    MediaQuery.paddingOf(context).bottom + 12,
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (widget.pages.length > 1)
                        Row(
                          children: [
                            Text(
                              '${_index + 1}',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 12,
                                fontFeatures: BakaTokens.tabularFigures,
                              ),
                            ),
                            Expanded(
                              child: Slider(
                                value: _index.toDouble(),
                                min: 0,
                                max: (widget.pages.length - 1).toDouble(),
                                divisions: widget.pages.length - 1,
                                onChanged: (v) => _jumpToPage(v.round()),
                              ),
                            ),
                            Text(
                              '${widget.pages.length}',
                              style: const TextStyle(
                                color: Colors.white70,
                                fontSize: 12,
                                fontFeatures: BakaTokens.tabularFigures,
                              ),
                            ),
                          ],
                        ),
                      const SizedBox(height: 6),
                      BakaSegmentedControl<String>(
                        value: _mode,
                        onChanged: _setMode,
                        segments: [
                          ('ltr', l10n.readerModeLtr),
                          ('rtl', l10n.readerModeRtl),
                          ('webtoon', l10n.readerModeWebtoon),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        l10n.readerTapZonesHint,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Colors.white54,
                          fontSize: 10.5,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildPagedBody(List<List<int>> spreads, double surfaceWidth) {
    return PageView.builder(
      controller: _pageController,
      reverse: _mode == 'rtl',
      physics: _isZoomed
          ? const NeverScrollableScrollPhysics()
          : const PageScrollPhysics(),
      itemCount: spreads.length,
      onPageChanged: _onSpreadChanged,
      itemBuilder: (context, spreadIdx) {
        final pageIndices = spreads[spreadIdx];
        final ordered = _mode == 'rtl' && pageIndices.length == 2
            ? [pageIndices[1], pageIndices[0]]
            : pageIndices;
        return _ZoomableSpreadView(
          key: ValueKey('${_mode}_${_doublePage}_$spreadIdx'),
          onTapAt: (dx) => _handleTapAt(dx, surfaceWidth),
          onZoomChanged: (zoomed) {
            if (_isZoomed != zoomed && mounted) {
              setState(() => _isZoomed = zoomed);
            }
          },
          child: ordered.length == 1
              ? Center(
                  child: BakaMediaImage(
                    image: _imageAt(ordered.first),
                    fit: BoxFit.contain,
                    onDecoded: () => _recordOpenedIfNeeded(ordered.first),
                    placeholder: const CircularProgressIndicator(
                      strokeWidth: 2,
                    ),
                    errorWidget: const Icon(
                      LucideIcons.imageOff,
                      color: Colors.white54,
                      size: 44,
                    ),
                  ),
                )
              : Row(
                  children: [
                    for (final pIdx in ordered)
                      Expanded(
                        child: BakaMediaImage(
                          image: _imageAt(pIdx),
                          fit: BoxFit.contain,
                          onDecoded: () => _recordOpenedIfNeeded(pIdx),
                          placeholder: const Center(
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                          errorWidget: const Center(
                            child: Icon(
                              LucideIcons.imageOff,
                              color: Colors.white54,
                              size: 36,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
        );
      },
    );
  }

  Widget _buildWebtoonBody() {
    return NotificationListener<ScrollNotification>(
      onNotification: (notification) {
        if (notification is ScrollEndNotification &&
            _webtoonScroll.hasClients &&
            widget.pages.length > 1) {
          final maxExtent = _webtoonScroll.position.maxScrollExtent;
          if (maxExtent > 0) {
            final ratio = (_webtoonScroll.offset / maxExtent).clamp(0.0, 1.0);
            final approx = (ratio * (widget.pages.length - 1)).round();
            if (approx != _index) {
              setState(() => _index = approx);
              _scheduleProgressSave();
            }
          }
        }
        return false;
      },
      child: ListView.builder(
        controller: _webtoonScroll,
        itemCount: widget.pages.length,
        itemBuilder: (context, index) => BakaMediaImage(
          image: _imageAt(index),
          fit: BoxFit.fitWidth,
          width: MediaQuery.sizeOf(context).width,
          onDecoded: () => _recordOpenedIfNeeded(index),
          placeholder: const SizedBox(
            height: 360,
            child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
          ),
          errorWidget: const SizedBox(
            height: 240,
            child: Center(
              child: Icon(
                LucideIcons.imageOff,
                color: Colors.white54,
                size: 40,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ZoomableSpreadView extends StatefulWidget {
  const _ZoomableSpreadView({
    super.key,
    required this.child,
    required this.onTapAt,
    required this.onZoomChanged,
  });

  final Widget child;
  final void Function(double localDx) onTapAt;
  final ValueChanged<bool> onZoomChanged;

  @override
  State<_ZoomableSpreadView> createState() => _ZoomableSpreadViewState();
}

class _ZoomableSpreadViewState extends State<_ZoomableSpreadView> {
  final TransformationController _transform = TransformationController();
  Offset? _doubleTapPosition;

  @override
  void initState() {
    super.initState();
    _transform.addListener(_notifyScale);
  }

  @override
  void dispose() {
    _transform.removeListener(_notifyScale);
    _transform.dispose();
    super.dispose();
  }

  void _notifyScale() {
    final scale = _transform.value.getMaxScaleOnAxis();
    widget.onZoomChanged(scale > 1.05);
  }

  void _handleDoubleTap() {
    final scale = _transform.value.getMaxScaleOnAxis();
    if (scale > 1.05) {
      _transform.value = Matrix4.identity();
      return;
    }
    final pos = _doubleTapPosition ?? Offset.zero;
    const zoom = 2.5;
    final matrix = Matrix4.identity()
      ..translateByDouble(-pos.dx * (zoom - 1), -pos.dy * (zoom - 1), 0, 1)
      ..scaleByDouble(zoom, zoom, 1, 1);
    _transform.value = matrix;
  }

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.translucent,
      onTapUp: (d) => widget.onTapAt(d.localPosition.dx),
      onDoubleTapDown: (d) => _doubleTapPosition = d.localPosition,
      onDoubleTap: _handleDoubleTap,
      child: InteractiveViewer(
        transformationController: _transform,
        minScale: 1.0,
        maxScale: 5.0,
        child: widget.child,
      ),
    );
  }
}
