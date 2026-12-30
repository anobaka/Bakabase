import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/api_client.dart';
import '../../core/generated/server_constants.dart';
import '../../core/models.dart';
import '../../core/node_client.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../resource/resource_page.dart';

class _TriageRecord {
  const _TriageRecord({required this.resource, required this.sentFeedback});

  final ResourceSummary resource;
  final bool sentFeedback;
}

/// Mobile-native Preference Triage deck (C3): streams top-scoring unplayed
/// resources from the server's Preference Engine and lets the user swipe or tap
/// Like / Pass / Watch Later / Undo in one hand.
class PreferenceTriagePage extends ConsumerStatefulWidget {
  const PreferenceTriagePage({super.key, required this.node});

  final RemoteNodeClient node;

  @override
  ConsumerState<PreferenceTriagePage> createState() =>
      _PreferenceTriagePageState();
}

class _PreferenceTriagePageState extends ConsumerState<PreferenceTriagePage> {
  final List<ResourceSummary> _queue = [];
  final List<_TriageRecord> _history = [];
  final Map<int, ResourcePreferenceDiagnosis?> _diagnosisCache = {};

  int _page = 0;
  bool _hasMore = true;
  bool _unplayedOnly = true;
  bool _loading = true;
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadMore();
  }

  Future<void> _loadMore() async {
    if (!_hasMore && _queue.isNotEmpty) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final nextPage = _page + 1;
      var result = await widget.node.search(
        unplayedOnly: _unplayedOnly,
        page: nextPage,
        pageSize: 24,
        sortProperty: ResourceSearchSortableProperty.preferenceScore,
        sortAsc: false,
      );
      // Fallback to all resources if unplayed queue is empty on page 1.
      if (result.resources.isEmpty && nextPage == 1 && _unplayedOnly) {
        _unplayedOnly = false;
        result = await widget.node.search(
          unplayedOnly: false,
          page: 1,
          pageSize: 24,
          sortProperty: ResourceSearchSortableProperty.preferenceScore,
          sortAsc: false,
        );
      }
      if (!mounted) return;
      final existingIds = {
        ..._queue.map((r) => r.id),
        ..._history.map((h) => h.resource.id),
      };
      setState(() {
        _page = result.page;
        _hasMore = result.hasMore;
        _queue.addAll(
          result.resources.where((r) => !existingIds.contains(r.id)),
        );
        _loading = false;
      });
      _prefetchTopDiagnosis();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  void _prefetchTopDiagnosis() {
    if (_queue.isEmpty) return;
    final top = _queue.first;
    if (_diagnosisCache.containsKey(top.id)) return;
    _diagnosisCache[top.id] = null;
    widget.node
        .preferenceDiagnosis(top.id)
        .then((list) {
          if (!mounted) return;
          setState(() {
            _diagnosisCache[top.id] = list.firstOrNull;
          });
        })
        .catchError((_) {});
  }

  Future<void> _submitVerdict(int verdict) async {
    if (_queue.isEmpty || _submitting) return;
    final current = _queue.first;
    setState(() => _submitting = true);
    try {
      await widget.node.recordPreferenceFeedback(
        resourceId: current.id,
        verdict: verdict,
      );
      if (verdict > 0 && !current.isLiked) {
        await widget.node.incrementLike(current.id).catchError((_) => 1);
      }
      if (!mounted) return;
      setState(() {
        _queue.removeAt(0);
        _history.add(_TriageRecord(resource: current, sentFeedback: true));
        _submitting = false;
      });
      _prefetchTopDiagnosis();
      if (_queue.length <= 4 && _hasMore) {
        _loadMore();
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  Future<void> _watchLater() async {
    if (_queue.isEmpty || _submitting) return;
    final current = _queue.first;
    setState(() => _submitting = true);
    try {
      if (!current.pinned) {
        await widget.node.pinResource(current.id, true).catchError((_) {});
      }
      if (!mounted) return;
      setState(() {
        _queue.removeAt(0);
        _history.add(_TriageRecord(resource: current, sentFeedback: false));
        _submitting = false;
      });
      _prefetchTopDiagnosis();
      if (_queue.length <= 4 && _hasMore) {
        _loadMore();
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _undo() async {
    if (_history.isEmpty || _submitting) return;
    final l10n = AppLocalizations.of(context)!;
    final last = _history.last;
    setState(() => _submitting = true);
    try {
      if (last.sentFeedback) {
        await widget.node.revokePreferenceFeedback(last.resource.id);
      }
      if (!mounted) return;
      setState(() {
        _history.removeLast();
        _queue.insert(0, last.resource);
        _submitting = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.preferenceFeedbackUndone)),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        title: Text(l10n.preferenceTriageTitle),
        actions: [
          if (_history.isNotEmpty)
            IconButton(
              tooltip: l10n.preferenceUndoAction,
              icon: const Icon(LucideIcons.undo2, size: 19),
              onPressed: _submitting ? null : _undo,
            ),
        ],
      ),
      body: SafeArea(
        child: _loading && _queue.isEmpty
            ? const Center(child: CircularProgressIndicator())
            : _error != null && _queue.isEmpty
            ? BakaEmptyState(
                icon: LucideIcons.circleAlert,
                title: _error!,
                actionLabel: l10n.retry,
                onAction: _loadMore,
              )
            : _queue.isEmpty
            ? BakaEmptyState(
                icon: LucideIcons.sparkles,
                title: l10n.preferenceTriageEmpty,
              )
            : _buildTriageDeck(t, l10n, _queue.first),
      ),
    );
  }

  Widget _buildTriageDeck(
    BakaTokens t,
    AppLocalizations l10n,
    ResourceSummary item,
  ) {
    final diagnosis = _diagnosisCache[item.id];
    final scorePct = diagnosis != null
        ? diagnosis.scorePercent
        : (item.preferenceScore != null
              ? (item.preferenceScore! <= 1.0
                        ? item.preferenceScore! * 100
                        : item.preferenceScore!)
                    .round()
                    .clamp(0, 100)
              : null);
    final cover = item.covers.firstOrNull;

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
      child: Column(
        children: [
          Expanded(
            child: Dismissible(
              key: ValueKey('triage_${item.id}'),
              direction: _submitting
                  ? DismissDirection.none
                  : DismissDirection.horizontal,
              confirmDismiss: (direction) async {
                if (direction == DismissDirection.startToEnd) {
                  await _submitVerdict(1);
                } else {
                  await _submitVerdict(-1);
                }
                return false; // State mutation already popped the top item.
              },
              background: _SwipeHintBackdrop(
                alignment: Alignment.centerLeft,
                color: t.success,
                icon: LucideIcons.heart,
                label: l10n.preferenceLikeAction,
              ),
              secondaryBackground: _SwipeHintBackdrop(
                alignment: Alignment.centerRight,
                color: t.danger,
                icon: LucideIcons.thumbsDown,
                label: l10n.preferenceDislikeAction,
              ),
              child: BakaSurface(
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) =>
                        ResourcePage(node: widget.node, resource: item),
                  ),
                ),
                radius: BakaTokens.radiusLg,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          BakaMediaImage(
                            image: cover != null
                                ? widget.node.resolveThumbnail(
                                    cover,
                                    width: 720,
                                  )
                                : null,
                            fit: BoxFit.cover,
                          ),
                          if (scorePct != null)
                            Positioned(
                              top: 10,
                              left: 10,
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 9,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: Colors.black.withValues(alpha: 0.78),
                                  borderRadius: BorderRadius.circular(
                                    BakaTokens.radiusSm,
                                  ),
                                  border: Border.all(
                                    color: t.primaryCtaBg.withValues(
                                      alpha: 0.7,
                                    ),
                                  ),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      LucideIcons.sparkles,
                                      size: 13,
                                      color: t.primaryCtaBg,
                                    ),
                                    const SizedBox(width: 5),
                                    Text(
                                      l10n.preferenceMatchScore(scorePct),
                                      style: const TextStyle(
                                        color: Colors.white,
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
                    ),
                    Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            item.title,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: t.ink,
                              fontSize: 16,
                              fontWeight: FontWeight.w800,
                              height: 1.25,
                            ),
                          ),
                          if (item.primaryLibraryName != null) ...[
                            const SizedBox(height: 4),
                            Text(
                              item.primaryLibraryName!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(color: t.muted, fontSize: 12.5),
                            ),
                          ],
                          if (diagnosis != null &&
                              diagnosis.reasons.isNotEmpty) ...[
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: [
                                for (final reason in diagnosis.reasons.take(3))
                                  BakaChip(label: reason),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: BakaButton(
                  label: l10n.preferenceDislikeAction,
                  icon: LucideIcons.thumbsDown,
                  intent: BakaButtonIntent.secondary,
                  size: BakaButtonSize.md,
                  onPressed: _submitting ? null : () => _submitVerdict(-1),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: BakaButton(
                  label: l10n.preferenceWatchLaterAction,
                  icon: LucideIcons.bookmark,
                  intent: BakaButtonIntent.ghost,
                  size: BakaButtonSize.md,
                  onPressed: _submitting ? null : _watchLater,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: BakaButton(
                  label: l10n.preferenceLikeAction,
                  icon: LucideIcons.heart,
                  intent: BakaButtonIntent.primary,
                  size: BakaButtonSize.md,
                  onPressed: _submitting ? null : () => _submitVerdict(1),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SwipeHintBackdrop extends StatelessWidget {
  const _SwipeHintBackdrop({
    required this.alignment,
    required this.color,
    required this.icon,
    required this.label,
  });

  final Alignment alignment;
  final Color color;
  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      alignment: alignment,
      padding: const EdgeInsets.symmetric(horizontal: 24),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
        border: Border.all(color: color.withValues(alpha: 0.5)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: color, size: 22),
          const SizedBox(width: 8),
          Text(
            label,
            style: TextStyle(
              color: color,
              fontSize: 15,
              fontWeight: FontWeight.w800,
            ),
          ),
        ],
      ),
    );
  }
}
