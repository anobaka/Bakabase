import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/analytics.dart';
import '../../core/generated/server_constants.dart';
import '../../core/models.dart';
import '../../core/node_client.dart';
import '../../core/preferences.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Multi-mode comic / gallery reader (`ltr`, `rtl`, `webtoon`) supporting both
/// remote HTTP streams (with stable `cacheKey`) and local files / `.zip`/`.cbz`
/// archives completely offline.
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
  Timer? _saveDebounce;
  late final AnalyticsBinding? _analytics = widget.node.analytics;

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

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.pages.isNotEmpty) {
        _precacheAround(_index);
      }
    });
  }

  @override
  void dispose() {
    _saveDebounce?.cancel();
    _persistProgress();
    _pageController.dispose();
    _webtoonScroll.dispose();
    super.dispose();
  }

  BakaImageRef _imageAt(int index) =>
      widget.node.resolveImageItem(widget.pages[index]);

  void _precacheAround(int index) {
    for (final neighbor in [index - 1, index + 1, index + 2]) {
      if (neighbor >= 0 && neighbor < widget.pages.length) {
        precacheImage(_imageAt(neighbor).toImageProvider(), context);
      }
    }
  }

  void _onPageChanged(int index) {
    if (index == _index) return;
    setState(() => _index = index);
    _precacheAround(index);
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

  void _setMode(String mode) {
    if (mode == _mode) return;
    setState(() {
      _mode = mode;
      if (mode != 'webtoon') {
        _pageController.dispose();
        _pageController = PageController(initialPage: _index);
      }
    });
    ref.read(mobilePreferencesProvider.notifier).setDefaultReaderMode(mode);
    _scheduleProgressSave();
  }

  void _jumpToPage(int target) {
    final clamped = target.clamp(0, widget.pages.length - 1);
    setState(() => _index = clamped);
    if (_mode != 'webtoon' && _pageController.hasClients) {
      _pageController.jumpToPage(clamped);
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

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        fit: StackFit.expand,
        children: [
          GestureDetector(
            onTap: () => setState(() => _chromeVisible = !_chromeVisible),
            child: _mode == 'webtoon'
                ? _buildWebtoonBody()
                : _buildPagedBody(),
          ),
          AnimatedPositioned(
            duration: BakaTokens.motion(context),
            top: _chromeVisible ? 0 : -110,
            left: 0,
            right: 0,
            child: Container(
              color: Colors.black.withValues(alpha: 0.82),
              padding: EdgeInsets.only(
                top: MediaQuery.paddingOf(context).top + 4,
                bottom: 8,
                left: 6,
                right: 12,
              ),
              child: Row(
                children: [
                  IconButton(
                    icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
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
                          '${_index + 1} / ${widget.pages.length}',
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
                ],
              ),
            ),
          ),
          AnimatedPositioned(
            duration: BakaTokens.motion(context),
            bottom: _chromeVisible ? 0 : -180,
            left: 0,
            right: 0,
            child: Container(
              color: Colors.black.withValues(alpha: 0.86),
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
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPagedBody() {
    return PageView.builder(
      controller: _pageController,
      reverse: _mode == 'rtl',
      itemCount: widget.pages.length,
      onPageChanged: _onPageChanged,
      itemBuilder: (context, index) => InteractiveViewer(
        maxScale: 5,
        child: Center(
          child: BakaMediaImage(
            image: _imageAt(index),
            fit: BoxFit.contain,
            onDecoded: () => _recordOpenedIfNeeded(index),
            placeholder: const CircularProgressIndicator(strokeWidth: 2),
            errorWidget: const Icon(
              LucideIcons.imageOff,
              color: Colors.white54,
              size: 44,
            ),
          ),
        ),
      ),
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
