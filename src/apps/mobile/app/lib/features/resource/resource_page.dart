import 'dart:async';

import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/active_node.dart';
import '../../core/api_client.dart';
import '../../core/connection.dart';
import '../../core/generated/server_constants.dart';
import '../../core/list_string.dart';
import '../../core/models.dart';
import '../../core/node_client.dart';
import '../../core/offline_media_manager.dart';
import '../../design/baka_media_image.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../../playback/playback_launcher.dart';
import '../reader/reader_page.dart';

/// Unified Resource Detail page working identically on Remote PC/NAS nodes and
/// the on-device Local Mobile Node.
class ResourcePage extends ConsumerStatefulWidget {
  const ResourcePage({
    super.key,
    required this.node,
    required this.resource,
    this.onOpenPropertyFilter,
  });

  final BakabaseNodeClient node;
  final ResourceSummary resource;
  final void Function(PropertyFilterClause clause)? onOpenPropertyFilter;

  @override
  ConsumerState<ResourcePage> createState() => _ResourcePageState();
}

class _ResourcePageState extends ConsumerState<ResourcePage> {
  late ResourceSummary _resource = widget.resource;
  ResourceMediaManifest? _manifest;
  ConsumptionProgress? _progress;
  ResourceHierarchyContext? _hierarchy;
  List<ResourceSourceLinkItem> _sourceLinks = const [];
  List<ResourceSummary> _similarResources = const [];
  bool _reEnhancing = false;
  bool _deleting = false;

  bool _loading = true;
  String? _error;
  int _coverIndex = 0;
  bool _introExpanded = false;
  bool _translating = false;
  bool _showingTranslation = false;
  bool _archiving = false;
  Map<String, String> _translatedByProp = const {};
  String? _translatedIntro;

  @override
  void initState() {
    super.initState();
    widget.node.analytics?.capture('resource_opened');
    _loadAll();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final results = await Future.wait<dynamic>([
        widget.node.resourceById(_resource.id),
        widget.node.mediaManifest(_resource.id),
        widget.node
            .consumptionProgressFor(_resource.id)
            .catchError((_) => null),
        widget.node
            .hierarchyContext(_resource.id)
            .catchError((_) => const ResourceHierarchyContext()),
        widget.node
            .sourceLinks(_resource.id)
            .catchError((_) => const <ResourceSourceLinkItem>[]),
      ]);

      if (!mounted) return;
      final fresh = results[0] as ResourceSummary?;
      setState(() {
        if (fresh != null) _resource = fresh;
        _manifest = results[1] as ResourceMediaManifest;
        _progress = results[2] as ConsumptionProgress?;
        _hierarchy = results[3] as ResourceHierarchyContext;
        _sourceLinks = results[4] as List<ResourceSourceLinkItem>;
        _loading = false;
      });
      if (widget.node.supportsPreferenceEngine) {
        unawaited(_loadSimilar());
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _refreshProgress() async {
    try {
      final fresh = await widget.node.consumptionProgressFor(_resource.id);
      if (mounted) setState(() => _progress = fresh);
    } on Object {
      // Best-effort refresh.
    }
  }

  Future<void> _toggleLike() async {
    final nextLiked = !_resource.isLiked;
    try {
      final count = nextLiked
          ? await widget.node.incrementLike(_resource.id)
          : await widget.node.resetLike(_resource.id);
      if (mounted) {
        setState(() {
          _resource = _resource.copyWith(likeCount: count, isLiked: count > 0);
        });
      }
    } on ApiException catch (e) {
      _showSnack(e.message);
    }
  }

  Future<void> _togglePin() async {
    final next = !_resource.pinned;
    try {
      await widget.node.pinResource(_resource.id, next);
      if (mounted) {
        setState(() => _resource = _resource.copyWith(pinned: next));
      }
    } on ApiException catch (e) {
      _showSnack(e.message);
    }
  }

  Future<void> _setRating(double? value) async {
    final prev = _resource.rating;
    setState(() {
      _resource = value == null
          ? _resource.copyWith(clearRating: true)
          : _resource.copyWith(rating: value);
    });
    try {
      await widget.node.setRating(_resource.id, value);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _resource = prev == null
              ? _resource.copyWith(clearRating: true)
              : _resource.copyWith(rating: prev);
        });
        _showSnack(e.message);
      }
    }
  }

  Future<void> _markUnplayed() async {
    try {
      await widget.node.unmarkPlayed(_resource.id);
      await widget.node
          .deleteConsumptionProgress(_resource.id)
          .catchError((_) {});
      if (mounted) {
        setState(() {
          _resource = _resource.copyWith(clearPlayedAt: true);
          _progress = null;
        });
      }
    } on ApiException catch (e) {
      _showSnack(e.message);
    }
  }

  Future<void> _translate() async {
    if (!widget.node.supportsAiTranslation) return;
    final l10n = AppLocalizations.of(context)!;
    if (_translatedByProp.isNotEmpty || _translatedIntro != null) {
      setState(() => _showingTranslation = !_showingTranslation);
      return;
    }

    setState(() => _translating = true);
    try {
      final locale = Localizations.localeOf(context).languageCode;
      final targetLang = locale == 'zh' ? 'zh-CN' : 'en';
      final items = await widget.node.translateResource(
        _resource.id,
        targetLanguage: targetLang,
      );
      if (!mounted) return;
      final map = <String, String>{};
      String? intro;
      for (final item in items) {
        if (item.propertyPool == PropertyPool.reserved &&
            item.propertyId == ReservedProperty.introduction) {
          intro = item.translatedText;
        } else {
          map['${item.propertyPool}:${item.propertyId}'] = item.translatedText;
        }
      }
      setState(() {
        _translating = false;
        _translatedIntro = intro;
        _translatedByProp = map;
        _showingTranslation = true;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _translating = false);
      _showSnack(
        e.denial == RemoteAccessDenial.hostOnly
            ? l10n.denialHostOnly
            : e.message,
      );
    }
  }

  Future<void> _openCoverPicker() async {
    final l10n = AppLocalizations.of(context)!;
    List<String> candidates;
    try {
      candidates = await widget.node.coverCandidates(_resource.id);
    } on ApiException catch (e) {
      _showSnack(e.message);
      return;
    }
    if (!mounted) return;
    if (candidates.isEmpty) {
      _showSnack(l10n.noPlayableFiles);
      return;
    }

    final picked = await showBakaSheet<String>(
      context: context,
      title: l10n.coverPickerTitle,
      builder: (sheetCtx) => GridView.builder(
        padding: const EdgeInsets.all(14),
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
          crossAxisCount: 3,
          crossAxisSpacing: 8,
          mainAxisSpacing: 8,
          childAspectRatio: 0.72,
        ),
        itemCount: candidates.length,
        itemBuilder: (ctx, i) {
          final path = candidates[i];
          return GestureDetector(
            onTap: () => Navigator.of(sheetCtx).pop(path),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
              child: BakaMediaImage(
                image: widget.node.resolveThumbnail(path, width: 320),
                fit: BoxFit.cover,
              ),
            ),
          );
        },
      ),
    );

    if (picked == null || !mounted) return;
    try {
      await widget.node.setCoverFromFile(_resource.id, picked);
      _showSnack(l10n.coverUpdated);
      await _loadAll();
    } on ApiException catch (e) {
      _showSnack(e.message);
    }
  }

  Future<void> _assignCustomProperty() async {
    final l10n = AppLocalizations.of(context)!;
    final defs = await widget.node.propertiesByPool(PropertyPool.custom);
    if (!mounted || defs.isEmpty) return;

    final chosen = await showBakaSheet<PropertyDefinition>(
      context: context,
      title: l10n.propertiesTitle,
      builder: (sheetCtx) => ListView.separated(
        shrinkWrap: true,
        padding: const EdgeInsets.all(14),
        itemCount: defs.length,
        separatorBuilder: (_, _) => const SizedBox(height: 6),
        itemBuilder: (ctx, i) {
          final def = defs[i];
          return BakaSurface(
            onTap: () => Navigator.of(sheetCtx).pop(def),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: Text(
              def.name,
              style: TextStyle(
                color: BakaTokens.of(ctx).ink,
                fontWeight: FontWeight.w600,
              ),
            ),
          );
        },
      ),
    );
    if (chosen == null || !mounted) return;
    final existing = _resource.properties
        .where(
          (p) => p.pool == PropertyPool.custom && p.propertyId == chosen.id,
        )
        .firstOrNull;
    await _editProperty(
      existing ??
          ResourcePropertyDisplay(
            pool: PropertyPool.custom,
            propertyId: chosen.id,
            name: chosen.name,
            type: chosen.type,
            displayValues: const [],
          ),
    );
  }

  Future<void> _editProperty(ResourcePropertyDisplay prop) async {
    final l10n = AppLocalizations.of(context)!;
    if (prop.type == PropertyType.singleChoice ||
        prop.type == PropertyType.multipleChoice ||
        prop.type == PropertyType.tags) {
      List<PropertyDefinition> defs;
      try {
        defs = await widget.node.propertiesByPool(prop.pool);
      } on ApiException catch (e) {
        _showSnack(e.message);
        return;
      }
      if (!mounted) return;
      final def = defs.where((d) => d.id == prop.propertyId).firstOrNull;
      if (def == null || def.options.isEmpty) return;

      final selected = Set<String>.from(prop.rawValues);
      final multi = prop.type != PropertyType.singleChoice;

      final saved = await showBakaSheet<bool>(
        context: context,
        title: l10n.editPropertyTitle(prop.name),
        builder: (sheetCtx) => StatefulBuilder(
          builder: (sheetCtx, setSheetState) => Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.all(14),
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final opt in def.options)
                          BakaChip(
                            label: opt.label,
                            dotColor: parseHexColor(opt.color),
                            selected: selected.contains(opt.value),
                            onTap: () {
                              setSheetState(() {
                                if (!multi) {
                                  selected
                                    ..clear()
                                    ..add(opt.value);
                                } else if (!selected.remove(opt.value)) {
                                  selected.add(opt.value);
                                }
                              });
                            },
                          ),
                      ],
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                child: BakaButton(
                  label: l10n.save,
                  expanded: true,
                  onPressed: () => Navigator.of(sheetCtx).pop(true),
                ),
              ),
            ],
          ),
        ),
      );

      if (saved != true || !mounted) return;
      final serialized = selected.isEmpty
          ? null
          : (multi ? serializeListString(selected.toList()) : selected.first);
      try {
        await widget.node.putPropertyValue(
          _resource.id,
          propertyId: prop.propertyId,
          isCustomProperty: prop.isCustom,
          value: serialized,
        );
        await _loadAll();
      } on ApiException catch (e) {
        _showSnack(e.message);
      }
      return;
    }

    final controller = TextEditingController(
      text: prop.displayValues.join(', '),
    );
    final updated = await showBakaModal<String>(
      context: context,
      title: l10n.editPropertyTitle(prop.name),
      content: TextField(
        controller: controller,
        autofocus: true,
        maxLines: prop.type == PropertyType.multilineText ? 4 : 1,
      ),
      actions: [
        BakaButton(
          label: l10n.cancel,
          intent: BakaButtonIntent.ghost,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(),
        ),
        BakaButton(
          label: l10n.save,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(controller.text.trim()),
        ),
      ],
    );
    controller.dispose();
    if (updated == null || !mounted) return;
    try {
      await widget.node.putPropertyValue(
        _resource.id,
        propertyId: prop.propertyId,
        isCustomProperty: prop.isCustom,
        value: updated.isEmpty ? null : updated,
      );
      await _loadAll();
    } on ApiException catch (e) {
      _showSnack(e.message);
    }
  }

  Future<void> _openChapter(
    ResourceMediaChapter chapter, {
    int initialPage = 0,
    String? readingMode,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ReaderPage(
          node: widget.node,
          resourceId: _resource.id,
          title: chapter.title.isNotEmpty ? chapter.title : _resource.title,
          pages: chapter.pages,
          chapterKey: chapter.archivePath ?? chapter.pages.firstOrNull?.key,
          initialIndex: initialPage,
          initialReadingMode: readingMode,
        ),
      ),
    );
    await _refreshProgress();
  }

  Future<void> _playQueue(
    List<ResourceMediaItem> queue,
    int index, {
    double? resumeSeconds,
    bool forceSheet = false,
  }) async {
    await launchMediaPlayback(
      context: context,
      ref: ref,
      node: widget.node,
      resourceId: _resource.id,
      resourceTitle: _resource.title,
      queue: queue,
      index: index,
      initialPositionSeconds: resumeSeconds,
      coverPath: _resource.covers.firstOrNull,
      forceSheet: forceSheet,
    );
    await _refreshProgress();
  }

  Future<void> _resumeProgress() async {
    final p = _progress;
    final m = _manifest;
    if (p == null || m == null) return;

    if (p.mediaType == MediaType.image && m.imageChapters.isNotEmpty) {
      final chapter = m.imageChapters
              .where(
                (c) =>
                    c.archivePath == p.itemKey ||
                    c.pages.any((pg) => pg.key == p.itemKey),
              )
              .firstOrNull ??
          m.imageChapters.first;
      await _openChapter(
        chapter,
        initialPage: p.pageIndex ?? 0,
        readingMode: p.readingMode,
      );
      return;
    }

    final vidIdx = m.videos.indexWhere((v) => v.key == p.itemKey);
    if (vidIdx >= 0) {
      await _playQueue(m.videos, vidIdx, resumeSeconds: p.positionSeconds);
      return;
    }
    final audIdx = m.audios.indexWhere((a) => a.key == p.itemKey);
    if (audIdx >= 0) {
      await _playQueue(m.audios, audIdx, resumeSeconds: p.positionSeconds);
      return;
    }
    if (m.videos.isNotEmpty) {
      await _playQueue(m.videos, 0, resumeSeconds: p.positionSeconds);
    } else if (m.audios.isNotEmpty) {
      await _playQueue(m.audios, 0, resumeSeconds: p.positionSeconds);
    }
  }

  Future<void> _openChildList() async {
    try {
      final res = await widget.node.search(parentId: _resource.id, pageSize: 100);
      if (!mounted) return;
      await showBakaSheet<void>(
        context: context,
        title: AppLocalizations.of(context)!
            .hierarchyChildren(res.resources.length),
        builder: (sheetCtx) => ListView.separated(
          shrinkWrap: true,
          padding: const EdgeInsets.all(14),
          itemCount: res.resources.length,
          separatorBuilder: (_, _) => const SizedBox(height: 8),
          itemBuilder: (ctx, i) {
            final child = res.resources[i];
            return BakaSurface(
              onTap: () {
                Navigator.of(sheetCtx).pop();
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) =>
                        ResourcePage(node: widget.node, resource: child),
                  ),
                );
              },
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      child.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: BakaTokens.of(ctx).ink,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  Icon(
                    LucideIcons.chevronRight,
                    size: 16,
                    color: BakaTokens.of(ctx).muted,
                  ),
                ],
              ),
            );
          },
        ),
      );
    } on ApiException catch (e) {
      _showSnack(e.message);
    }
  }

  Future<void> _loadSimilar() async {
    try {
      final similar = await widget.node.similarResources(_resource.id, count: 8);
      if (!mounted || similar.isEmpty) return;
      final ids = similar.map((s) => s.resourceId).toList(growable: false);
      final details = await widget.node.resourcesByIds(ids);
      if (!mounted) return;
      final byId = {for (final r in details) r.id: r};
      final ordered = [
        for (final id in ids)
          if (byId.containsKey(id)) byId[id]!,
      ];
      setState(() => _similarResources = ordered);
    } on Object {
      // Optional preference engine enrichment; fail silently if disabled.
    }
  }

  Future<void> _reEnhance() async {
    if (_reEnhancing || !widget.node.supportsReEnhance) return;
    final l10n = AppLocalizations.of(context)!;
    setState(() => _reEnhancing = true);
    try {
      await widget.node.reEnhanceResources([_resource.id]);
      if (!mounted) return;
      _showSnack(l10n.reEnhanceQueuedToast);
    } on ApiException catch (e) {
      _showSnack(e.message);
    } finally {
      if (mounted) setState(() => _reEnhancing = false);
    }
  }

  Future<void> _confirmDeleteResource() async {
    if (_deleting || !widget.node.supportsResourceDelete) return;
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    var deleteFiles = false;

    final confirmed = await showBakaModal<bool>(
      context: context,
      title: l10n.deleteResourceTitle,
      content: StatefulBuilder(
        builder: (ctx, setModalState) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              l10n.deleteResourceConfirmBody,
              style: TextStyle(color: t.text, fontSize: 13.5),
            ),
            if (_resource.hasLocalPath) ...[
              const SizedBox(height: 10),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                title: Text(
                  l10n.deleteAlsoFilesOption,
                  style: TextStyle(color: t.danger, fontSize: 13),
                ),
                value: deleteFiles,
                onChanged: (v) => setModalState(() => deleteFiles = v ?? false),
              ),
            ],
          ],
        ),
      ),
      actions: [
        BakaButton(
          label: l10n.cancel,
          intent: BakaButtonIntent.ghost,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(false),
        ),
        BakaButton(
          label: l10n.bulkDeleteAction,
          intent: BakaButtonIntent.danger,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(true),
        ),
      ],
    );
    if (confirmed != true || !mounted) return;

    setState(() => _deleting = true);
    try {
      await widget.node.deleteResources(
        [_resource.id],
        deleteFiles: deleteFiles,
      );
      if (widget.node.isLocal) {
        ref.read(localDataVersionProvider.notifier).state++;
      }
      if (!mounted) return;
      _showSnack(l10n.deletedResourceToast);
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _deleting = false);
      _showSnack(e.message);
    }
  }

  Future<void> _handleOfflineCacheTap(RemoteNodeClient remote) async {
    final l10n = AppLocalizations.of(context)!;
    final ctrl = ref.read(offlineMediaProvider.notifier);
    final st = ref.read(offlineMediaProvider);
    final active = st.downloadFor(remote.server.id, _resource.id);
    if (active != null) {
      ctrl.cancelDownload(remote.server.id, _resource.id);
      return;
    }

    final existing = st.find(remote.server.id, _resource.id);
    if (existing != null) {
      await showBakaSheet<void>(
        context: context,
        title: l10n.offlineMediaCachedBadge,
        builder: (sheetCtx) => ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
          children: [
            BakaButton(
              label: l10n.offlineMediaOpenAction,
              icon: LucideIcons.play,
              expanded: true,
              onPressed: () async {
                Navigator.of(sheetCtx).pop();
                final db = await ref.read(localDatabaseProvider.future);
                if (!mounted) return;
                final offlineNode = OfflineCachedNodeClient(
                  package: existing,
                  db: db,
                  onProgressQueued: () =>
                      ref.read(offlineMediaProvider.notifier).refresh(),
                );
                await Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => ResourcePage(
                      node: offlineNode,
                      resource: existing.toResourceSummary(),
                    ),
                  ),
                );
              },
            ),
            const SizedBox(height: 10),
            BakaButton(
              label: l10n.offlineMediaRemoveAction,
              icon: LucideIcons.trash2,
              intent: BakaButtonIntent.danger,
              expanded: true,
              onPressed: () async {
                Navigator.of(sheetCtx).pop();
                await ctrl.removeCachedResource(remote.server.id, _resource.id);
                if (mounted) _showSnack(l10n.offlineMediaRemovedToast);
              },
            ),
          ],
        ),
      );
      return;
    }

    final manifest = _manifest;
    if (manifest == null || manifest.isEmpty) {
      _showSnack(l10n.noPlayableFiles);
      return;
    }

    try {
      await ctrl.downloadResource(
        remote: remote,
        resource: _resource,
        manifest: manifest,
      );
      if (mounted) _showSnack(l10n.offlineMediaCompletedToast);
    } on Object catch (e) {
      if (mounted) _showSnack(e.toString());
    }
  }

  void _showSnack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        title: Text(
          _resource.title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          IconButton(
            tooltip: _resource.pinned ? l10n.unpinAction : l10n.pinAction,
            icon: Icon(
              LucideIcons.pin,
              size: 19,
              color: _resource.pinned ? t.accent : t.muted,
            ),
            onPressed: _togglePin,
          ),
          if (widget.node.supportsWebUi && widget.node.webUiBaseUrl != null)
            IconButton(
              tooltip: l10n.openWebUiTooltip,
              icon: const Icon(LucideIcons.globe, size: 19),
              onPressed: () {
                widget.node.analytics?.capture('client_action_completed', {
                  'action': 'open_web_ui',
                });
                launchUrl(
                  Uri.parse(widget.node.webUiBaseUrl!),
                  mode: LaunchMode.externalApplication,
                );
              },
            ),
          if (widget.node.supportsReEnhance ||
              widget.node.supportsResourceDelete)
            PopupMenuButton<String>(
              icon: const Icon(LucideIcons.ellipsisVertical, size: 19),
              onSelected: (value) {
                if (value == 're_enhance') {
                  _reEnhance();
                } else if (value == 'delete') {
                  _confirmDeleteResource();
                }
              },
              itemBuilder: (ctx) => [
                if (widget.node.supportsReEnhance)
                  PopupMenuItem<String>(
                    value: 're_enhance',
                    child: Row(
                      children: [
                        const Icon(LucideIcons.sparkles, size: 16),
                        const SizedBox(width: 10),
                        Text(l10n.reEnhanceAction),
                      ],
                    ),
                  ),
                if (widget.node.supportsResourceDelete)
                  PopupMenuItem<String>(
                    value: 'delete',
                    child: Row(
                      children: [
                        Icon(LucideIcons.trash2, size: 16, color: t.danger),
                        const SizedBox(width: 10),
                        Text(
                          l10n.deleteResourceTitle,
                          style: TextStyle(color: t.danger),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadAll,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 40),
          children: [
            _buildCoverCarousel(t, l10n),
            const SizedBox(height: 14),
            Text(
              _resource.title,
              style: TextStyle(
                color: t.ink,
                fontSize: 19,
                fontWeight: FontWeight.w800,
                height: 1.25,
                letterSpacing: -0.2,
              ),
            ),
            if (_resource.mediaLibraries.isNotEmpty ||
                _resource.collections.isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final lib in _resource.mediaLibraries)
                    BakaChip(
                      label: lib.name,
                      dotColor: parseHexColor(lib.color) ?? t.violet,
                    ),
                  for (final col in _resource.collections)
                    BakaChip(
                      label: col.name,
                      icon: LucideIcons.folderHeart,
                    ),
                ],
              ),
            ],
            const SizedBox(height: 14),
            _buildQuickActionsRow(t, l10n),
            const SizedBox(height: 12),
            _buildRatingCard(t, l10n),
            if (_progress != null && !_progress!.completed) ...[
              const SizedBox(height: 12),
              _buildResumeCard(t, l10n, _progress!),
            ],
            if (_hierarchy != null &&
                (_hierarchy!.ancestors.isNotEmpty ||
                    (_hierarchy!.childrenCount ?? 0) > 0)) ...[
              const SizedBox(height: 14),
              _buildHierarchyRow(t, l10n, _hierarchy!),
            ],
            if (_resource.introduction != null &&
                _resource.introduction!.isNotEmpty) ...[
              const SizedBox(height: 16),
              _buildIntroduction(t, l10n),
            ],
            const SizedBox(height: 18),
            if (_loading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 28),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_error != null)
              BakaEmptyState(
                icon: LucideIcons.circleAlert,
                title: _error!,
                actionLabel: l10n.retry,
                onAction: _loadAll,
              )
            else if (_manifest != null)
              ..._buildManifestSections(t, l10n, _manifest!),
            const SizedBox(height: 20),
            _buildPropertiesSection(t, l10n),
            if (_sourceLinks.isNotEmpty) ...[
              const SizedBox(height: 20),
              BakaSectionHeader(
                title: l10n.sourceLinksTitle,
                count: _sourceLinks.length,
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final link in _sourceLinks)
                    BakaChip(
                      icon: LucideIcons.link,
                      label: '${link.sourceName}: ${link.sourceKey}',
                    ),
                ],
              ),
            ],
            if (_similarResources.isNotEmpty) ...[
              const SizedBox(height: 22),
              BakaSectionHeader(
                title: l10n.preferenceSimilarTitle,
                count: _similarResources.length,
              ),
              const SizedBox(height: 10),
              SizedBox(
                height: 184,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: _similarResources.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 10),
                  itemBuilder: (ctx, i) {
                    final sim = _similarResources[i];
                    final simCover = sim.covers.firstOrNull;
                    return SizedBox(
                      width: 122,
                      child: BakaSurface(
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => ResourcePage(
                              node: widget.node,
                              resource: sim,
                            ),
                          ),
                        ),
                        radius: BakaTokens.radiusMd,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Expanded(
                              child: BakaMediaImage(
                                image: simCover != null
                                    ? widget.node.resolveThumbnail(
                                        simCover,
                                        width: 300,
                                      )
                                    : null,
                                fit: BoxFit.cover,
                              ),
                            ),
                            Padding(
                              padding: const EdgeInsets.all(7),
                              child: Text(
                                sim.title,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: t.ink,
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w600,
                                  height: 1.25,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildCoverCarousel(BakaTokens t, AppLocalizations l10n) {
    final covers = _resource.covers;
    return Stack(
      children: [
        Container(
          height: 240,
          decoration: BoxDecoration(
            color: t.surface,
            borderRadius: BorderRadius.circular(BakaTokens.radiusLg),
            border: Border.all(color: t.line),
          ),
          clipBehavior: Clip.antiAlias,
          child: covers.isEmpty
              ? const Center(child: LilBakaMascot(size: 72))
              : PageView.builder(
                  itemCount: covers.length,
                  onPageChanged: (i) => setState(() => _coverIndex = i),
                  itemBuilder: (context, i) => BakaMediaImage(
                    image: widget.node.resolveThumbnail(covers[i], width: 960),
                    fit: BoxFit.contain,
                    placeholder: const Center(child: CircularProgressIndicator()),
                    errorWidget: Icon(
                      LucideIcons.imageOff,
                      color: t.muted,
                      size: 36,
                    ),
                  ),
                ),
        ),
        if (covers.length > 1)
          Positioned(
            bottom: 10,
            left: 0,
            right: 0,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (var i = 0; i < covers.length; i++)
                  Container(
                    width: i == _coverIndex ? 16 : 6,
                    height: 6,
                    margin: const EdgeInsets.symmetric(horizontal: 2.5),
                    decoration: BoxDecoration(
                      color: i == _coverIndex
                          ? t.primaryCtaBg
                          : Colors.white.withValues(alpha: 0.45),
                      borderRadius: BorderRadius.circular(3),
                    ),
                  ),
              ],
            ),
          ),
        if (_resource.hasLocalPath)
          Positioned(
            top: 10,
            right: 10,
            child: GestureDetector(
              onTap: _openCoverPicker,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                decoration: BoxDecoration(
                  color: Colors.black.withValues(alpha: 0.72),
                  borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(LucideIcons.image, size: 13, color: Colors.white),
                    const SizedBox(width: 5),
                    Text(
                      l10n.coverPickerTitle,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }

  Future<void> _archiveToRemoteServer(Connected connected) async {
    final l10n = AppLocalizations.of(context)!;
    File? targetFile;
    if (_resource.isFile && _resource.hasLocalPath) {
      targetFile = File(_resource.path);
    } else if (_manifest != null) {
      final firstPath = _manifest!.videos.firstOrNull?.key ??
          _manifest!.audios.firstOrNull?.key ??
          _manifest!.imageChapters.firstOrNull?.archivePath ??
          _manifest!.imageChapters.firstOrNull?.pages.firstOrNull?.key;
      if (firstPath != null && !firstPath.contains('!')) {
        targetFile = File(firstPath);
      }
    }
    if (targetFile == null || !targetFile.existsSync()) {
      _showSnack(l10n.noPlayableFiles);
      return;
    }

    List<MediaLibrary> remoteLibs = const [];
    try {
      remoteLibs = await connected.api.mediaLibraries();
    } on Object {
      remoteLibs = const [];
    }
    if (!mounted) return;

    // -1 = cancel, 0 = default inbox, >0 = mediaLibraryId
    final chosenLib = await showBakaSheet<int>(
      context: context,
      title: l10n.collabArchivePickLibrary,
      builder: (sheetCtx) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.all(14),
        children: [
          BakaSurface(
            onTap: () => Navigator.of(sheetCtx).pop(0),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: Text(
              l10n.collabArchiveDefaultInbox,
              style: TextStyle(
                color: BakaTokens.of(sheetCtx).ink,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          for (final lib in remoteLibs) ...[
            const SizedBox(height: 8),
            BakaSurface(
              onTap: () => Navigator.of(sheetCtx).pop(lib.id),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Text(
                lib.name,
                style: TextStyle(
                  color: BakaTokens.of(sheetCtx).ink,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ],
      ),
    );
    if (chosenLib == null || !mounted) return;

    setState(() => _archiving = true);
    try {
      final result = await connected.api.archiveUploadLocalFile(
        targetFile,
        mediaLibraryId: chosenLib > 0 ? chosenLib : null,
      );
      if (!mounted) return;
      _showSnack(l10n.collabArchiveSuccess(result.resourceId));
    } on ApiException catch (e) {
      if (!mounted) return;
      _showSnack(e.message);
    } finally {
      if (mounted) setState(() => _archiving = false);
    }
  }

  Future<void> _openPlaylistManagerSheet() async {
    final l10n = AppLocalizations.of(context)!;
    List<PlaylistSummary> playlists;
    List<ResourceCollectionItem> collections = const [];
    Set<int> memberCollectionIds = <int>{};
    try {
      playlists = await widget.node.playlists();
      if (widget.node.supportsCollectionMembershipEdit) {
        collections = await widget.node.collections();
        memberCollectionIds = await widget.node.collectionIdsForResource(
          _resource.id,
        );
      }
    } on ApiException catch (e) {
      _showSnack(e.message);
      return;
    }
    if (!mounted) return;

    var collectionsDirty = false;
    var busy = false;

    await showBakaSheet<void>(
      context: context,
      title: l10n.managePlaylistsTitle,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          final t = BakaTokens.of(ctx);

          Future<void> togglePlaylist(PlaylistSummary pl) async {
            if (busy) return;
            setSheetState(() => busy = true);
            final inList = pl.containsResource(_resource.id);
            try {
              if (inList) {
                await widget.node.removeResourceFromPlaylist(
                  pl.id,
                  _resource.id,
                );
              } else {
                await widget.node.addResourceToPlaylist(pl.id, _resource.id);
              }
              final refreshed = await widget.node.playlists();
              if (ctx.mounted) {
                setSheetState(() {
                  playlists = refreshed;
                  busy = false;
                });
              }
              _showSnack(
                inList
                    ? l10n.removedFromPlaylistToast(pl.name)
                    : l10n.addedToPlaylistToast(pl.name),
              );
            } on ApiException catch (e) {
              if (ctx.mounted) setSheetState(() => busy = false);
              _showSnack(e.message);
            }
          }

          Future<void> createPlaylistAndAdd() async {
            if (busy) return;
            var draft = '';
            final name = await showBakaModal<String>(
              context: ctx,
              title: l10n.createAndAddPlaylistAction,
              content: TextField(
                autofocus: true,
                onChanged: (v) => draft = v,
                decoration: InputDecoration(labelText: l10n.playlistNameLabel),
                onSubmitted: (v) => Navigator.of(ctx).pop(v.trim()),
              ),
              actions: [
                BakaButton(
                  label: l10n.cancel,
                  intent: BakaButtonIntent.ghost,
                  size: BakaButtonSize.sm,
                  onPressed: () => Navigator.of(ctx).pop(),
                ),
                BakaButton(
                  label: l10n.save,
                  size: BakaButtonSize.sm,
                  onPressed: () => Navigator.of(ctx).pop(draft.trim()),
                ),
              ],
            );
            if (name == null || name.isEmpty || !ctx.mounted) return;

            setSheetState(() => busy = true);
            try {
              await widget.node.addPlaylist(name, resourceIds: [_resource.id]);
              final refreshed = await widget.node.playlists();
              if (ctx.mounted) {
                setSheetState(() {
                  playlists = refreshed;
                  busy = false;
                });
              }
              _showSnack(l10n.addedToPlaylistToast(name));
            } on ApiException catch (e) {
              if (ctx.mounted) setSheetState(() => busy = false);
              _showSnack(e.message);
            }
          }

          Future<void> toggleCollection(ResourceCollectionItem col) async {
            if (busy) return;
            setSheetState(() => busy = true);
            final inCol = memberCollectionIds.contains(col.id);
            try {
              if (inCol) {
                await widget.node.removeResourceFromCollection(
                  col.id,
                  _resource.id,
                );
              } else {
                await widget.node.addResourceToCollection(col.id, _resource.id);
              }
              collectionsDirty = true;
              final refreshedIds = await widget.node.collectionIdsForResource(
                _resource.id,
              );
              if (ctx.mounted) {
                setSheetState(() {
                  memberCollectionIds = refreshedIds;
                  busy = false;
                });
              }
              _showSnack(
                inCol
                    ? l10n.removedFromCollectionToast(col.name)
                    : l10n.addedToCollectionToast(col.name),
              );
            } on ApiException catch (e) {
              if (ctx.mounted) setSheetState(() => busy = false);
              _showSnack(e.message);
            }
          }

          return ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 22),
            children: [
              if (busy) ...[
                const LinearProgressIndicator(),
                const SizedBox(height: 10),
              ],
              if (playlists.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(
                    l10n.managePlaylistsEmpty,
                    style: TextStyle(color: t.muted, fontSize: 13),
                  ),
                )
              else
                for (final pl in playlists) ...[
                  Builder(
                    builder: (_) {
                      final inList = pl.containsResource(_resource.id);
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: BakaSurface(
                          selected: inList,
                          onTap: busy ? null : () => togglePlaylist(pl),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 11,
                          ),
                          child: Row(
                            children: [
                              Icon(
                                inList
                                    ? LucideIcons.circleCheck
                                    : LucideIcons.listVideo,
                                size: 18,
                                color: inList ? t.accent : t.violet,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  pl.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: t.ink,
                                    fontSize: 14,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                '${pl.items.length}',
                                style: TextStyle(
                                  color: t.muted,
                                  fontSize: 12,
                                  fontFeatures: BakaTokens.tabularFigures,
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ],
              const SizedBox(height: 4),
              BakaButton(
                label: l10n.createAndAddPlaylistAction,
                icon: LucideIcons.plus,
                intent: BakaButtonIntent.secondary,
                size: BakaButtonSize.sm,
                expanded: true,
                onPressed: busy ? null : createPlaylistAndAdd,
              ),
              if (widget.node.supportsCollectionMembershipEdit &&
                  collections.isNotEmpty) ...[
                const SizedBox(height: 18),
                BakaSectionHeader(
                  title: l10n.manageCollectionsSection,
                  count: collections.length,
                ),
                const SizedBox(height: 8),
                for (final col in collections) ...[
                  Builder(
                    builder: (_) {
                      final inCol = memberCollectionIds.contains(col.id);
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: BakaSurface(
                          selected: inCol,
                          onTap: busy ? null : () => toggleCollection(col),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 11,
                          ),
                          child: Row(
                            children: [
                              Icon(
                                inCol
                                    ? LucideIcons.circleCheck
                                    : LucideIcons.folderHeart,
                                size: 18,
                                color: inCol ? t.accent : t.violet,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  col.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: t.ink,
                                    fontSize: 14,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ],
              ],
            ],
          );
        },
      ),
    );

    if (collectionsDirty && mounted) {
      await _loadAll();
    }
  }

  Widget _buildQuickActionsRow(BakaTokens t, AppLocalizations l10n) {
    final connection = ref.watch(connectionProvider);
    final offlineState = ref.watch(offlineMediaProvider);
    final remoteNode = widget.node is RemoteNodeClient
        ? widget.node as RemoteNodeClient
        : null;
    final offlinePkg = remoteNode != null
        ? offlineState.find(remoteNode.server.id, _resource.id)
        : null;
    final offlineTask = remoteNode != null
        ? offlineState.downloadFor(remoteNode.server.id, _resource.id)
        : null;

    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        BakaChip(
          icon: _resource.isLiked
              ? Icons.favorite_rounded
              : Icons.favorite_border_rounded,
          label: _resource.likeCount > 0
              ? '${_resource.likeCount}'
              : l10n.likeAction,
          selected: _resource.isLiked,
          onTap: _toggleLike,
        ),
        BakaChip(
          icon: LucideIcons.listPlus,
          label: l10n.addToPlaylistAction,
          onTap: _openPlaylistManagerSheet,
        ),
        if (remoteNode != null && _manifest != null && !_manifest!.isEmpty)
          BakaChip(
            icon: offlineTask != null
                ? LucideIcons.loader
                : (offlinePkg != null
                      ? LucideIcons.circleCheck
                      : LucideIcons.hardDriveDownload),
            label: offlineTask != null
                ? l10n.offlineMediaDownloading(
                    offlineTask.doneFiles,
                    offlineTask.totalFiles,
                  )
                : (offlinePkg != null
                      ? l10n.offlineMediaCachedBadge
                      : l10n.offlineMediaAction),
            selected: offlinePkg != null || offlineTask != null,
            onTap: () => _handleOfflineCacheTap(remoteNode),
          ),
        if (widget.node.isLocal &&
            _resource.hasLocalPath &&
            connection is Connected)
          BakaChip(
            icon: LucideIcons.cloudUpload,
            label: _archiving
                ? l10n.collabArchiveUploading
                : l10n.collabArchiveToServer,
            onTap: _archiving ? null : () => _archiveToRemoteServer(connection),
          ),
        if (widget.node.supportsAiTranslation)
          BakaChip(
            icon: LucideIcons.languages,
            label: _translating
                ? l10n.translatingLabel
                : (_showingTranslation
                      ? l10n.showOriginal
                      : l10n.translateAction),
            selected: _showingTranslation,
            onTap: _translating ? null : _translate,
          ),
        if (_resource.playedAt != null)
          BakaChip(
            icon: LucideIcons.rotateCcw,
            label: l10n.markUnplayedAction,
            onTap: _markUnplayed,
          ),
      ],
    );
  }

  Widget _buildRatingCard(BakaTokens t, AppLocalizations l10n) {
    final current = _resource.rating ?? 0.0;
    return BakaSurface(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Row(
        children: [
          for (var star = 1; star <= 5; star++)
            GestureDetector(
              onTap: () {
                final target = current == star.toDouble()
                    ? star - 0.5
                    : star.toDouble();
                _setRating(target);
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 4),
                child: Icon(
                  current >= star
                      ? Icons.star_rounded
                      : (current >= star - 0.5
                            ? Icons.star_half_rounded
                            : Icons.star_outline_rounded),
                  size: 28,
                  color: current >= star - 0.5 ? t.warning : t.muted,
                ),
              ),
            ),
          const SizedBox(width: 8),
          if (current > 0)
            Text(
              current.toStringAsFixed(1),
              style: TextStyle(
                color: t.ink,
                fontSize: 14,
                fontWeight: FontWeight.w700,
                fontFeatures: BakaTokens.tabularFigures,
              ),
            ),
          const Spacer(),
          if (current > 0)
            TextButton(
              onPressed: () => _setRating(null),
              style: TextButton.styleFrom(
                foregroundColor: t.muted,
                minimumSize: const Size(0, 32),
              ),
              child: Text(l10n.ratingClear),
            ),
        ],
      ),
    );
  }

  Widget _buildResumeCard(
    BakaTokens t,
    AppLocalizations l10n,
    ConsumptionProgress progress,
  ) {
    final label = progress.shortLabel ?? '';
    return BakaSurface(
      selected: true,
      padding: const EdgeInsets.all(14),
      onTap: _resumeProgress,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(LucideIcons.play, size: 17, color: t.accent),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  l10n.resumeFromLabel(label),
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    fontFeatures: BakaTokens.tabularFigures,
                  ),
                ),
              ),
              Icon(LucideIcons.chevronRight, size: 17, color: t.accent),
            ],
          ),
          if (progress.fraction != null) ...[
            const SizedBox(height: 8),
            BakaProgressBar(value: progress.fraction!),
          ],
        ],
      ),
    );
  }

  Widget _buildHierarchyRow(
    BakaTokens t,
    AppLocalizations l10n,
    ResourceHierarchyContext h,
  ) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final anc in h.ancestors)
          BakaChip(
            icon: LucideIcons.cornerLeftUp,
            label: '${l10n.hierarchyParent}: ${anc.displayName}',
            onTap: () async {
              final parent = await widget.node.resourceById(anc.id);
              if (parent != null && mounted) {
                await Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) =>
                        ResourcePage(node: widget.node, resource: parent),
                  ),
                );
              }
            },
          ),
        if ((h.childrenCount ?? 0) > 0)
          BakaChip(
            icon: LucideIcons.layers,
            label: l10n.hierarchyChildren(h.childrenCount!),
            onTap: _openChildList,
          ),
      ],
    );
  }

  Widget _buildIntroduction(BakaTokens t, AppLocalizations l10n) {
    final text = (_showingTranslation && _translatedIntro != null)
        ? _translatedIntro!
        : _resource.introduction!;
    final isLong = text.length > 180;

    return BakaSurface(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            l10n.introductionTitle,
            style: TextStyle(
              color: t.muted,
              fontSize: 12,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            text,
            maxLines: _introExpanded ? null : 4,
            overflow: _introExpanded ? null : TextOverflow.ellipsis,
            style: TextStyle(color: t.text, fontSize: 13.5, height: 1.5),
          ),
          if (isLong)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: () =>
                    setState(() => _introExpanded = !_introExpanded),
                style: TextButton.styleFrom(
                  foregroundColor: t.violet,
                  padding: EdgeInsets.zero,
                  minimumSize: const Size(0, 32),
                ),
                child: Text(_introExpanded ? l10n.showLess : l10n.readMore),
              ),
            ),
        ],
      ),
    );
  }

  List<Widget> _buildManifestSections(
    BakaTokens t,
    AppLocalizations l10n,
    ResourceMediaManifest manifest,
  ) {
    if (manifest.isEmpty) {
      return [BakaEmptyState(title: l10n.noPlayableFiles)];
    }

    final sections = <Widget>[];

    if (manifest.imageChapters.isNotEmpty) {
      sections.add(
        BakaSectionHeader(
          title: l10n.chaptersTitle,
          count: manifest.totalImagePages,
        ),
      );
      sections.add(const SizedBox(height: 10));
      for (var i = 0; i < manifest.imageChapters.length; i++) {
        final chapter = manifest.imageChapters[i];
        if (i == 0 && manifest.imageChapters.length == 1) {
          sections.add(
            BakaButton(
              label: l10n.readPages(chapter.pages.length),
              icon: LucideIcons.bookOpen,
              expanded: true,
              onPressed: () => _openChapter(chapter),
            ),
          );
        } else {
          sections.add(
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: BakaSurface(
                onTap: () => _openChapter(chapter),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
                child: Row(
                  children: [
                    Icon(
                      chapter.isArchive
                          ? LucideIcons.fileArchive
                          : LucideIcons.bookOpen,
                      size: 18,
                      color: t.violet,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        chapter.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: t.ink,
                          fontWeight: FontWeight.w600,
                          fontSize: 14,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      '${chapter.pages.length}p',
                      style: TextStyle(
                        color: t.muted,
                        fontSize: 12,
                        fontFeatures: BakaTokens.tabularFigures,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Icon(LucideIcons.chevronRight, size: 16, color: t.muted),
                  ],
                ),
              ),
            ),
          );
        }
      }
      sections.add(const SizedBox(height: 16));
    }

    if (manifest.videos.isNotEmpty) {
      sections.add(
        BakaSectionHeader(
          title: l10n.videosTitle,
          count: manifest.videos.length,
        ),
      );
      sections.add(const SizedBox(height: 10));
      for (var i = 0; i < manifest.videos.length; i++) {
        final item = manifest.videos[i];
        sections.add(
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _MediaRowTile(
              item: item,
              icon: LucideIcons.film,
              subtitlesLabel: item.subtitles.isNotEmpty
                  ? l10n.subtitlesBadge(item.subtitles.length)
                  : null,
              onTap: () => _playQueue(manifest.videos, i),
              onMore: () => _playQueue(manifest.videos, i, forceSheet: true),
            ),
          ),
        );
      }
      sections.add(const SizedBox(height: 12));
    }

    if (manifest.audios.isNotEmpty) {
      sections.add(
        BakaSectionHeader(
          title: l10n.audiosTitle,
          count: manifest.audios.length,
        ),
      );
      sections.add(const SizedBox(height: 10));
      for (var i = 0; i < manifest.audios.length; i++) {
        final item = manifest.audios[i];
        sections.add(
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _MediaRowTile(
              item: item,
              icon: LucideIcons.music,
              onTap: () => _playQueue(manifest.audios, i),
              onMore: () => _playQueue(manifest.audios, i, forceSheet: true),
            ),
          ),
        );
      }
      sections.add(const SizedBox(height: 12));
    }

    final misc = [...manifest.texts, ...manifest.others];
    if (misc.isNotEmpty) {
      sections.add(BakaSectionHeader(title: l10n.otherFiles, count: misc.length));
      sections.add(const SizedBox(height: 8));
      for (final item in misc) {
        sections.add(
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: BakaSurface(
              onTap: () => showExternalPlayerSheet(
                context: context,
                node: widget.node,
                resourceId: _resource.id,
                item: item,
                includeBuiltIn: false,
              ),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Row(
                children: [
                  Icon(LucideIcons.fileText, size: 16, color: t.muted),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      item.displayName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: t.text, fontSize: 13),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      }
    }

    return sections;
  }

  Widget _buildPropertiesSection(BakaTokens t, AppLocalizations l10n) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        BakaSectionHeader(
          title: l10n.propertiesTitle,
          count: _resource.properties.length,
          actionLabel: '+',
          onAction: _assignCustomProperty,
        ),
        const SizedBox(height: 10),
        for (final prop in _resource.properties) ...[
          BakaSurface(
            padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        prop.name,
                        style: TextStyle(
                          color: t.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      icon: Icon(LucideIcons.pencil, size: 14, color: t.muted),
                      onPressed: () => _editProperty(prop),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                if (_showingTranslation &&
                    _translatedByProp.containsKey(
                      '${prop.pool}:${prop.propertyId}',
                    ))
                  Text(
                    _translatedByProp['${prop.pool}:${prop.propertyId}']!,
                    style: TextStyle(color: t.ink, fontSize: 13.5),
                  )
                else
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (var i = 0; i < prop.displayValues.length; i++)
                        BakaChip(
                          label: prop.displayValues[i],
                          onTap: (widget.onOpenPropertyFilter != null &&
                                  i < prop.rawValues.length)
                              ? () {
                                  widget.onOpenPropertyFilter!(
                                    PropertyFilterClause(
                                      propertyPool: prop.pool,
                                      propertyId: prop.propertyId,
                                      values: [prop.rawValues[i]],
                                    ),
                                  );
                                  Navigator.of(context).pop();
                                }
                              : null,
                        ),
                    ],
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
        ],
      ],
    );
  }
}

class _MediaRowTile extends StatelessWidget {
  const _MediaRowTile({
    required this.item,
    required this.icon,
    required this.onTap,
    required this.onMore,
    this.subtitlesLabel,
  });

  final ResourceMediaItem item;
  final IconData icon;
  final VoidCallback onTap;
  final VoidCallback onMore;
  final String? subtitlesLabel;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return BakaSurface(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
      child: Row(
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: t.tint,
              borderRadius: BorderRadius.circular(BakaTokens.radiusMd),
            ),
            child: Icon(icon, size: 18, color: t.violet),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.displayName,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: t.ink,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (subtitlesLabel != null || item.isArchiveEntry) ...[
                  const SizedBox(height: 3),
                  Row(
                    children: [
                      if (subtitlesLabel != null)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 1.5,
                          ),
                          decoration: BoxDecoration(
                            color: t.selected,
                            borderRadius: BorderRadius.circular(
                              BakaTokens.radiusSm,
                            ),
                          ),
                          child: Text(
                            subtitlesLabel!,
                            style: TextStyle(
                              color: t.accent,
                              fontSize: 10.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      if (item.isArchiveEntry) ...[
                        if (subtitlesLabel != null) const SizedBox(width: 6),
                        Text(
                          'ZIP',
                          style: TextStyle(color: t.muted, fontSize: 10.5),
                        ),
                      ],
                    ],
                  ),
                ],
              ],
            ),
          ),
          IconButton(
            icon: Icon(LucideIcons.ellipsisVertical, size: 17, color: t.muted),
            onPressed: onMore,
          ),
        ],
      ),
    );
  }
}
