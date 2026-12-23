/// Parsed payload of a Bakabase QR pairing URI emitted by
/// `POST /remote-access/pairing/code`:
/// `bakabase://pair?v=1&serverId=...&name=...&code=123456&url=http://192.168.1.5:34567`
class PairingQrPayload {
  const PairingQrPayload({
    required this.code,
    required this.urls,
    this.serverId,
    this.serverName,
    this.version = 1,
  });

  final int version;
  final String? serverId;
  final String? serverName;
  final String code;

  /// Candidate HTTP(S) base URLs reported by the host, in preference order.
  final List<String> urls;

  /// Parses [raw] into a [PairingQrPayload], or returns null when it is not a
  /// valid Bakabase pairing QR URI.
  static PairingQrPayload? tryParse(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;

    final uri = Uri.tryParse(trimmed);
    if (uri == null || uri.scheme.toLowerCase() != 'bakabase') {
      return null;
    }
    final action = uri.host.isNotEmpty
        ? uri.host.toLowerCase()
        : uri.path.replaceFirst(RegExp(r'^/'), '').toLowerCase();
    if (action != 'pair') {
      return null;
    }

    final params = uri.queryParametersAll;
    final code = params['code']?.firstOrNull?.trim() ?? '';
    if (code.isEmpty) {
      return null;
    }

    final urls = <String>[];
    for (final rawUrl in params['url'] ?? const <String>[]) {
      final normalized = _normalizeBaseUrl(rawUrl);
      if (normalized != null && !urls.contains(normalized)) {
        urls.add(normalized);
      }
    }
    if (urls.isEmpty) {
      return null;
    }

    final version = int.tryParse(params['v']?.firstOrNull ?? '') ?? 1;
    final serverId = params['serverId']?.firstOrNull?.trim();
    final serverName = params['name']?.firstOrNull?.trim();

    return PairingQrPayload(
      version: version,
      serverId: (serverId != null && serverId.isNotEmpty) ? serverId : null,
      serverName:
          (serverName != null && serverName.isNotEmpty) ? serverName : null,
      code: code,
      urls: urls,
    );
  }

  static String? _normalizeBaseUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    final uri = Uri.tryParse(trimmed);
    if (uri == null ||
        (uri.scheme != 'http' && uri.scheme != 'https') ||
        uri.host.isEmpty) {
      return null;
    }
    return trimmed.replaceFirst(RegExp(r'/+$'), '');
  }
}
