/// Local mobile peer node models aligned 1:1 with Bakabase server concepts.
library;

/// Persistent identity of this mobile device as a first-class Bakabase peer node.
class LocalNodeIdentity {
  const LocalNodeIdentity({
    required this.serverId,
    required this.deviceName,
    required this.libraryEpoch,
    required this.generation,
    required this.catalogRevision,
    required this.revision,
  });

  final String serverId;
  final String deviceName;
  final String libraryEpoch;
  final String generation;
  final int catalogRevision;
  final int revision;
}

/// How a [LocalPathMark] turns entries inside its root folder into resources.
enum LocalPathMarkLayer {
  /// Each immediate child (file or subdirectory) becomes one resource.
  children('children'),

  /// Every media/archive file inside the directory tree becomes a resource.
  files('files'),

  /// The folder itself is indexed as a single resource.
  self('self');

  const LocalPathMarkLayer(this.wire);
  final String wire;

  static LocalPathMarkLayer fromWire(String? raw) => switch (raw) {
        'files' => LocalPathMarkLayer.files,
        'self' => LocalPathMarkLayer.self,
        _ => LocalPathMarkLayer.children,
      };
}

/// Mobile lightweight PathMark: binds a local directory to a local MediaLibrary
/// and defines how entries inside it are discovered into resources.
class LocalPathMark {
  const LocalPathMark({
    required this.id,
    required this.path,
    this.mediaLibraryId,
    this.layer = LocalPathMarkLayer.children,
    this.includeArchives = true,
    this.lastSyncedAt,
  });

  final int id;
  final String path;
  final int? mediaLibraryId;
  final LocalPathMarkLayer layer;
  final bool includeArchives;
  final DateTime? lastSyncedAt;
}

class LocalScanResult {
  const LocalScanResult({
    this.added = 0,
    this.updated = 0,
    this.skipped = 0,
    this.errors = const [],
  });

  final int added;
  final int updated;
  final int skipped;
  final List<String> errors;

  int get totalProcessed => added + updated + skipped;
}

class LocalJournalEntry {
  const LocalJournalEntry({
    required this.revision,
    required this.resourceId,
    this.summaryKind,
    required this.updatedAt,
  });

  final int revision;
  final int resourceId;
  final String? summaryKind;
  final DateTime updatedAt;
}
