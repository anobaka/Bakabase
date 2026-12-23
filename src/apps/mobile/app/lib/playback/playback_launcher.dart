import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../core/models.dart';
import '../core/node_client.dart';
import '../core/preferences.dart';
import '../design/baka_tokens.dart';
import '../design/baka_widgets.dart';
import '../features/player/player_page.dart';
import '../l10n/app_localizations.dart';
import 'external_players.dart';

/// Launches media playback using either the remembered default player, built-in
/// mpv (for local offline files), or the interactive BakaUI Next player sheet.
Future<void> launchMediaPlayback({
  required BuildContext context,
  required WidgetRef ref,
  required BakabaseNodeClient node,
  required int resourceId,
  required String resourceTitle,
  required List<ResourceMediaItem> queue,
  required int index,
  double? initialPositionSeconds,
  String? coverPath,
  bool forceSheet = false,
}) async {
  // Local files play directly in built-in libmpv offline with zero HTTP overhead.
  if (!node.supportsExternalStreamUrl && !forceSheet) {
    await _openBuiltIn(
      context: context,
      node: node,
      resourceId: resourceId,
      resourceTitle: resourceTitle,
      queue: queue,
      index: index,
      initialPositionSeconds: initialPositionSeconds,
      coverPath: coverPath,
    );
    return;
  }

  final prefs = ref.read(mobilePreferencesProvider);
  final item = queue[index];

  if (!forceSheet && prefs.rememberDefaultPlayer) {
    if (prefs.defaultPlayerId == 'built_in') {
      await _openBuiltIn(
        context: context,
        node: node,
        resourceId: resourceId,
        resourceTitle: resourceTitle,
        queue: queue,
        index: index,
        initialPositionSeconds: initialPositionSeconds,
        coverPath: coverPath,
      );
      return;
    }
    final external = ExternalPlayer.byId(prefs.defaultPlayerId);
    if (external != null && node.supportsExternalStreamUrl) {
      await _openExternal(
        context: context,
        node: node,
        resourceId: resourceId,
        item: item,
        player: external,
      );
      return;
    }
  }

  await showExternalPlayerSheet(
    context: context,
    ref: ref,
    node: node,
    resourceId: resourceId,
    resourceTitle: resourceTitle,
    queue: queue,
    index: index,
    item: item,
    initialPositionSeconds: initialPositionSeconds,
    coverPath: coverPath,
    includeBuiltIn: true,
  );
}

Future<void> _openBuiltIn({
  required BuildContext context,
  required BakabaseNodeClient node,
  required int resourceId,
  required String resourceTitle,
  required List<ResourceMediaItem> queue,
  required int index,
  double? initialPositionSeconds,
  String? coverPath,
}) async {
  final item = queue[index];
  final mediaKind = item.isAudio ? 'audio' : 'video';
  await Navigator.of(context).push(
    MaterialPageRoute(
      builder: (_) => PlayerPage(
        node: node,
        resourceId: resourceId,
        resourceTitle: resourceTitle,
        items: queue,
        initialIndex: index,
        initialPositionSeconds: initialPositionSeconds,
        coverPath: coverPath,
        onStarted: () {
          node.analytics?.capture('playback_started', {
            'media_kind': mediaKind,
            'player': 'built_in',
            'playback_mode': 'native',
          });
        },
      ),
    ),
  );
}

Future<void> _openExternal({
  required BuildContext context,
  required BakabaseNodeClient node,
  required int resourceId,
  required ResourceMediaItem item,
  required ExternalPlayer player,
}) async {
  final l10n = AppLocalizations.of(context)!;
  final streamUrl = await node.resolvePlayableUrl(item);
  final mediaKind = item.isAudio ? 'audio' : 'video';

  final ok = await player.launch(streamUrl, isAudio: item.isAudio);
  node.analytics?.capture('playback_handoff', {
    'outcome': ok ? 'success' : 'failed',
    'media_kind': mediaKind,
    'player': 'external',
    'playback_mode': 'external_player',
  });

  if (ok) {
    unawaited(node.markPlayed(resourceId, item: item.key).catchError((_) {}));
  } else if (context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(l10n.couldNotOpenPlayer(player.name))),
    );
  }
}

/// Shows the BakaUI Next bottom sheet to choose built-in mpv, external native
/// players, or copy stream/file path.
Future<void> showExternalPlayerSheet({
  required BuildContext context,
  WidgetRef? ref,
  required BakabaseNodeClient node,
  required int resourceId,
  String? resourceTitle,
  List<ResourceMediaItem>? queue,
  int index = 0,
  required ResourceMediaItem item,
  double? initialPositionSeconds,
  String? coverPath,
  bool includeBuiltIn = true,
}) async {
  final l10n = AppLocalizations.of(context)!;
  final t = BakaTokens.of(context);
  final players = node.supportsExternalStreamUrl
      ? ExternalPlayer.forThisDevice()
      : const <ExternalPlayer>[];
  var remember =
      ref?.read(mobilePreferencesProvider).rememberDefaultPlayer ?? false;

  await showBakaSheet<void>(
    context: context,
    title: l10n.playHere,
    builder: (sheetCtx) => StatefulBuilder(
      builder: (sheetCtx, setSheetState) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
        children: [
          Text(
            item.displayName,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(color: t.muted, fontSize: 12.5),
          ),
          const SizedBox(height: 10),
          if (includeBuiltIn)
            _PlayerOptionTile(
              icon: item.isAudio ? LucideIcons.music : LucideIcons.play,
              label: l10n.builtInPlayer,
              highlight: true,
              onTap: () {
                Navigator.of(sheetCtx).pop();
                if (ref != null && remember) {
                  ref
                      .read(mobilePreferencesProvider.notifier)
                      .setDefaultPlayer('built_in', remember: true);
                }
                _openBuiltIn(
                  context: context,
                  node: node,
                  resourceId: resourceId,
                  resourceTitle: resourceTitle ?? item.displayName,
                  queue: queue ?? [item],
                  index: index,
                  initialPositionSeconds: initialPositionSeconds,
                  coverPath: coverPath,
                );
              },
            ),
          for (final player in players)
            _PlayerOptionTile(
              icon: LucideIcons.externalLink,
              label: player.id == 'chooser' ? l10n.otherPlayer : player.name,
              onTap: () {
                Navigator.of(sheetCtx).pop();
                if (ref != null && remember) {
                  ref
                      .read(mobilePreferencesProvider.notifier)
                      .setDefaultPlayer(player.id, remember: true);
                }
                _openExternal(
                  context: context,
                  node: node,
                  resourceId: resourceId,
                  item: item,
                  player: player,
                );
              },
            ),
          _PlayerOptionTile(
            icon: LucideIcons.copy,
            label: l10n.copyStreamLink,
            onTap: () async {
              Navigator.of(sheetCtx).pop();
              final url = await node.resolvePlayableUrl(item);
              await Clipboard.setData(ClipboardData(text: url));
              node.analytics?.capture('playback_handoff', {
                'outcome': 'success',
                'media_kind': item.isAudio ? 'audio' : 'video',
                'player': 'external',
                'playback_mode': 'clipboard',
              });
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text(l10n.streamLinkCopied)),
                );
              }
            },
          ),
          if (ref != null && includeBuiltIn && node.supportsExternalStreamUrl) ...[
            const Divider(height: 20),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(
                l10n.rememberDefaultPlayer,
                style: TextStyle(color: t.text, fontSize: 13.5),
              ),
              value: remember,
              onChanged: (v) {
                setSheetState(() => remember = v);
                ref
                    .read(mobilePreferencesProvider.notifier)
                    .setRememberDefaultPlayer(v);
              },
            ),
          ],
        ],
      ),
    ),
  );
}

class _PlayerOptionTile extends StatelessWidget {
  const _PlayerOptionTile({
    required this.icon,
    required this.label,
    required this.onTap,
    this.highlight = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    final t = BakaTokens.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: BakaSurface(
        onTap: onTap,
        selected: highlight,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        child: Row(
          children: [
            Icon(icon, size: 18, color: highlight ? t.accent : t.text),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                label,
                style: TextStyle(
                  color: t.ink,
                  fontSize: 14,
                  fontWeight: highlight ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
            ),
            Icon(LucideIcons.chevronRight, size: 16, color: t.muted),
          ],
        ),
      ),
    );
  }
}
