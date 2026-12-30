import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

/// A server the app has successfully connected to before, keyed by the
/// server's persistent id so an IP change or LAN/public switch does not orphan
/// or duplicate the entry.
class ServerProfile {
  const ServerProfile({
    required this.id,
    required this.name,
    required this.baseUrl,
    required this.lastConnectedAt,
    this.paired = false,
    this.alternateUrls = const [],
  });

  final String id;
  final String name;

  /// Last address that worked, e.g. `http://192.168.1.5:34567`.
  final String baseUrl;
  final DateTime lastConnectedAt;

  /// Whether this device holds a key for this server.
  ///
  /// The key itself lives in the keystore, not here — this is only the flag that says
  /// to go looking for one. Absent from profiles written before pairing existed, and
  /// it defaults to false there, which is correct: those devices have no key.
  final bool paired;

  /// Optional additional endpoints for this same server (e.g. a public HTTPS
  /// reverse proxy or Tailscale/WireGuard IP alongside the LAN address).
  final List<String> alternateUrls;

  /// Normalizes user-entered URLs consistently (defaults to `http://` when no
  /// scheme is given and trims trailing slashes).
  static String normalizeUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return '';
    final withScheme = trimmed.contains('://') ? trimmed : 'http://$trimmed';
    return withScheme.replaceFirst(RegExp(r'/+$'), '');
  }

  /// Heuristic for preferring direct LAN endpoints ahead of remote/VPN relays
  /// so at-home streaming stays fast and zero-cost.
  static bool isLikelyLanUrl(String url) {
    final uri = Uri.tryParse(url);
    final host = uri?.host.toLowerCase() ?? '';
    if (host.isEmpty) return false;
    if (host == 'localhost' || host.endsWith('.local') || host.endsWith('.lan')) {
      return true;
    }
    final parts = host.split('.');
    if (parts.length == 4) {
      final a = int.tryParse(parts[0]);
      final b = int.tryParse(parts[1]);
      if (a != null && b != null) {
        if (a == 10) return true;
        if (a == 192 && b == 168) return true;
        if (a == 172 && b >= 16 && b <= 31) return true;
        if (a == 127) return true;
      }
    }
    return false;
  }

  /// Deduplicated list of all configured endpoints (`baseUrl` first).
  List<String> get allUrls {
    final seen = <String>{};
    final result = <String>[];
    for (final raw in [baseUrl, ...alternateUrls]) {
      final normalized = normalizeUrl(raw);
      if (normalized.isNotEmpty && seen.add(normalized)) {
        result.add(normalized);
      }
    }
    return result;
  }

  /// Connection probe order: direct LAN addresses first (with short timeout),
  /// then public/VPN addresses, preserving relative priority within each tier.
  List<String> get failoverOrder {
    final all = allUrls;
    if (all.length <= 1) return all;
    final lan = <String>[];
    final remote = <String>[];
    for (final url in all) {
      if (isLikelyLanUrl(url)) {
        lan.add(url);
      } else {
        remote.add(url);
      }
    }
    return [...lan, ...remote];
  }

  ServerProfile copyWith({
    String? name,
    String? baseUrl,
    DateTime? lastConnectedAt,
    bool? paired,
    List<String>? alternateUrls,
  }) => ServerProfile(
    id: id,
    name: name ?? this.name,
    baseUrl: baseUrl ?? this.baseUrl,
    lastConnectedAt: lastConnectedAt ?? this.lastConnectedAt,
    paired: paired ?? this.paired,
    alternateUrls: alternateUrls ?? this.alternateUrls,
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'baseUrl': baseUrl,
    'lastConnectedAt': lastConnectedAt.toIso8601String(),
    'paired': paired,
    if (alternateUrls.isNotEmpty) 'alternateUrls': alternateUrls,
  };

  static ServerProfile? fromJson(Map<String, dynamic> json) {
    final id = json['id'] as String?;
    final baseUrl = json['baseUrl'] as String?;
    if (id == null || id.isEmpty || baseUrl == null || baseUrl.isEmpty) {
      return null;
    }
    final normalizedPrimary = normalizeUrl(baseUrl);
    final rawAlts = json['alternateUrls'];
    final seen = <String>{normalizedPrimary};
    final alts = <String>[];
    if (rawAlts is List) {
      for (final item in rawAlts) {
        final normalized = normalizeUrl(item.toString());
        if (normalized.isNotEmpty && seen.add(normalized)) {
          alts.add(normalized);
        }
      }
    }
    return ServerProfile(
      id: id,
      name: json['name'] as String? ?? 'Bakabase',
      baseUrl: normalizedPrimary,
      lastConnectedAt:
          DateTime.tryParse(json['lastConnectedAt'] as String? ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0),
      paired: json['paired'] as bool? ?? false,
      alternateUrls: alts,
    );
  }
}

/// Persistence for [ServerProfile]s, newest connection first.
class ServerProfileStore {
  static const _key = 'bakabase.serverProfiles';

  /// Pure merge logic, split out for testing: replaces any profile with the
  /// same id, preserves configured alternate endpoints across LAN/public
  /// failovers, and sorts by recency.
  static List<ServerProfile> merge(
    List<ServerProfile> existing,
    ServerProfile updated, {
    bool preserveAlternates = true,
  }) {
    final normalizedBase = ServerProfile.normalizeUrl(updated.baseUrl);
    ServerProfile? previous;
    for (final p in existing) {
      if (p.id == updated.id) {
        previous = p;
        break;
      }
    }

    final seen = <String>{normalizedBase};
    final mergedAlts = <String>[];

    void addAlt(String raw) {
      final norm = ServerProfile.normalizeUrl(raw);
      if (norm.isNotEmpty && seen.add(norm)) {
        mergedAlts.add(norm);
      }
    }

    for (final alt in updated.alternateUrls) {
      addAlt(alt);
    }

    if (preserveAlternates && previous != null) {
      final prevBase = ServerProfile.normalizeUrl(previous.baseUrl);
      final switchedToKnownAlt = previous.alternateUrls.any(
        (u) => ServerProfile.normalizeUrl(u) == normalizedBase,
      );
      // When switching from LAN to a configured remote fallback (or back), keep
      // the previous primary URL as an alternate so neither endpoint is lost.
      if (switchedToKnownAlt && prevBase != normalizedBase) {
        addAlt(prevBase);
      }
      for (final alt in previous.alternateUrls) {
        addAlt(alt);
      }
    }

    final next = updated.copyWith(
      baseUrl: normalizedBase,
      alternateUrls: mergedAlts,
    );

    final result = [
      next,
      ...existing.where((p) => p.id != updated.id),
    ]..sort((a, b) => b.lastConnectedAt.compareTo(a.lastConnectedAt));
    return result;
  }

  Future<List<ServerProfile>> load() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_key);
    if (raw == null) {
      return const [];
    }

    try {
      final list = jsonDecode(raw);
      if (list is! List) {
        return const [];
      }
      return list
          .whereType<Map<String, dynamic>>()
          .map(ServerProfile.fromJson)
          .whereType<ServerProfile>()
          .toList();
    } on FormatException {
      return const [];
    }
  }

  Future<List<ServerProfile>> save(
    ServerProfile profile, {
    bool preserveAlternates = true,
  }) async {
    final merged = merge(
      await load(),
      profile,
      preserveAlternates: preserveAlternates,
    );
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _key,
      jsonEncode(merged.map((p) => p.toJson()).toList()),
    );
    return merged;
  }

  /// Explicitly updates the fallback addresses for a remembered server.
  Future<List<ServerProfile>> setAlternateUrls(
    String id,
    List<String> alternateUrls,
  ) async {
    final existing = await load();
    final matches = existing.where((p) => p.id == id);
    final profile = matches.isEmpty ? null : matches.first;
    if (profile == null) return existing;

    final seen = <String>{ServerProfile.normalizeUrl(profile.baseUrl)};
    final cleaned = <String>[];
    for (final raw in alternateUrls) {
      final norm = ServerProfile.normalizeUrl(raw);
      if (norm.isNotEmpty && seen.add(norm)) {
        cleaned.add(norm);
      }
    }
    return save(
      profile.copyWith(alternateUrls: cleaned),
      preserveAlternates: false,
    );
  }

  /// Records that this device paired with (or was unpaired from) a server, leaving
  /// everything else about the profile alone.
  Future<List<ServerProfile>> setPaired(String id, bool paired) async {
    final existing = await load();
    final matches = existing.where((p) => p.id == id);
    final profile = matches.isEmpty ? null : matches.first;

    if (profile == null || profile.paired == paired) {
      return existing;
    }

    return save(profile.copyWith(paired: paired));
  }

  Future<List<ServerProfile>> remove(String id) async {
    final remaining = (await load()).where((p) => p.id != id).toList();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _key,
      jsonEncode(remaining.map((p) => p.toJson()).toList()),
    );
    return remaining;
  }
}
