import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/active_node.dart';
import '../../core/device_name.dart';
import '../../core/generated/server_constants.dart';
import '../../core/models.dart';
import '../../core/native_platform.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';
import '../../local/local_library_db.dart';
import '../../local/local_models.dart';
import 'peer_sharing_page.dart';

/// Full on-device Local Node management workspace:
/// - Device identity & rename + metadata journal revision indicator
/// - Local Media Libraries CRUD
/// - Local PathMarks (folder discovery rules) & one-tap scan
/// - Direct file / CBZ / ZIP import
/// - Local Custom Properties CRUD
class LocalLibraryManagerPage extends ConsumerStatefulWidget {
  const LocalLibraryManagerPage({super.key});

  @override
  ConsumerState<LocalLibraryManagerPage> createState() =>
      _LocalLibraryManagerPageState();
}

class _LocalLibraryManagerPageState
    extends ConsumerState<LocalLibraryManagerPage>
    with WidgetsBindingObserver {
  static const _presetColors = [
    '#BC9BFF',
    '#BAF600',
    '#58E4BD',
    '#FFCF66',
    '#FF8FA6',
    '#60A5FA',
  ];

  LocalNodeIdentity? _identity;
  List<MediaLibrary> _libraries = const [];
  List<LocalPathMark> _pathMarks = const [];
  List<PropertyDefinition> _properties = const [];
  StoragePermissionStatus _storagePermission =
      StoragePermissionStatus.notRequired;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
    _refreshStoragePermission();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshStoragePermission();
    }
  }

  Future<void> _refreshStoragePermission() async {
    final status = await NativePlatformBridge.instance.checkStoragePermission();
    if (mounted && status != _storagePermission) {
      setState(() => _storagePermission = status);
    }
  }

  Future<void> _requestStoragePermission() async {
    final l10n = AppLocalizations.of(context)!;
    final status =
        await NativePlatformBridge.instance.requestStoragePermission();
    if (!mounted) return;
    setState(() => _storagePermission = status);
    if (status == StoragePermissionStatus.granted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.localStoragePermissionGranted)),
      );
    }
  }

  Future<LocalLibraryDatabase> _db() => ref.read(localDatabaseProvider.future);

  void _notifyLocalChanged() {
    ref.read(localDataVersionProvider.notifier).state++;
  }

  Future<void> _load() async {
    final db = await _db();
    final results = await Future.wait<dynamic>([
      db.getIdentity(),
      db.getMediaLibraries(),
      db.getPathMarks(),
      db.getPropertiesByPool(PropertyPool.custom),
    ]);
    if (!mounted) return;
    setState(() {
      _identity = results[0] as LocalNodeIdentity;
      _libraries = results[1] as List<MediaLibrary>;
      _pathMarks = results[2] as List<LocalPathMark>;
      _properties = results[3] as List<PropertyDefinition>;
      _loading = false;
    });
  }

  String _displayDeviceName(AppLocalizations l10n) {
    final raw = _identity?.deviceName ?? '';
    if (isPlaceholderDeviceName(raw) || raw == 'Bakabase Mobile') {
      return l10n.defaultMobileDeviceName;
    }
    return raw;
  }

  String _layerTitle(AppLocalizations l10n, LocalPathMarkLayer layer) =>
      switch (layer) {
        LocalPathMarkLayer.children => l10n.localLayerChildren,
        LocalPathMarkLayer.files => l10n.localLayerFiles,
        LocalPathMarkLayer.self => l10n.localLayerSelf,
      };

  Future<void> _renameDevice() async {
    final l10n = AppLocalizations.of(context)!;
    final current = _displayDeviceName(l10n);
    final controller = TextEditingController(text: current);
    final next = await showBakaModal<String>(
      context: context,
      title: l10n.deviceRenameTitle,
      content: TextField(
        controller: controller,
        autofocus: true,
        decoration: InputDecoration(labelText: l10n.pairDeviceNameLabel),
        onSubmitted: (v) => Navigator.of(context).pop(v.trim()),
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
    if (next == null || next.isEmpty || next == current || !mounted) return;
    final db = await _db();
    await db.renameDevice(next);
    ref.read(localNodeClientProvider).valueOrNull?.updateCachedName(next);
    _notifyLocalChanged();
    await _load();
  }

  Future<void> _createLibrary() async {
    final l10n = AppLocalizations.of(context)!;
    final controller = TextEditingController();
    var selectedColor = _presetColors.first;

    final confirmed = await showBakaModal<bool>(
      context: context,
      title: l10n.localCreateLibrary,
      content: StatefulBuilder(
        builder: (ctx, setModalState) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: controller,
              autofocus: true,
              decoration: InputDecoration(labelText: l10n.localLibraryNameLabel),
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 10,
              children: [
                for (final hex in _presetColors)
                  GestureDetector(
                    onTap: () => setModalState(() => selectedColor = hex),
                    child: Container(
                      width: 28,
                      height: 28,
                      decoration: BoxDecoration(
                        color: parseHexColor(hex),
                        borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                        border: Border.all(
                          color: selectedColor == hex
                              ? Colors.white
                              : Colors.transparent,
                          width: 2,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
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
          label: l10n.save,
          size: BakaButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(true),
        ),
      ],
    );
    final name = controller.text.trim();
    controller.dispose();
    if (confirmed != true || name.isEmpty || !mounted) return;
    final db = await _db();
    await db.createMediaLibrary(name, color: selectedColor);
    _notifyLocalChanged();
    await _load();
  }

  Future<void> _importFiles() async {
    final l10n = AppLocalizations.of(context)!;
    final result = await FilePicker.platform.pickFiles(allowMultiple: true);
    if (result == null || !mounted) return;
    final paths = result.paths.whereType<String>().toList();
    if (paths.isEmpty) return;

    int? targetLibId = _libraries.firstOrNull?.id;
    if (_libraries.length > 1) {
      targetLibId = await _pickLibrarySheet();
    }

    setState(() => _busy = true);
    final db = await _db();
    final scan = await db.importPaths(paths, mediaLibraryId: targetLibId);
    _notifyLocalChanged();
    if (!mounted) return;
    setState(() => _busy = false);
    await _load();
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.localScanDone(scan.added, scan.updated))),
      );
    }
  }

  Future<int?> _pickLibrarySheet() async {
    final l10n = AppLocalizations.of(context)!;
    return showBakaSheet<int?>(
      context: context,
      title: l10n.librariesTitle,
      builder: (sheetCtx) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.all(14),
        children: [
          for (final lib in _libraries)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: BakaSurface(
                onTap: () => Navigator.of(sheetCtx).pop(lib.id),
                padding: const EdgeInsets.all(13),
                child: Row(
                  children: [
                    Container(
                      width: 10,
                      height: 10,
                      decoration: BoxDecoration(
                        color: parseHexColor(lib.color) ??
                            BakaTokens.of(sheetCtx).violet,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        lib.name,
                        style: TextStyle(
                          color: BakaTokens.of(sheetCtx).ink,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _addPathMark() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    String? pickedDir;
    try {
      pickedDir = await FilePicker.platform.getDirectoryPath();
    } on Object {
      pickedDir = null;
    }
    if (!mounted) return;

    final pathCtrl = TextEditingController(text: pickedDir ?? '');
    var layer = LocalPathMarkLayer.children;
    int? libraryId = _libraries.firstOrNull?.id;

    final saved = await showBakaSheet<bool>(
      context: context,
      title: l10n.localAddFolderAction,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (sheetCtx, setSheetState) => ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
          children: [
            TextField(
              controller: pathCtrl,
              decoration: InputDecoration(
                labelText: l10n.localPathInputLabel,
                hintText: '/storage/emulated/0/Download',
                suffixIcon: IconButton(
                  tooltip: l10n.localPickFolderTooltip,
                  icon: Icon(LucideIcons.folderOpen, size: 18, color: t.violet),
                  onPressed: () async {
                    try {
                      final dir = await FilePicker.platform.getDirectoryPath();
                      if (dir != null && dir.isNotEmpty) {
                        pathCtrl.text = dir;
                      }
                    } on Object {
                      // Ignore picker cancellation / unsupported platforms.
                    }
                  },
                ),
              ),
            ),
            const SizedBox(height: 14),
            Text(
              l10n.localPathMarkLayer,
              style: TextStyle(
                color: t.muted,
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            BakaRadioOptionList<LocalPathMarkLayer>(
              value: layer,
              onChanged: (v) => setSheetState(() => layer = v),
              options: [
                BakaRadioOption(
                  value: LocalPathMarkLayer.children,
                  title: l10n.localLayerChildren,
                  subtitle: l10n.localLayerChildrenDesc,
                ),
                BakaRadioOption(
                  value: LocalPathMarkLayer.files,
                  title: l10n.localLayerFiles,
                  subtitle: l10n.localLayerFilesDesc,
                ),
                BakaRadioOption(
                  value: LocalPathMarkLayer.self,
                  title: l10n.localLayerSelf,
                  subtitle: l10n.localLayerSelfDesc,
                ),
              ],
            ),
            if (_libraries.isNotEmpty) ...[
              const SizedBox(height: 14),
              Text(
                l10n.librariesTitle,
                style: TextStyle(
                  color: t.muted,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final lib in _libraries)
                    BakaChip(
                      label: lib.name,
                      dotColor: parseHexColor(lib.color),
                      selected: libraryId == lib.id,
                      onTap: () => setSheetState(() => libraryId = lib.id),
                    ),
                ],
              ),
            ],
            const SizedBox(height: 18),
            BakaButton(
              label: l10n.save,
              expanded: true,
              onPressed: () => Navigator.of(sheetCtx).pop(true),
            ),
          ],
        ),
      ),
    );

    final rawPath = pathCtrl.text.trim();
    pathCtrl.dispose();
    if (saved != true || rawPath.isEmpty || !mounted) return;

    setState(() => _busy = true);
    final db = await _db();
    final mark = await db.addPathMark(
      path: rawPath,
      mediaLibraryId: libraryId,
      layer: layer,
    );
    final scan = await db.scanPathMark(mark.id);
    _notifyLocalChanged();
    if (!mounted) return;
    setState(() => _busy = false);
    await _load();
    if (mounted) {
      _showScanResultSnack(l10n, scan.added, scan.updated);
    }
  }

  Future<void> _scanMark(LocalPathMark mark) async {
    final l10n = AppLocalizations.of(context)!;
    setState(() => _busy = true);
    final db = await _db();
    final scan = await db.scanPathMark(mark.id);
    _notifyLocalChanged();
    if (!mounted) return;
    setState(() => _busy = false);
    await _load();
    if (mounted) {
      _showScanResultSnack(l10n, scan.added, scan.updated);
    }
  }

  void _showScanResultSnack(AppLocalizations l10n, int added, int updated) {
    final needsPermHint =
        added == 0 &&
        updated == 0 &&
        _storagePermission == StoragePermissionStatus.denied;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          needsPermHint
              ? l10n.localScanPermissionHint
              : l10n.localScanDone(added, updated),
        ),
        action: needsPermHint
            ? SnackBarAction(
                label: l10n.localStoragePermissionAction,
                onPressed: _requestStoragePermission,
              )
            : null,
      ),
    );
  }

  Future<void> _createProperty() async {
    final l10n = AppLocalizations.of(context)!;
    final t = BakaTokens.of(context);
    final nameCtrl = TextEditingController();
    final optsCtrl = TextEditingController();
    var type = PropertyType.tags;

    final saved = await showBakaSheet<bool>(
      context: context,
      title: l10n.localCreateProperty,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (sheetCtx, setSheetState) => ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
          children: [
            TextField(
              controller: nameCtrl,
              autofocus: true,
              decoration: InputDecoration(labelText: l10n.localPropertyNameLabel),
            ),
            const SizedBox(height: 14),
            Text(
              l10n.localPropertyTypeLabel,
              style: TextStyle(
                color: t.muted,
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final (propType, label) in [
                  (PropertyType.tags, l10n.localPropTypeTags),
                  (PropertyType.singleChoice, l10n.localPropTypeSingleChoice),
                  (PropertyType.multipleChoice, l10n.localPropTypeMultiChoice),
                  (PropertyType.singleLineText, l10n.localPropTypeText),
                ])
                  BakaChip(
                    label: label,
                    selected: type == propType,
                    onTap: () => setSheetState(() => type = propType),
                  ),
              ],
            ),
            if (type != PropertyType.singleLineText) ...[
              const SizedBox(height: 14),
              TextField(
                controller: optsCtrl,
                decoration: InputDecoration(
                  labelText: l10n.localPropertyOptionsHint,
                ),
              ),
            ],
            const SizedBox(height: 18),
            BakaButton(
              label: l10n.save,
              expanded: true,
              onPressed: () => Navigator.of(sheetCtx).pop(true),
            ),
          ],
        ),
      ),
    );

    final name = nameCtrl.text.trim();
    final rawOpts = optsCtrl.text;
    nameCtrl.dispose();
    optsCtrl.dispose();
    if (saved != true || name.isEmpty || !mounted) return;

    final options = rawOpts
        .split(RegExp(r'[,，]'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .map((label) => PropertyOptionItem(value: '', label: label))
        .toList();

    final db = await _db();
    await db.createCustomProperty(name: name, type: type, options: options);
    _notifyLocalChanged();
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: t.bg,
      appBar: AppBar(
        title: Text(l10n.localNodeManagerTitle),
        actions: [
          IconButton(
            tooltip: l10n.peerSharingTitle,
            icon: Icon(LucideIcons.radio, color: t.accent),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => const PeerSharingPage()),
            ),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 36),
              children: [
                if (_busy) ...[
                  const LinearProgressIndicator(),
                  const SizedBox(height: 12),
                ],
                // Device Identity Card
                if (_identity != null) ...[
                  BakaSectionHeader(title: l10n.localIdentitySection),
                  const SizedBox(height: 8),
                  BakaSurface(
                    padding: const EdgeInsets.all(14),
                    child: Row(
                      children: [
                        Container(
                          width: 40,
                          height: 40,
                          decoration: BoxDecoration(
                            color: t.selected,
                            borderRadius: BorderRadius.circular(
                              BakaTokens.radiusMd,
                            ),
                            border: Border.all(color: t.accent),
                          ),
                          child: Icon(
                            LucideIcons.smartphone,
                            color: t.accent,
                            size: 20,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                _displayDeviceName(l10n),
                                style: TextStyle(
                                  color: t.ink,
                                  fontSize: 15,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                l10n.localJournalStatus(
                                  _identity!.revision,
                                  _identity!.catalogRevision,
                                ),
                                style: TextStyle(
                                  color: t.muted,
                                  fontSize: 12,
                                  fontFeatures: BakaTokens.tabularFigures,
                                ),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          icon: Icon(LucideIcons.pencil, size: 17, color: t.muted),
                          onPressed: _renameDevice,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                ],

                // Android 11-15 All-Files storage permission banner
                if (_storagePermission == StoragePermissionStatus.denied) ...[
                  BakaSurface(
                    borderColor: t.warning,
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(
                              LucideIcons.folderLock,
                              size: 19,
                              color: t.warning,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    l10n.localStoragePermissionTitle,
                                    style: TextStyle(
                                      color: t.ink,
                                      fontSize: 14,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    l10n.localStoragePermissionBody,
                                    style: TextStyle(
                                      color: t.muted,
                                      fontSize: 12.5,
                                      height: 1.35,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        BakaButton(
                          label: l10n.localStoragePermissionAction,
                          icon: LucideIcons.shieldCheck,
                          size: BakaButtonSize.sm,
                          expanded: true,
                          onPressed: _requestStoragePermission,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                ],

                // Quick Import & PathMark CTAs (auto-stack if narrow or long locale)
                BakaActionGroup(
                  buttons: [
                    BakaButton(
                      label: l10n.localImportFilesAction,
                      icon: LucideIcons.filePlus,
                      size: BakaButtonSize.md,
                      onPressed: _busy ? null : _importFiles,
                    ),
                    BakaButton(
                      label: l10n.localAddFolderAction,
                      icon: LucideIcons.folderPlus,
                      intent: BakaButtonIntent.secondary,
                      size: BakaButtonSize.md,
                      onPressed: _busy ? null : _addPathMark,
                    ),
                  ],
                ),

                const SizedBox(height: 22),

                // Local Media Libraries
                BakaSectionHeader(
                  title: l10n.librariesTitle,
                  count: _libraries.length,
                  actionLabel: '+ ${l10n.localCreateLibrary}',
                  onAction: _createLibrary,
                ),
                const SizedBox(height: 8),
                if (_libraries.isEmpty)
                  BakaSurface(
                    padding: const EdgeInsets.all(14),
                    child: Text(
                      l10n.localEmptySubtitle,
                      style: TextStyle(color: t.muted, fontSize: 12.5),
                    ),
                  )
                else
                  for (final lib in _libraries) ...[
                    BakaSurface(
                      padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
                      child: Row(
                        children: [
                          Container(
                            width: 10,
                            height: 10,
                            decoration: BoxDecoration(
                              color: parseHexColor(lib.color) ?? t.violet,
                              borderRadius: BorderRadius.circular(2),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              lib.name,
                              style: TextStyle(
                                color: t.ink,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          Text(
                            '${lib.resourceCount}',
                            style: TextStyle(
                              color: t.muted,
                              fontSize: 12.5,
                              fontFeatures: BakaTokens.tabularFigures,
                            ),
                          ),
                          IconButton(
                            icon: Icon(
                              LucideIcons.trash2,
                              size: 16,
                              color: t.muted,
                            ),
                            onPressed: () async {
                              final db = await _db();
                              await db.deleteMediaLibrary(lib.id);
                              _notifyLocalChanged();
                              await _load();
                            },
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],

                const SizedBox(height: 18),

                // PathMarks
                BakaSectionHeader(
                  title: l10n.localPathMarksSection,
                  count: _pathMarks.length,
                ),
                const SizedBox(height: 8),
                if (_pathMarks.isEmpty)
                  BakaSurface(
                    padding: const EdgeInsets.all(14),
                    child: Text(
                      l10n.localPathMarksEmpty,
                      style: TextStyle(color: t.muted, fontSize: 12.5),
                    ),
                  )
                else
                  for (final mark in _pathMarks) ...[
                    BakaSurface(
                      padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
                      child: Row(
                        children: [
                          Icon(LucideIcons.folderSearch, size: 18, color: t.violet),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  mark.path,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: t.ink,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  _layerTitle(l10n, mark.layer),
                                  style: TextStyle(color: t.muted, fontSize: 11.5),
                                ),
                              ],
                            ),
                          ),
                          TextButton(
                            onPressed: _busy ? null : () => _scanMark(mark),
                            child: Text(
                              l10n.localScanNow,
                              style: TextStyle(color: t.accent),
                            ),
                          ),
                          IconButton(
                            icon: Icon(
                              LucideIcons.trash2,
                              size: 16,
                              color: t.muted,
                            ),
                            onPressed: () async {
                              final db = await _db();
                              await db.deletePathMark(mark.id);
                              await _load();
                            },
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],

                const SizedBox(height: 18),

                // Custom Properties
                BakaSectionHeader(
                  title: l10n.localCustomPropertiesSection,
                  count: _properties.length,
                  actionLabel: '+ ${l10n.localCreateProperty}',
                  onAction: _createProperty,
                ),
                const SizedBox(height: 8),
                for (final prop in _properties) ...[
                  BakaSurface(
                    padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                prop.name,
                                style: TextStyle(
                                  color: t.ink,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            IconButton(
                              icon: Icon(
                                LucideIcons.trash2,
                                size: 16,
                                color: t.muted,
                              ),
                              onPressed: () async {
                                final db = await _db();
                                await db.deleteCustomProperty(prop.id);
                                _notifyLocalChanged();
                                await _load();
                              },
                            ),
                          ],
                        ),
                        if (prop.options.isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              for (final opt in prop.options)
                                BakaChip(label: opt.label),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
              ],
            ),
    );
  }
}
