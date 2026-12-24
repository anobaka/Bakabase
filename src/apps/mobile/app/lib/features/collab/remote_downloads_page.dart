import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/api_client.dart';
import '../../core/models.dart';
import '../../design/baka_tokens.dart';
import '../../design/baka_widgets.dart';
import '../../l10n/app_localizations.dart';

/// Phase 4 — Remote Download Center & Acquisition Queue manager for the
/// connected PC / NAS:
/// - Feed a webpage URL or magnet link directly to server acquisition
/// - Monitor acquisition tasks & unblock extraction-password-blocked tasks
/// - Control Download Center tasks (start / stop / retry / delete)
class RemoteDownloadsPage extends StatefulWidget {
  const RemoteDownloadsPage({
    super.key,
    required this.api,
    required this.serverName,
  });

  final BakabaseApiClient api;
  final String serverName;

  @override
  State<RemoteDownloadsPage> createState() => _RemoteDownloadsPageState();
}

class _RemoteDownloadsPageState extends State<RemoteDownloadsPage> {
  final TextEditingController _urlController = TextEditingController();
  int _tab = 0; // 0 = Acquisitions, 1 = Downloads
  List<RemoteAcquisitionTask> _acquisitions = const [];
  List<RemoteDownloadTask> _downloads = const [];
  bool _loading = true;
  bool _submittingUrl = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    _urlController.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait<dynamic>([
        widget.api.acquisitions(),
        widget.api.downloadCenterTasks(),
      ]);
      if (!mounted) return;
      setState(() {
        _acquisitions = results[0] as List<RemoteAcquisitionTask>;
        _downloads = results[1] as List<RemoteDownloadTask>;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _feedUrl() async {
    final l10n = AppLocalizations.of(context)!;
    final url = _urlController.text.trim();
    if (url.isEmpty) return;
    setState(() => _submittingUrl = true);
    try {
      await widget.api.createAcquisitionFromUrl(url);
      _urlController.clear();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.collabFeedUrlSuccess)),
      );
      await _refresh();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _submittingUrl = false);
    }
  }

  Future<void> _submitPasswordFor(RemoteAcquisitionTask task) async {
    final l10n = AppLocalizations.of(context)!;
    var draft = '';
    final password = await showBakaModal<String>(
      context: context,
      title: l10n.collabSubmitPasswordAction,
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            task.displayTitle,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: BakaTokens.of(context).muted,
              fontSize: 12.5,
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            autofocus: true,
            onChanged: (v) => draft = v,
            decoration: InputDecoration(labelText: l10n.collabPasswordLabel),
            onSubmitted: (v) => Navigator.of(context).pop(v),
          ),
        ],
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
          onPressed: () => Navigator.of(context).pop(draft),
        ),
      ],
    );
    if (password == null || !mounted) return;

    try {
      await widget.api.resumeAcquisition(task.id, password: password.trim());
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.collabResumedToast)),
      );
      await _refresh();
    } on ApiException catch (e) {
      if (!mounted) return;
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
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              l10n.collabDownloadsTitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 16),
            ),
            Text(
              widget.serverName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: t.muted, fontSize: 11.5),
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: Icon(LucideIcons.refreshCw, size: 18, color: t.muted),
            onPressed: _refresh,
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 36),
          children: [
            // Feed link / magnet card
            BakaSurface(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.send, size: 16, color: t.accent),
                      const SizedBox(width: 8),
                      Text(
                        l10n.collabFeedUrlTitle,
                        style: TextStyle(
                          color: t.ink,
                          fontWeight: FontWeight.w700,
                          fontSize: 14,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _urlController,
                          decoration: InputDecoration(
                            hintText: l10n.collabFeedUrlHint,
                            isDense: true,
                          ),
                          onSubmitted: (_) => _feedUrl(),
                        ),
                      ),
                      const SizedBox(width: 8),
                      BakaButton(
                        label: l10n.collabFeedUrlSubmit,
                        size: BakaButtonSize.sm,
                        loading: _submittingUrl,
                        onPressed: _submittingUrl ? null : _feedUrl,
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            BakaSegmentedControl<int>(
              value: _tab,
              onChanged: (v) => setState(() => _tab = v),
              segments: [
                (0, '${l10n.collabTabAcquisitions} (${_acquisitions.length})'),
                (1, '${l10n.collabTabDownloads} (${_downloads.length})'),
              ],
            ),
            const SizedBox(height: 14),

            if (_loading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 40),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_error != null)
              BakaEmptyState(
                icon: LucideIcons.circleAlert,
                title: _error!,
                actionLabel: l10n.retry,
                onAction: _refresh,
              )
            else if (_tab == 0)
              ..._buildAcquisitionsList(t, l10n)
            else
              ..._buildDownloadsList(t, l10n),
          ],
        ),
      ),
    );
  }

  List<Widget> _buildAcquisitionsList(BakaTokens t, AppLocalizations l10n) {
    if (_acquisitions.isEmpty) {
      return [
        BakaEmptyState(
          icon: LucideIcons.inbox,
          title: l10n.collabNoTasks,
        ),
      ];
    }
    return [
      for (final task in _acquisitions) ...[
        BakaSurface(
          borderColor: task.needsUserInput ? t.warning : null,
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      task.displayTitle,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: t.ink,
                        fontWeight: FontWeight.w700,
                        fontSize: 14,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(
                      color: (task.needsUserInput ? t.warning : t.violet)
                          .withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(BakaTokens.radiusSm),
                    ),
                    child: Text(
                      task.needsUserInput
                          ? l10n.collabNeedsInputBadge
                          : (task.stage.isEmpty ? '#${task.status}' : task.stage.toUpperCase()),
                      style: TextStyle(
                        color: task.needsUserInput ? t.warning : t.violet,
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ],
              ),
              if (task.error != null && task.error!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  task.error!,
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: t.danger, fontSize: 12),
                ),
              ],
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (task.needsUserInput)
                    BakaButton(
                      label: l10n.collabSubmitPasswordAction,
                      icon: LucideIcons.keyRound,
                      size: BakaButtonSize.sm,
                      onPressed: () => _submitPasswordFor(task),
                    ),
                  BakaButton(
                    label: l10n.retry,
                    icon: LucideIcons.rotateCw,
                    intent: BakaButtonIntent.secondary,
                    size: BakaButtonSize.sm,
                    onPressed: () async {
                      await widget.api.retryAcquisition(task.id);
                      await _refresh();
                    },
                  ),
                  if (!task.isFinished)
                    BakaButton(
                      label: l10n.cancel,
                      intent: BakaButtonIntent.ghost,
                      size: BakaButtonSize.sm,
                      onPressed: () async {
                        await widget.api.cancelAcquisition(task.id);
                        await _refresh();
                      },
                    ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
      ],
    ];
  }

  List<Widget> _buildDownloadsList(BakaTokens t, AppLocalizations l10n) {
    if (_downloads.isEmpty) {
      return [
        BakaEmptyState(
          icon: LucideIcons.download,
          title: l10n.collabNoTasks,
        ),
      ];
    }
    return [
      for (final dl in _downloads) ...[
        BakaSurface(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      dl.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: t.ink,
                        fontWeight: FontWeight.w700,
                        fontSize: 14,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    '${(dl.progress * 100).round()}%',
                    style: TextStyle(
                      color: t.accent,
                      fontWeight: FontWeight.w700,
                      fontSize: 12.5,
                      fontFeatures: BakaTokens.tabularFigures,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              BakaProgressBar(value: dl.progress),
              if (dl.error != null && dl.error!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  dl.error!,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: t.danger, fontSize: 12),
                ),
              ],
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  BakaButton(
                    label: l10n.retry,
                    icon: LucideIcons.rotateCw,
                    intent: BakaButtonIntent.secondary,
                    size: BakaButtonSize.sm,
                    onPressed: () async {
                      await widget.api.retryDownloadCenterTask(dl.id);
                      await _refresh();
                    },
                  ),
                  BakaButton(
                    label: l10n.stopAction,
                    icon: LucideIcons.square,
                    intent: BakaButtonIntent.ghost,
                    size: BakaButtonSize.sm,
                    onPressed: () async {
                      await widget.api.stopDownloadCenterTask(dl.id);
                      await _refresh();
                    },
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
      ],
    ];
  }
}
