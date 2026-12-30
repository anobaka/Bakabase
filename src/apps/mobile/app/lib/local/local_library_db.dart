import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';

import '../core/api_client.dart';
import '../core/device_name.dart';
import '../core/generated/server_constants.dart';
import '../core/list_string.dart';
import '../core/models.dart';
import 'local_media_inspector.dart';
import 'local_models.dart';

/// SQLite-backed Local Library Engine for Bakabase Mobile as a First-Class Peer.
///
/// Implements the exact Bakabase domain concepts (MediaLibrary, Resource,
/// PathMark, PropertyPool/CustomProperty, SavedSearch, Playlist, Collection,
/// PlayHistory, ConsumptionProgress) plus `metadata_journal` revision tracking
/// so Phase 3 `MetadataSourceFeed` can export snapshots and deltas to PC/NAS.
class LocalLibraryDatabase {
  LocalLibraryDatabase._(this._db);

  static const int _schemaVersion = 3;
  static const Uuid _uuid = Uuid();

  final Database _db;

  /// Opens the persistent mobile SQLite database inside app support storage.
  static Future<LocalLibraryDatabase> openDefault() async {
    final dir = await getApplicationSupportDirectory();
    final dbPath = p.join(dir.path, 'bakabase_local_node.db');
    final db = await openDatabase(
      dbPath,
      version: _schemaVersion,
      onCreate: _onCreate,
      onUpgrade: _onUpgrade,
    );
    final instance = LocalLibraryDatabase._(db);
    await instance._ensureIdentity();
    return instance;
  }

  /// Opens a database with an explicit [DatabaseFactory] and [path] (e.g.
  /// `inMemoryDatabasePath` with `databaseFactoryFfi` in unit tests).
  static Future<LocalLibraryDatabase> openWithFactory(
    DatabaseFactory factory,
    String path,
  ) async {
    final db = await factory.openDatabase(
      path,
      options: OpenDatabaseOptions(
        version: _schemaVersion,
        onCreate: _onCreate,
        onUpgrade: _onUpgrade,
      ),
    );
    final instance = LocalLibraryDatabase._(db);
    await instance._ensureIdentity();
    return instance;
  }

  Future<void> close() => _db.close();

  static Future<void> _onCreate(Database db, int version) async {
    await db.execute('''
      CREATE TABLE node_identity (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        server_id TEXT NOT NULL,
        device_name TEXT NOT NULL,
        library_epoch TEXT NOT NULL,
        generation TEXT NOT NULL,
        catalog_revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE media_libraries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        color TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE resources (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL UNIQUE,
        display_name TEXT,
        file_name TEXT,
        is_file INTEGER NOT NULL DEFAULT 0,
        parent_id INTEGER,
        pinned INTEGER NOT NULL DEFAULT 0,
        like_count INTEGER NOT NULL DEFAULT 0,
        played_at TEXT,
        cover_paths_json TEXT,
        rating REAL,
        introduction TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        file_modified_at TEXT
      )
    ''');
    await db.execute('CREATE INDEX idx_resources_parent ON resources(parent_id)');
    await db.execute('CREATE INDEX idx_resources_created ON resources(created_at)');

    await db.execute('''
      CREATE TABLE resource_library_mappings (
        resource_id INTEGER NOT NULL,
        media_library_id INTEGER NOT NULL,
        PRIMARY KEY (resource_id, media_library_id)
      )
    ''');

    await db.execute('''
      CREATE TABLE custom_properties (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type INTEGER NOT NULL,
        options_json TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE property_values (
        resource_id INTEGER NOT NULL,
        property_pool INTEGER NOT NULL,
        property_id INTEGER NOT NULL,
        scope INTEGER NOT NULL DEFAULT 0,
        value TEXT,
        PRIMARY KEY (resource_id, property_pool, property_id, scope)
      )
    ''');

    await db.execute('''
      CREATE TABLE path_marks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL,
        media_library_id INTEGER,
        layer_mode TEXT NOT NULL DEFAULT 'children',
        include_archives INTEGER NOT NULL DEFAULT 1,
        last_synced_at TEXT,
        created_at TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE saved_searches (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT,
        search_json TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      )
    ''');

    await db.execute('''
      CREATE TABLE playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        items_json TEXT NOT NULL DEFAULT '[]',
        sort_order INTEGER NOT NULL DEFAULT 0
      )
    ''');

    await db.execute('''
      CREATE TABLE collections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        color TEXT,
        cover_path TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      )
    ''');

    await db.execute('''
      CREATE TABLE collection_members (
        collection_id INTEGER NOT NULL,
        resource_id INTEGER NOT NULL,
        is_ignored INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (collection_id, resource_id)
      )
    ''');

    await db.execute('''
      CREATE TABLE play_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        resource_id INTEGER NOT NULL,
        item TEXT,
        played_at TEXT NOT NULL
      )
    ''');
    await db.execute(
      'CREATE INDEX idx_play_history_dt ON play_history(played_at DESC)',
    );

    await db.execute('''
      CREATE TABLE consumption_progress (
        resource_id INTEGER PRIMARY KEY,
        item_key TEXT,
        media_type INTEGER NOT NULL,
        position_seconds REAL,
        duration_seconds REAL,
        page_index INTEGER,
        total_pages INTEGER,
        reading_mode TEXT,
        completed INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE metadata_journal (
        revision INTEGER PRIMARY KEY AUTOINCREMENT,
        resource_id INTEGER NOT NULL,
        summary_kind TEXT,
        updated_at TEXT NOT NULL
      )
    ''');

    await _createRemoteCatalogTables(db);
    await _createOfflineMediaTables(db);
  }

  static Future<void> _onUpgrade(
    Database db,
    int oldVersion,
    int newVersion,
  ) async {
    if (oldVersion < 2) {
      await _createRemoteCatalogTables(db);
    }
    if (oldVersion < 3) {
      await _createOfflineMediaTables(db);
    }
  }

  static Future<void> _createOfflineMediaTables(Database db) async {
    await db.execute('''
      CREATE TABLE IF NOT EXISTS offline_media_packages (
        server_id TEXT NOT NULL,
        resource_id INTEGER NOT NULL,
        server_name TEXT NOT NULL,
        title TEXT NOT NULL,
        cover_local_path TEXT,
        manifest_json TEXT NOT NULL,
        total_bytes INTEGER NOT NULL DEFAULT 0,
        downloaded_at TEXT NOT NULL,
        PRIMARY KEY (server_id, resource_id)
      )
    ''');

    await db.execute('''
      CREATE TABLE IF NOT EXISTS offline_progress_outbox (
        server_id TEXT NOT NULL,
        resource_id INTEGER NOT NULL,
        item_key TEXT,
        media_type INTEGER NOT NULL,
        position_seconds REAL,
        duration_seconds REAL,
        page_index INTEGER,
        total_pages INTEGER,
        reading_mode TEXT,
        completed INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (server_id, resource_id)
      )
    ''');
  }

  static Future<void> _createRemoteCatalogTables(Database db) async {
    await db.execute('''
      CREATE TABLE IF NOT EXISTS remote_catalog_meta (
        server_id TEXT PRIMARY KEY,
        server_name TEXT NOT NULL,
        item_count INTEGER NOT NULL DEFAULT 0,
        synced_at TEXT NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE IF NOT EXISTS remote_catalog_cache (
        server_id TEXT NOT NULL,
        resource_id INTEGER NOT NULL,
        display_name TEXT,
        file_name TEXT,
        path TEXT,
        libraries_json TEXT,
        properties_json TEXT,
        like_count INTEGER NOT NULL DEFAULT 0,
        pinned INTEGER NOT NULL DEFAULT 0,
        rating REAL,
        played_at TEXT,
        PRIMARY KEY (server_id, resource_id)
      )
    ''');
    await db.execute(
      'CREATE INDEX IF NOT EXISTS idx_remote_cache_server ON remote_catalog_cache(server_id)',
    );
  }

  Future<void> _ensureIdentity() async {
    final existing = await _db.query('node_identity', where: 'id = 1');
    if (existing.isNotEmpty) {
      final currentName = existing.first['device_name'] as String?;
      if (isPlaceholderDeviceName(currentName)) {
        final healed = resolveFriendlyDefaultDeviceName(
          fallback: 'Bakabase Mobile',
        );
        await _db.update(
          'node_identity',
          {'device_name': healed},
          where: 'id = 1',
        );
      }
      return;
    }

    final defaultName = resolveFriendlyDefaultDeviceName(
      fallback: 'Bakabase Mobile',
    );

    await _db.insert('node_identity', {
      'id': 1,
      'server_id': _uuid.v4(),
      'device_name': defaultName,
      'library_epoch': _uuid.v4().replaceAll('-', ''),
      'generation': _uuid.v4().replaceAll('-', ''),
      'catalog_revision': 1,
      'created_at': DateTime.now().toUtc().toIso8601String(),
    });
  }

  Future<void> _recordResourceJournal(int resourceId, {String? summaryKind}) async {
    await _db.insert('metadata_journal', {
      'resource_id': resourceId,
      'summary_kind': summaryKind,
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    });
  }

  Future<void> _bumpCatalogRevision({bool resetGeneration = false}) async {
    if (resetGeneration) {
      await _db.rawUpdate(
        'UPDATE node_identity SET catalog_revision = catalog_revision + 1, generation = ? WHERE id = 1',
        [_uuid.v4().replaceAll('-', '')],
      );
    } else {
      await _db.rawUpdate(
        'UPDATE node_identity SET catalog_revision = catalog_revision + 1 WHERE id = 1',
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Identity & Metadata Journal (Phase 3 ready)
  // ---------------------------------------------------------------------------

  Future<LocalNodeIdentity> getIdentity() async {
    await _ensureIdentity();
    final row = (await _db.query('node_identity', where: 'id = 1')).first;
    final maxRevRows = await _db.rawQuery(
      'SELECT COALESCE(MAX(revision), 0) AS rev FROM metadata_journal',
    );
    final rev = (maxRevRows.first['rev'] as num?)?.toInt() ?? 0;

    return LocalNodeIdentity(
      serverId: row['server_id'] as String,
      deviceName: row['device_name'] as String,
      libraryEpoch: row['library_epoch'] as String,
      generation: row['generation'] as String,
      catalogRevision: (row['catalog_revision'] as num).toInt(),
      revision: rev,
    );
  }

  Future<void> renameDevice(String name) async {
    final trimmed = name.trim();
    if (trimmed.isEmpty) return;
    await _db.update(
      'node_identity',
      {'device_name': trimmed},
      where: 'id = 1',
    );
  }

  Future<List<LocalJournalEntry>> getJournalChanges(
    int afterRevision, {
    int limit = 100,
  }) async {
    final rows = await _db.query(
      'metadata_journal',
      where: 'revision > ?',
      whereArgs: [afterRevision],
      orderBy: 'revision ASC',
      limit: limit,
    );
    return rows
        .map(
          (r) => LocalJournalEntry(
            revision: (r['revision'] as num).toInt(),
            resourceId: (r['resource_id'] as num).toInt(),
            summaryKind: r['summary_kind'] as String?,
            updatedAt:
                DateTime.tryParse(r['updated_at'] as String? ?? '')?.toUtc() ??
                DateTime.now().toUtc(),
          ),
        )
        .toList();
  }

  Future<List<LocalJournalEntry>> getJournalChangesRange(
    int afterRevision,
    int throughRevision, {
    int limit = 100,
  }) async {
    final rows = await _db.query(
      'metadata_journal',
      where: 'revision > ? AND revision <= ?',
      whereArgs: [afterRevision, throughRevision],
      orderBy: 'revision ASC',
      limit: limit,
    );
    return rows
        .map(
          (r) => LocalJournalEntry(
            revision: (r['revision'] as num).toInt(),
            resourceId: (r['resource_id'] as num).toInt(),
            summaryKind: r['summary_kind'] as String?,
            updatedAt:
                DateTime.tryParse(r['updated_at'] as String? ?? '')?.toUtc() ??
                DateTime.now().toUtc(),
          ),
        )
        .toList();
  }

  Future<List<int>> getResourceIdsAfter(int afterId, int limit) async {
    final rows = await _db.query(
      'resources',
      columns: ['id'],
      where: 'id > ?',
      whereArgs: [afterId],
      orderBy: 'id ASC',
      limit: limit,
    );
    return rows.map((r) => (r['id'] as num).toInt()).toList();
  }

  Future<Map<int, int>> getLatestRevisionsForResources(List<int> ids) async {
    if (ids.isEmpty) return const {};
    final placeholders = List.filled(ids.length, '?').join(',');
    final rows = await _db.rawQuery(
      'SELECT resource_id, MAX(revision) AS rev FROM metadata_journal WHERE resource_id IN ($placeholders) GROUP BY resource_id',
      ids,
    );
    return {
      for (final r in rows)
        (r['resource_id'] as num).toInt(): (r['rev'] as num?)?.toInt() ?? 0,
    };
  }

  Future<Map<int, Map<String, Object?>>> getRawResourceTimestamps(
    List<int> ids,
  ) async {
    if (ids.isEmpty) return const {};
    final placeholders = List.filled(ids.length, '?').join(',');
    final rows = await _db.query(
      'resources',
      columns: ['id', 'created_at', 'updated_at', 'file_modified_at', 'played_at'],
      where: 'id IN ($placeholders)',
      whereArgs: ids,
    );
    return {for (final r in rows) (r['id'] as num).toInt(): r};
  }

  Future<bool> isPathServedByLocalLibrary(String targetPath) async {
    final basePath = LocalMediaInspector.splitArchiveEntry(targetPath)?.$1 ??
        targetPath;
    final normalized = p.normalize(basePath);
    if (normalized.isEmpty) return false;
    final rows = await _db.query(
      'resources',
      columns: ['path', 'is_file', 'cover_paths_json'],
    );
    for (final r in rows) {
      final rPath = p.normalize((r['path'] as String?) ?? '');
      if (rPath.isEmpty) continue;
      if (normalized == rPath) return true;
      final isFile = (r['is_file'] as num?)?.toInt() == 1;
      if (!isFile && p.isWithin(rPath, normalized)) return true;
      final coversJson = r['cover_paths_json'] as String?;
      if (coversJson != null && coversJson.contains(normalized)) return true;
    }
    return false;
  }

  Future<void> deleteResourceRecord(int id) async {
    await _db.delete(
      'resource_library_mappings',
      where: 'resource_id = ?',
      whereArgs: [id],
    );
    await _db.delete(
      'property_values',
      where: 'resource_id = ?',
      whereArgs: [id],
    );
    await _db.delete(
      'collection_members',
      where: 'resource_id = ?',
      whereArgs: [id],
    );
    await _db.delete('resources', where: 'id = ?', whereArgs: [id]);
    await _recordResourceJournal(id);
  }

  // ---------------------------------------------------------------------------
  // Overview & Media Libraries
  // ---------------------------------------------------------------------------

  Future<DashboardOverview> getDashboardOverview() async {
    final libs = await getMediaLibraries();
    final totalRes = Sqflite.firstIntValue(
          await _db.rawQuery('SELECT COUNT(*) FROM resources'),
        ) ??
        0;
    final totalCols = Sqflite.firstIntValue(
          await _db.rawQuery('SELECT COUNT(*) FROM collections'),
        ) ??
        0;

    final now = DateTime.now();
    final monday = DateTime(now.year, now.month, now.day)
        .subtract(Duration(days: now.weekday - 1))
        .toUtc()
        .toIso8601String();
    final addedThisWeek = Sqflite.firstIntValue(
          await _db.rawQuery(
            'SELECT COUNT(*) FROM resources WHERE created_at >= ?',
            [monday],
          ),
        ) ??
        0;

    return DashboardOverview(
      totalResourceCount: totalRes,
      localResourceCount: totalRes,
      pendingResourceCount: 0,
      collectionCount: totalCols,
      mediaLibraryCount: libs.length,
      thisWeekAddedCount: addedThisWeek,
      mediaLibraries: libs.take(6).toList(),
    );
  }

  Future<List<MediaLibrary>> getMediaLibraries() async {
    final rows = await _db.rawQuery('''
      SELECT m.id, m.name, m.color,
             COUNT(r.resource_id) AS resource_count
      FROM media_libraries m
      LEFT JOIN resource_library_mappings r ON r.media_library_id = m.id
      GROUP BY m.id
      ORDER BY m.sort_order ASC, m.id ASC
    ''');
    return rows
        .map(
          (r) => MediaLibrary(
            id: (r['id'] as num).toInt(),
            name: r['name'] as String? ?? '',
            color: r['color'] as String?,
            resourceCount: (r['resource_count'] as num?)?.toInt() ?? 0,
          ),
        )
        .toList();
  }

  Future<MediaLibrary> createMediaLibrary(String name, {String? color}) async {
    final id = await _db.insert('media_libraries', {
      'name': name.trim(),
      'color': color,
      'sort_order': 0,
      'created_at': DateTime.now().toUtc().toIso8601String(),
    });
    await _bumpCatalogRevision();
    return MediaLibrary(
      id: id,
      name: name.trim(),
      resourceCount: 0,
      color: color,
    );
  }

  Future<void> deleteMediaLibrary(int id) async {
    await _db.delete(
      'resource_library_mappings',
      where: 'media_library_id = ?',
      whereArgs: [id],
    );
    await _db.update(
      'path_marks',
      {'media_library_id': null},
      where: 'media_library_id = ?',
      whereArgs: [id],
    );
    await _db.delete('media_libraries', where: 'id = ?', whereArgs: [id]);
    await _bumpCatalogRevision(resetGeneration: true);
  }

  Future<MediaLibrary?> updateMediaLibrary(
    int id, {
    String? name,
    String? color,
  }) async {
    final patch = <String, Object?>{};
    if (name != null && name.trim().isNotEmpty) patch['name'] = name.trim();
    if (color != null) patch['color'] = color;
    if (patch.isNotEmpty) {
      await _db.update(
        'media_libraries',
        patch,
        where: 'id = ?',
        whereArgs: [id],
      );
      await _bumpCatalogRevision();
    }
    final all = await getMediaLibraries();
    for (final lib in all) {
      if (lib.id == id) return lib;
    }
    return null;
  }

  Future<void> setResourceMediaLibraries(
    List<int> resourceIds,
    List<int> mediaLibraryIds,
  ) async {
    for (final rid in resourceIds) {
      await _db.delete(
        'resource_library_mappings',
        where: 'resource_id = ?',
        whereArgs: [rid],
      );
      for (final lid in mediaLibraryIds) {
        await _db.insert(
          'resource_library_mappings',
          {'resource_id': rid, 'media_library_id': lid},
          conflictAlgorithm: ConflictAlgorithm.ignore,
        );
      }
      await _recordResourceJournal(rid);
    }
  }

  // ---------------------------------------------------------------------------
  // PathMarks & Local Scanning / File Import
  // ---------------------------------------------------------------------------

  Future<List<LocalPathMark>> getPathMarks() async {
    final rows = await _db.query('path_marks', orderBy: 'id DESC');
    return rows
        .map(
          (r) => LocalPathMark(
            id: (r['id'] as num).toInt(),
            path: r['path'] as String,
            mediaLibraryId: (r['media_library_id'] as num?)?.toInt(),
            layer: LocalPathMarkLayer.fromWire(r['layer_mode'] as String?),
            includeArchives: (r['include_archives'] as num?)?.toInt() != 0,
            lastSyncedAt:
                DateTime.tryParse(r['last_synced_at'] as String? ?? ''),
          ),
        )
        .toList();
  }

  Future<LocalPathMark> addPathMark({
    required String path,
    int? mediaLibraryId,
    LocalPathMarkLayer layer = LocalPathMarkLayer.children,
    bool includeArchives = true,
  }) async {
    final normalized = p.normalize(path.trim());
    final id = await _db.insert('path_marks', {
      'path': normalized,
      'media_library_id': mediaLibraryId,
      'layer_mode': layer.wire,
      'include_archives': includeArchives ? 1 : 0,
      'created_at': DateTime.now().toUtc().toIso8601String(),
    });
    return LocalPathMark(
      id: id,
      path: normalized,
      mediaLibraryId: mediaLibraryId,
      layer: layer,
      includeArchives: includeArchives,
    );
  }

  Future<void> deletePathMark(int id) async {
    await _db.delete('path_marks', where: 'id = ?', whereArgs: [id]);
  }

  /// Scans a configured [LocalPathMark] and upserts discovered local resources.
  Future<LocalScanResult> scanPathMark(int markId) async {
    final rows = await _db.query(
      'path_marks',
      where: 'id = ?',
      whereArgs: [markId],
    );
    if (rows.isEmpty) {
      return const LocalScanResult(errors: ['PathMark not found']);
    }

    final mark = LocalPathMark(
      id: markId,
      path: rows.first['path'] as String,
      mediaLibraryId: (rows.first['media_library_id'] as num?)?.toInt(),
      layer: LocalPathMarkLayer.fromWire(rows.first['layer_mode'] as String?),
      includeArchives: (rows.first['include_archives'] as num?)?.toInt() != 0,
    );

    final dir = Directory(mark.path);
    if (!dir.existsSync()) {
      return LocalScanResult(errors: ['Directory does not exist: ${mark.path}']);
    }

    final targets = <String>[];
    final errors = <String>[];

    try {
      switch (mark.layer) {
        case LocalPathMarkLayer.self:
          targets.add(dir.path);
        case LocalPathMarkLayer.children:
          for (final entity in dir.listSync(followLinks: false)) {
            final base = p.basename(entity.path);
            if (base.startsWith('.')) continue;
            if (entity is Directory) {
              targets.add(entity.path);
            } else if (entity is File) {
              if (!mark.includeArchives &&
                  LocalMediaInspector.isZipArchive(entity.path)) {
                continue;
              }
              if (LocalMediaInspector.isSupportedMediaOrArchive(entity.path)) {
                targets.add(entity.path);
              }
            }
          }
        case LocalPathMarkLayer.files:
          for (final entity
              in dir.listSync(recursive: true, followLinks: false)) {
            if (entity is! File) continue;
            final base = p.basename(entity.path);
            if (base.startsWith('.')) continue;
            if (!mark.includeArchives &&
                LocalMediaInspector.isZipArchive(entity.path)) {
              continue;
            }
            if (LocalMediaInspector.isSupportedMediaOrArchive(entity.path)) {
              targets.add(entity.path);
            }
          }
      }
    } on Object catch (e) {
      errors.add(e.toString());
    }

    final result = await importPaths(
      targets,
      mediaLibraryId: mark.mediaLibraryId,
    );
    await _db.update(
      'path_marks',
      {'last_synced_at': DateTime.now().toUtc().toIso8601String()},
      where: 'id = ?',
      whereArgs: [markId],
    );

    return LocalScanResult(
      added: result.added,
      updated: result.updated,
      skipped: result.skipped,
      errors: [...errors, ...result.errors],
    );
  }

  /// Indexes explicit file or folder paths directly (e.g. from native file
  /// picker / iOS Files import / PathMark scan).
  Future<LocalScanResult> importPaths(
    List<String> paths, {
    int? mediaLibraryId,
  }) async {
    var added = 0;
    var updated = 0;
    var skipped = 0;
    final errors = <String>[];
    final now = DateTime.now().toUtc().toIso8601String();

    for (final rawPath in paths) {
      final normalized = p.normalize(rawPath);
      final isFile = FileSystemEntity.isFileSync(normalized);
      final isDir = FileSystemEntity.isDirectorySync(normalized);
      if (!isFile && !isDir) {
        skipped++;
        continue;
      }

      try {
        final fileName = p.basename(normalized);
        final displayName = isFile
            ? p.basenameWithoutExtension(normalized)
            : fileName;
        final covers = LocalMediaInspector.discoverCovers(normalized);
        final coversJson = jsonEncode(covers);
        DateTime? modifiedAt;
        try {
          modifiedAt = isFile
              ? File(normalized).lastModifiedSync().toUtc()
              : Directory(normalized).statSync().modified.toUtc();
        } on Object {
          modifiedAt = null;
        }

        final existing = await _db.query(
          'resources',
          columns: ['id', 'cover_paths_json'],
          where: 'path = ?',
          whereArgs: [normalized],
        );

        int resourceId;
        if (existing.isEmpty) {
          resourceId = await _db.insert('resources', {
            'path': normalized,
            'display_name': displayName,
            'file_name': fileName,
            'is_file': isFile ? 1 : 0,
            'cover_paths_json': coversJson,
            'created_at': now,
            'updated_at': now,
            'file_modified_at': modifiedAt?.toIso8601String(),
          });
          added++;
        } else {
          resourceId = (existing.first['id'] as num).toInt();
          final oldCovers = existing.first['cover_paths_json'] as String?;
          final shouldRefreshCovers =
              oldCovers == null || oldCovers.isEmpty || oldCovers == '[]';
          await _db.update(
            'resources',
            {
              'file_name': fileName,
              'is_file': isFile ? 1 : 0,
              if (shouldRefreshCovers) 'cover_paths_json': coversJson,
              'updated_at': now,
              'file_modified_at': modifiedAt?.toIso8601String(),
            },
            where: 'id = ?',
            whereArgs: [resourceId],
          );
          updated++;
        }

        if (mediaLibraryId != null) {
          await _db.insert(
            'resource_library_mappings',
            {'resource_id': resourceId, 'media_library_id': mediaLibraryId},
            conflictAlgorithm: ConflictAlgorithm.ignore,
          );
        }
        await _recordResourceJournal(resourceId);
      } on Object catch (e) {
        errors.add('$rawPath: $e');
      }
    }

    return LocalScanResult(
      added: added,
      updated: updated,
      skipped: skipped,
      errors: errors,
    );
  }

  // ---------------------------------------------------------------------------
  // Resources Search & Hydration
  // ---------------------------------------------------------------------------

  Future<SearchResult> searchResources({
    String? keyword,
    int? mediaLibraryId,
    int? parentId,
    bool likedOnly = false,
    bool unplayedOnly = false,
    double? minRating,
    List<PropertyFilterClause> propertyFilters = const [],
    Map<String, dynamic>? savedSearch,
    int page = 1,
    int pageSize = 60,
    int? sortProperty,
    bool sortAsc = false,
  }) async {
    final whereParts = <String>[];
    final args = <Object?>[];

    // Merge saved search fields when present.
    final effKeyword = (keyword != null && keyword.trim().isNotEmpty)
        ? keyword.trim()
        : (savedSearch?['keyword'] as String?)?.trim();
    final effLibId =
        mediaLibraryId ?? (savedSearch?['mediaLibraryId'] as num?)?.toInt();
    final effLiked = likedOnly || (savedSearch?['likedOnly'] == true);
    final effUnplayed = unplayedOnly || (savedSearch?['unplayedOnly'] == true);
    final effMinRating =
        minRating ?? (savedSearch?['minRating'] as num?)?.toDouble();

    if (effKeyword != null && effKeyword.isNotEmpty) {
      whereParts.add(
        "(LOWER(COALESCE(display_name, '')) LIKE ? OR LOWER(COALESCE(file_name, '')) LIKE ? OR LOWER(COALESCE(introduction, '')) LIKE ?)",
      );
      final q = '%${effKeyword.toLowerCase()}%';
      args.addAll([q, q, q]);
    }

    if (effLibId != null) {
      whereParts.add(
        'id IN (SELECT resource_id FROM resource_library_mappings WHERE media_library_id = ?)',
      );
      args.add(effLibId);
    }

    if (parentId != null) {
      whereParts.add('parent_id = ?');
      args.add(parentId);
    }

    if (effLiked) {
      whereParts.add('like_count > 0');
    }

    if (effUnplayed) {
      whereParts.add('played_at IS NULL');
    }

    if (effMinRating != null && effMinRating > 0) {
      whereParts.add('COALESCE(rating, 0) >= ?');
      args.add(effMinRating);
    }

    for (final clause in propertyFilters) {
      if (clause.values.isEmpty) continue;
      // Match rows in property_values where value contains any target option id.
      final valueChecks = <String>[];
      for (final v in clause.values) {
        valueChecks.add(
          '(value = ? OR value LIKE ? OR value LIKE ? OR value LIKE ?)',
        );
        args.addAll([v, '$v,%', '%,$v,%', '%,$v']);
      }
      whereParts.add('''
        id IN (
          SELECT resource_id FROM property_values
          WHERE property_pool = ? AND property_id = ?
            AND (${valueChecks.join(' OR ')})
        )
      ''');
      // Prepend pool & propertyId right before the valueChecks args.
      final insertAt = args.length - clause.values.length * 4;
      args.insertAll(insertAt, [clause.propertyPool, clause.propertyId]);
    }

    final whereClause = whereParts.isEmpty ? null : whereParts.join(' AND ');

    final countRows = await _db.rawQuery(
      'SELECT COUNT(*) AS cnt FROM resources${whereClause != null ? ' WHERE $whereClause' : ''}',
      args,
    );
    final totalCount = (countRows.first['cnt'] as num?)?.toInt() ?? 0;

    final dir = sortAsc ? 'ASC' : 'DESC';
    final orderBy = switch (sortProperty) {
      ResourceSearchSortableProperty.playedAt =>
        'pinned DESC, played_at $dir, id DESC',
      ResourceSearchSortableProperty.fileModifyDt =>
        'pinned DESC, file_modified_at $dir, id DESC',
      ResourceSearchSortableProperty.filename =>
        'pinned DESC, LOWER(COALESCE(display_name, file_name, path)) $dir',
      ResourceSearchSortableProperty.likeCount =>
        'pinned DESC, like_count $dir, id DESC',
      _ => 'pinned DESC, created_at $dir, id DESC',
    };

    final offset = (page - 1) * pageSize;
    final rows = await _db.query(
      'resources',
      where: whereClause,
      whereArgs: args.isEmpty ? null : args,
      orderBy: orderBy,
      limit: pageSize,
      offset: offset,
    );

    final hydrated = await _hydrateResources(rows);
    return SearchResult(
      resources: hydrated,
      totalCount: totalCount,
      page: page,
      pageSize: pageSize,
    );
  }

  Future<List<ResourceSummary>> getResourcesByIds(List<int> ids) async {
    if (ids.isEmpty) return const [];
    final placeholders = List.filled(ids.length, '?').join(',');
    final rows = await _db.query(
      'resources',
      where: 'id IN ($placeholders)',
      whereArgs: ids,
    );
    final hydrated = await _hydrateResources(rows);
    final byId = {for (final r in hydrated) r.id: r};
    return [for (final id in ids) if (byId[id] != null) byId[id]!];
  }

  Future<ResourceSummary?> getResourceById(int id) async {
    final list = await getResourcesByIds([id]);
    return list.isEmpty ? null : list.first;
  }

  Future<RandomPlayablePick?> pickRandomPlayable() async {
    final rows = await _db.query('resources', columns: ['id', 'path']);
    if (rows.isEmpty) return null;
    final pick = rows[Random().nextInt(rows.length)];
    return RandomPlayablePick(
      resourceId: (pick['id'] as num).toInt(),
      origin: DataOrigin.fileSystem,
      key: pick['path'] as String,
    );
  }

  Future<List<ResourceSummary>> _hydrateResources(
    List<Map<String, Object?>> rows,
  ) async {
    if (rows.isEmpty) return const [];
    final ids = rows.map((r) => (r['id'] as num).toInt()).toList();
    final placeholders = List.filled(ids.length, '?').join(',');

    // Media libraries per resource
    final libRows = await _db.rawQuery('''
      SELECT m.resource_id, l.id, l.name, l.color
      FROM resource_library_mappings m
      JOIN media_libraries l ON l.id = m.media_library_id
      WHERE m.resource_id IN ($placeholders)
    ''', ids);
    final libsByRes = <int, List<ResourceBadgeInfo>>{};
    for (final lr in libRows) {
      final rid = (lr['resource_id'] as num).toInt();
      libsByRes.putIfAbsent(rid, () => []).add(
            ResourceBadgeInfo(
              id: (lr['id'] as num).toInt(),
              name: lr['name'] as String? ?? '',
              color: lr['color'] as String?,
            ),
          );
    }

    // Collections per resource
    final colRows = await _db.rawQuery('''
      SELECT cm.resource_id, c.id, c.name, c.color
      FROM collection_members cm
      JOIN collections c ON c.id = cm.collection_id
      WHERE cm.resource_id IN ($placeholders)
    ''', ids);
    final colsByRes = <int, List<ResourceBadgeInfo>>{};
    for (final cr in colRows) {
      final rid = (cr['resource_id'] as num).toInt();
      colsByRes.putIfAbsent(rid, () => []).add(
            ResourceBadgeInfo(
              id: (cr['id'] as num).toInt(),
              name: cr['name'] as String? ?? '',
              color: cr['color'] as String?,
            ),
          );
    }

    // Custom properties definitions & values
    final propDefs = await getPropertiesByPool(PropertyPool.custom);
    final defById = {for (final d in propDefs) d.id: d};
    final pvRows = await _db.query(
      'property_values',
      where: 'resource_id IN ($placeholders)',
      whereArgs: ids,
    );
    final propsByRes = <int, List<ResourcePropertyDisplay>>{};
    for (final pv in pvRows) {
      final rid = (pv['resource_id'] as num).toInt();
      final pool = (pv['property_pool'] as num).toInt();
      final pid = (pv['property_id'] as num).toInt();
      final raw = pv['value'] as String?;
      if (raw == null || raw.isEmpty) continue;
      if (pool != PropertyPool.custom) continue;
      final def = defById[pid];
      if (def == null) continue;

      final rawValues =
          (def.type == PropertyType.multipleChoice ||
                  def.type == PropertyType.tags)
              ? deserializeListString(raw)
              : [raw];
      final optMap = {for (final o in def.options) o.value: o.label};
      final displayValues = rawValues
          .map((v) => optMap[v] ?? v)
          .where((s) => s.isNotEmpty)
          .toList();
      if (displayValues.isEmpty) continue;

      propsByRes.putIfAbsent(rid, () => []).add(
            ResourcePropertyDisplay(
              pool: pool,
              propertyId: pid,
              name: def.name,
              type: def.type,
              displayValues: displayValues,
              rawValues: rawValues,
              order: def.order,
            ),
          );
    }

    // Children counts
    final childRows = await _db.rawQuery(
      'SELECT parent_id, COUNT(*) AS cnt FROM resources WHERE parent_id IN ($placeholders) GROUP BY parent_id',
      ids,
    );
    final hasChildrenSet = {
      for (final cr in childRows)
        if (((cr['cnt'] as num?)?.toInt() ?? 0) > 0)
          (cr['parent_id'] as num).toInt(),
    };

    return rows.map((r) {
      final id = (r['id'] as num).toInt();
      final path = r['path'] as String? ?? '';
      List<String> covers = const [];
      final coversJson = r['cover_paths_json'] as String?;
      if (coversJson != null && coversJson.isNotEmpty) {
        try {
          covers = (jsonDecode(coversJson) as List<dynamic>)
              .whereType<String>()
              .toList();
        } on Object {
          covers = const [];
        }
      }
      final likeCount = (r['like_count'] as num?)?.toInt() ?? 0;

      return ResourceSummary(
        id: id,
        path: path,
        displayName: r['display_name'] as String?,
        fileName: r['file_name'] as String?,
        isFile: (r['is_file'] as num?)?.toInt() == 1,
        hasLocalPath: path.isNotEmpty,
        playedAt: r['played_at'] as String?,
        covers: covers,
        pinned: (r['pinned'] as num?)?.toInt() == 1,
        likeCount: likeCount,
        isLiked: likeCount > 0,
        rating: (r['rating'] as num?)?.toDouble(),
        introduction: r['introduction'] as String?,
        hasChildren: hasChildrenSet.contains(id),
        parentId: (r['parent_id'] as num?)?.toInt(),
        mediaLibraries: libsByRes[id] ?? const [],
        collections: colsByRes[id] ?? const [],
        properties: propsByRes[id] ?? const [],
      );
    }).toList();
  }

  // ---------------------------------------------------------------------------
  // Resource Interactions
  // ---------------------------------------------------------------------------

  Future<int> incrementLike(int resourceId) async {
    await _db.rawUpdate(
      'UPDATE resources SET like_count = like_count + 1, updated_at = ? WHERE id = ?',
      [DateTime.now().toUtc().toIso8601String(), resourceId],
    );
    await _recordResourceJournal(resourceId);
    final rows = await _db.query(
      'resources',
      columns: ['like_count'],
      where: 'id = ?',
      whereArgs: [resourceId],
    );
    return rows.isEmpty ? 0 : (rows.first['like_count'] as num).toInt();
  }

  Future<int> resetLike(int resourceId) async {
    await _db.update(
      'resources',
      {'like_count': 0, 'updated_at': DateTime.now().toUtc().toIso8601String()},
      where: 'id = ?',
      whereArgs: [resourceId],
    );
    await _recordResourceJournal(resourceId);
    return 0;
  }

  Future<void> pinResource(int resourceId, bool pin) async {
    await _db.update(
      'resources',
      {
        'pinned': pin ? 1 : 0,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      where: 'id = ?',
      whereArgs: [resourceId],
    );
    await _recordResourceJournal(resourceId);
  }

  Future<void> setRating(int resourceId, double? rating) async {
    await _db.update(
      'resources',
      {
        'rating': rating,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      where: 'id = ?',
      whereArgs: [resourceId],
    );
    await _recordResourceJournal(resourceId);
  }

  Future<void> putPropertyValue(
    int resourceId, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) async {
    final now = DateTime.now().toUtc().toIso8601String();
    if (!isCustomProperty) {
      if (propertyId == ReservedProperty.rating) {
        await setRating(
          resourceId,
          value == null ? null : double.tryParse(value),
        );
        return;
      }
      if (propertyId == ReservedProperty.introduction) {
        await _db.update(
          'resources',
          {'introduction': value, 'updated_at': now},
          where: 'id = ?',
          whereArgs: [resourceId],
        );
        await _recordResourceJournal(resourceId);
        return;
      }
      if (propertyId == ReservedProperty.name) {
        await _db.update(
          'resources',
          {'display_name': value, 'updated_at': now},
          where: 'id = ?',
          whereArgs: [resourceId],
        );
        await _recordResourceJournal(resourceId);
        return;
      }
    }

    final pool = isCustomProperty ? PropertyPool.custom : PropertyPool.reserved;
    if (value == null || value.isEmpty) {
      await _db.delete(
        'property_values',
        where:
            'resource_id = ? AND property_pool = ? AND property_id = ? AND scope = ?',
        whereArgs: [resourceId, pool, propertyId, PropertyValueScope.manual],
      );
    } else {
      await _db.insert(
        'property_values',
        {
          'resource_id': resourceId,
          'property_pool': pool,
          'property_id': propertyId,
          'scope': PropertyValueScope.manual,
          'value': value,
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    }
    await _db.update(
      'resources',
      {'updated_at': now},
      where: 'id = ?',
      whereArgs: [resourceId],
    );
    await _recordResourceJournal(resourceId);
  }

  Future<void> setCoverFromFile(int resourceId, String filePath) async {
    await _db.update(
      'resources',
      {
        'cover_paths_json': jsonEncode([filePath]),
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      where: 'id = ?',
      whereArgs: [resourceId],
    );
    await _recordResourceJournal(resourceId);
  }

  Future<void> markPlayed(int resourceId, {String? item}) async {
    final now = DateTime.now().toUtc().toIso8601String();
    await _db.update(
      'resources',
      {'played_at': now, 'updated_at': now},
      where: 'id = ?',
      whereArgs: [resourceId],
    );
    await _db.insert('play_history', {
      'resource_id': resourceId,
      'item': item,
      'played_at': now,
    });
    await _recordResourceJournal(resourceId);
  }

  Future<void> unmarkPlayed(int resourceId) async {
    await _db.update(
      'resources',
      {
        'played_at': null,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      where: 'id = ?',
      whereArgs: [resourceId],
    );
    await _recordResourceJournal(resourceId);
  }

  Future<ResourceHierarchyContext> getHierarchyContext(int resourceId) async {
    final ancestors = <ResourceAncestor>[];
    int? currentId = resourceId;
    final visited = <int>{resourceId};

    while (currentId != null) {
      final rows = await _db.query(
        'resources',
        columns: ['parent_id'],
        where: 'id = ?',
        whereArgs: [currentId],
      );
      if (rows.isEmpty) break;
      final pid = (rows.first['parent_id'] as num?)?.toInt();
      if (pid == null || !visited.add(pid)) break;
      final pRows = await _db.query(
        'resources',
        columns: ['id', 'display_name', 'file_name', 'path'],
        where: 'id = ?',
        whereArgs: [pid],
      );
      if (pRows.isEmpty) break;
      final pr = pRows.first;
      final title = (pr['display_name'] as String?) ??
          (pr['file_name'] as String?) ??
          (pr['path'] as String? ?? '#$pid');
      ancestors.insert(0, ResourceAncestor(id: pid, displayName: title));
      currentId = pid;
    }

    final childCnt = Sqflite.firstIntValue(
          await _db.rawQuery(
            'SELECT COUNT(*) FROM resources WHERE parent_id = ?',
            [resourceId],
          ),
        ) ??
        0;

    return ResourceHierarchyContext(
      ancestors: ancestors,
      childrenCount: childCnt > 0 ? childCnt : null,
    );
  }

  // ---------------------------------------------------------------------------
  // Custom Properties
  // ---------------------------------------------------------------------------

  Future<List<PropertyDefinition>> getPropertiesByPool(int pool) async {
    if (pool != PropertyPool.custom && pool != PropertyPool.all) {
      return const [];
    }
    final rows = await _db.query(
      'custom_properties',
      orderBy: 'sort_order ASC, id ASC',
    );
    return rows.map((r) {
      final optsJson = r['options_json'] as String?;
      final opts = <PropertyOptionItem>[];
      if (optsJson != null && optsJson.isNotEmpty) {
        try {
          final decoded = jsonDecode(optsJson);
          if (decoded is List) {
            for (final o in decoded.whereType<Map<String, dynamic>>()) {
              opts.add(
                PropertyOptionItem(
                  value: o['value']?.toString() ?? '',
                  label: o['label']?.toString() ?? '',
                  group: o['group'] as String?,
                  color: o['color'] as String?,
                ),
              );
            }
          }
        } on Object {
          // Ignore malformed options JSON.
        }
      }
      return PropertyDefinition(
        pool: PropertyPool.custom,
        id: (r['id'] as num).toInt(),
        name: r['name'] as String? ?? '',
        type: (r['type'] as num).toInt(),
        options: opts,
        order: (r['sort_order'] as num?)?.toInt() ?? 0,
      );
    }).toList();
  }

  Future<PropertyDefinition> createCustomProperty({
    required String name,
    required int type,
    List<PropertyOptionItem> options = const [],
  }) async {
    final normalizedOpts = [
      for (final o in options)
        {
          'value': o.value.isEmpty ? _uuid.v4().substring(0, 8) : o.value,
          'label': o.label,
          if (o.group != null) 'group': o.group,
          if (o.color != null) 'color': o.color,
        },
    ];
    final id = await _db.insert('custom_properties', {
      'name': name.trim(),
      'type': type,
      'options_json': jsonEncode(normalizedOpts),
      'sort_order': 0,
      'created_at': DateTime.now().toUtc().toIso8601String(),
    });
    await _bumpCatalogRevision();
    return PropertyDefinition(
      pool: PropertyPool.custom,
      id: id,
      name: name.trim(),
      type: type,
      options: normalizedOpts
          .map(
            (o) => PropertyOptionItem(
              value: o['value']!,
              label: o['label']!,
              group: o['group'],
              color: o['color'],
            ),
          )
          .toList(),
    );
  }

  Future<void> deleteCustomProperty(int id) async {
    await _db.delete(
      'property_values',
      where: 'property_pool = ? AND property_id = ?',
      whereArgs: [PropertyPool.custom, id],
    );
    await _db.delete('custom_properties', where: 'id = ?', whereArgs: [id]);
    await _bumpCatalogRevision(resetGeneration: true);
  }

  Future<PropertyDefinition?> updateCustomProperty(
    int id, {
    required String name,
    required int type,
    List<PropertyOptionItem> options = const [],
  }) async {
    final normalizedOpts = [
      for (final o in options)
        {
          'value': o.value.isEmpty ? _uuid.v4().substring(0, 8) : o.value,
          'label': o.label,
          if (o.group != null) 'group': o.group,
          if (o.color != null) 'color': o.color,
        },
    ];
    final updated = await _db.update(
      'custom_properties',
      {
        'name': name.trim(),
        'type': type,
        'options_json': jsonEncode(normalizedOpts),
      },
      where: 'id = ?',
      whereArgs: [id],
    );
    if (updated == 0) return null;
    await _bumpCatalogRevision();
    return PropertyDefinition(
      pool: PropertyPool.custom,
      id: id,
      name: name.trim(),
      type: type,
      options: normalizedOpts
          .map(
            (o) => PropertyOptionItem(
              value: o['value']!,
              label: o['label']!,
              group: o['group'],
              color: o['color'],
            ),
          )
          .toList(),
    );
  }

  /// Phase 3 (S7): pulls custom property definitions from a paired PC/NAS into
  /// this phone's local library without duplicating existing definitions.
  /// Matches by `(name.toLowerCase(), type)` and merges new option choices.
  Future<({int added, int updated})> syncCustomPropertiesFromPeer(
    List<PropertyDefinition> remoteProperties,
  ) async {
    final local = await getPropertiesByPool(PropertyPool.custom);
    final byKey = <(String, int), PropertyDefinition>{
      for (final prop in local) (prop.name.trim().toLowerCase(), prop.type): prop,
    };

    var added = 0;
    var updated = 0;
    for (final remote in remoteProperties) {
      if (remote.pool != PropertyPool.custom) continue;
      final key = (remote.name.trim().toLowerCase(), remote.type);
      final existing = byKey[key];
      if (existing == null) {
        final created = await createCustomProperty(
          name: remote.name,
          type: remote.type,
          options: remote.options,
        );
        byKey[key] = created;
        added++;
      } else {
        // Merge any missing options from the peer while keeping existing option IDs.
        final merged = List<PropertyOptionItem>.from(existing.options);
        final existingLabels = {
          for (final o in existing.options) o.label.trim().toLowerCase(),
        };
        var changed = false;
        for (final opt in remote.options) {
          if (!existingLabels.contains(opt.label.trim().toLowerCase())) {
            merged.add(opt);
            existingLabels.add(opt.label.trim().toLowerCase());
            changed = true;
          }
        }
        if (changed) {
          await updateCustomProperty(
            existing.id,
            name: existing.name,
            type: existing.type,
            options: merged,
          );
          updated++;
        }
      }
    }
    return (added: added, updated: updated);
  }

  Future<Map<String, int>> getPropertyValueCounts(
    int pool,
    int propertyId,
  ) async {
    final rows = await _db.query(
      'property_values',
      columns: ['value'],
      where: 'property_pool = ? AND property_id = ?',
      whereArgs: [pool, propertyId],
    );
    final counts = <String, int>{};
    for (final r in rows) {
      final raw = r['value'] as String?;
      if (raw == null || raw.isEmpty) continue;
      for (final token in deserializeListString(raw)) {
        counts[token] = (counts[token] ?? 0) + 1;
      }
    }
    return counts;
  }

  // ---------------------------------------------------------------------------
  // Saved Searches, Playlists, Collections, History & Consumption Progress
  // ---------------------------------------------------------------------------

  Future<List<SavedSearchItem>> getSavedSearches() async {
    final rows = await _db.query(
      'saved_searches',
      orderBy: 'sort_order ASC, id ASC',
    );
    return rows.map((r) {
      Map<String, dynamic> search = const {};
      try {
        final decoded = jsonDecode(r['search_json'] as String? ?? '{}');
        if (decoded is Map<String, dynamic>) search = decoded;
      } on Object {
        search = const {};
      }
      return SavedSearchItem(
        id: r['id'] as String,
        name: r['name'] as String? ?? '',
        color: r['color'] as String?,
        search: search,
      );
    }).toList();
  }

  Future<SavedSearchItem> saveSavedSearch({
    required String name,
    String? color,
    required Map<String, dynamic> search,
  }) async {
    final id = _uuid.v4().substring(0, 8);
    await _db.insert('saved_searches', {
      'id': id,
      'name': name.trim(),
      'color': color,
      'search_json': jsonEncode(search),
      'sort_order': 0,
    });
    return SavedSearchItem(id: id, name: name.trim(), color: color, search: search);
  }

  Future<void> renameSavedSearch(String id, String name) async {
    await _db.update(
      'saved_searches',
      {'name': name.trim()},
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> recolorSavedSearch(String id, String? color) async {
    await _db.update(
      'saved_searches',
      {'color': color},
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> deleteSavedSearch(String id) async {
    await _db.delete('saved_searches', where: 'id = ?', whereArgs: [id]);
  }

  Future<List<PlaylistSummary>> getPlaylists() async {
    final rows = await _db.query('playlists', orderBy: 'sort_order ASC, id ASC');
    return rows.map((r) {
      final rawItems = jsonDecode(r['items_json'] as String? ?? '[]');
      final items = (rawItems as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .map(PlaylistItemModel.fromJson)
          .toList();
      return PlaylistSummary(
        id: (r['id'] as num).toInt(),
        name: r['name'] as String? ?? '',
        items: items,
        order: (r['sort_order'] as num?)?.toInt() ?? 0,
      );
    }).toList();
  }

  Future<int> addPlaylist(
    String name, {
    List<int> resourceIds = const [],
  }) async {
    final items = [
      for (final id in resourceIds) {'type': 1, 'resourceId': id},
    ];
    return _db.insert('playlists', {
      'name': name.trim(),
      'items_json': jsonEncode(items),
      'sort_order': 0,
    });
  }

  Future<void> addResourceToPlaylist(int playlistId, int resourceId) async {
    final rows = await _db.query(
      'playlists',
      where: 'id = ?',
      whereArgs: [playlistId],
    );
    if (rows.isEmpty) return;
    final list = (jsonDecode(rows.first['items_json'] as String? ?? '[]')
            as List<dynamic>)
        .whereType<Map<String, dynamic>>()
        .toList();
    final exists = list.any(
      (item) =>
          (item['resourceId'] as num?)?.toInt() == resourceId &&
          ((item['file'] as String?)?.isEmpty ?? true),
    );
    if (exists) return;
    list.add({'type': 1, 'resourceId': resourceId});
    await _db.update(
      'playlists',
      {'items_json': jsonEncode(list)},
      where: 'id = ?',
      whereArgs: [playlistId],
    );
  }

  Future<void> removeResourceFromPlaylist(
    int playlistId,
    int resourceId,
  ) async {
    final rows = await _db.query(
      'playlists',
      where: 'id = ?',
      whereArgs: [playlistId],
    );
    if (rows.isEmpty) return;
    final list = (jsonDecode(rows.first['items_json'] as String? ?? '[]')
            as List<dynamic>)
        .whereType<Map<String, dynamic>>()
        .where(
          (item) => !(
            (item['resourceId'] as num?)?.toInt() == resourceId &&
            ((item['file'] as String?)?.isEmpty ?? true)
          ),
        )
        .toList();
    await _db.update(
      'playlists',
      {'items_json': jsonEncode(list)},
      where: 'id = ?',
      whereArgs: [playlistId],
    );
  }

  Future<void> renamePlaylist(int id, String name) async {
    await _db.update(
      'playlists',
      {'name': name.trim()},
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> updatePlaylistItems(
    int id,
    List<PlaylistItemModel> items,
  ) async {
    await _db.update(
      'playlists',
      {'items_json': jsonEncode([for (final i in items) i.toJson()])},
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> deletePlaylist(int id) async {
    await _db.delete('playlists', where: 'id = ?', whereArgs: [id]);
  }

  Future<BatchPlayPlaylistSnapshot?> getPlaylistBatchSnapshot(
    int playlistId,
  ) async {
    final rows = await _db.query(
      'playlists',
      where: 'id = ?',
      whereArgs: [playlistId],
    );
    if (rows.isEmpty) return null;
    final name = rows.first['name'] as String? ?? '';
    final rawItems =
        jsonDecode(rows.first['items_json'] as String? ?? '[]') as List<dynamic>;

    final entries = <BatchPlayPlaylistEntry>[];
    for (final item in rawItems.whereType<Map<String, dynamic>>()) {
      final file = item['file'] as String?;
      final rid = (item['resourceId'] as num?)?.toInt();
      if (file != null && file.isNotEmpty) {
        entries.add(BatchPlayPlaylistEntry(path: file, resourceId: rid));
      } else if (rid != null) {
        final res = await getResourceById(rid);
        if (res != null && res.hasLocalPath) {
          final manifest = LocalMediaInspector.inspectResource(rid, res.path);
          for (final v in manifest.videos) {
            entries.add(BatchPlayPlaylistEntry(path: v.key, resourceId: rid));
          }
          for (final a in manifest.audios) {
            entries.add(BatchPlayPlaylistEntry(path: a.key, resourceId: rid));
          }
        }
      }
    }
    return BatchPlayPlaylistSnapshot(name: name, entries: entries);
  }

  Future<List<ResourceCollectionItem>> getCollections() async {
    final rows = await _db.query(
      'collections',
      orderBy: 'sort_order ASC, id ASC',
    );
    final result = <ResourceCollectionItem>[];
    for (final r in rows) {
      final cid = (r['id'] as num).toInt();
      final total = Sqflite.firstIntValue(
            await _db.rawQuery(
              'SELECT COUNT(*) FROM collection_members WHERE collection_id = ? AND is_ignored = 0',
              [cid],
            ),
          ) ??
          0;
      final ignored = Sqflite.firstIntValue(
            await _db.rawQuery(
              'SELECT COUNT(*) FROM collection_members WHERE collection_id = ? AND is_ignored = 1',
              [cid],
            ),
          ) ??
          0;
      result.add(
        ResourceCollectionItem(
          id: cid,
          name: r['name'] as String? ?? '',
          description: r['description'] as String?,
          color: r['color'] as String?,
          coverPath: r['cover_path'] as String?,
          progress: CollectionProgressModel(
            total: total,
            owned: total,
            acquiring: 0,
            ignored: ignored,
          ),
        ),
      );
    }
    return result;
  }

  Future<int> createCollection(
    String name, {
    String? description,
    String? color,
  }) async {
    final id = await _db.insert('collections', {
      'name': name.trim(),
      'description': description,
      'color': color,
      'sort_order': 0,
    });
    await _bumpCatalogRevision();
    return id;
  }

  Future<void> updateCollection(
    int id, {
    required String name,
    String? description,
    String? color,
  }) async {
    await _db.update(
      'collections',
      {
        'name': name.trim(),
        'description': description,
        'color': color,
      },
      where: 'id = ?',
      whereArgs: [id],
    );
    await _bumpCatalogRevision();
  }

  Future<void> deleteCollection(int id) async {
    await _db.delete(
      'collection_members',
      where: 'collection_id = ?',
      whereArgs: [id],
    );
    await _db.delete('collections', where: 'id = ?', whereArgs: [id]);
    await _bumpCatalogRevision();
  }

  Future<void> setCollectionMemberIgnored(
    int collectionId,
    int resourceId,
    bool ignored,
  ) async {
    await _db.update(
      'collection_members',
      {'is_ignored': ignored ? 1 : 0},
      where: 'collection_id = ? AND resource_id = ?',
      whereArgs: [collectionId, resourceId],
    );
    await _bumpCatalogRevision();
  }

  Future<void> addCollectionMembers(
    int collectionId,
    List<int> resourceIds,
  ) async {
    for (final rid in resourceIds) {
      await _db.insert(
        'collection_members',
        {'collection_id': collectionId, 'resource_id': rid},
        conflictAlgorithm: ConflictAlgorithm.ignore,
      );
    }
    await _bumpCatalogRevision();
  }

  Future<void> removeCollectionMembers(
    int collectionId,
    List<int> resourceIds,
  ) async {
    if (resourceIds.isEmpty) return;
    final placeholders = List.filled(resourceIds.length, '?').join(',');
    await _db.delete(
      'collection_members',
      where: 'collection_id = ? AND resource_id IN ($placeholders)',
      whereArgs: [collectionId, ...resourceIds],
    );
    await _bumpCatalogRevision();
  }

  Future<Set<int>> getCollectionIdsForResource(int resourceId) async {
    final rows = await _db.query(
      'collection_members',
      columns: ['collection_id'],
      where: 'resource_id = ? AND is_ignored = 0',
      whereArgs: [resourceId],
    );
    return rows.map((r) => (r['collection_id'] as num).toInt()).toSet();
  }

  Future<CollectionMemberPageModel> getCollectionMembers(
    int collectionId, {
    int filter = CollectionMemberFilter.all,
    int pageIndex = 1,
    int pageSize = 60,
  }) async {
    if (filter == CollectionMemberFilter.missing ||
        filter == CollectionMemberFilter.acquiring ||
        filter == CollectionMemberFilter.goneFromSource) {
      return CollectionMemberPageModel(
        resourceIds: const [],
        totalCount: 0,
        pageIndex: pageIndex,
        pageSize: pageSize,
      );
    }
    final where = filter == CollectionMemberFilter.ignored
        ? 'collection_id = ? AND is_ignored = 1'
        : 'collection_id = ? AND is_ignored = 0';
    final total = Sqflite.firstIntValue(
          await _db.rawQuery(
            'SELECT COUNT(*) FROM collection_members WHERE $where',
            [collectionId],
          ),
        ) ??
        0;
    final rows = await _db.query(
      'collection_members',
      columns: ['resource_id'],
      where: where,
      whereArgs: [collectionId],
      orderBy: 'sort_order ASC, resource_id ASC',
      limit: pageSize,
      offset: (pageIndex - 1) * pageSize,
    );
    return CollectionMemberPageModel(
      resourceIds: rows.map((r) => (r['resource_id'] as num).toInt()).toList(),
      totalCount: total,
      pageIndex: pageIndex,
      pageSize: pageSize,
    );
  }

  Future<(List<PlayHistoryEntry>, int)> getPlayHistory({
    int page = 1,
    int pageSize = 50,
  }) async {
    final total = Sqflite.firstIntValue(
          await _db.rawQuery('SELECT COUNT(*) FROM play_history'),
        ) ??
        0;
    final rows = await _db.query(
      'play_history',
      orderBy: 'played_at DESC, id DESC',
      limit: pageSize,
      offset: (page - 1) * pageSize,
    );
    final entries = rows
        .map(
          (r) => PlayHistoryEntry(
            resourceId: (r['resource_id'] as num).toInt(),
            item: r['item'] as String?,
            playedAt: r['played_at'] as String?,
          ),
        )
        .toList();
    return (entries, total);
  }

  Future<List<ConsumptionProgress>> getInProgressConsumption({
    int pageSize = 20,
    bool includeCompleted = false,
  }) async {
    final rows = await _db.query(
      'consumption_progress',
      where: includeCompleted ? null : 'completed = 0',
      orderBy: 'updated_at DESC',
      limit: pageSize,
    );
    return rows.map(_progressFromRow).toList();
  }

  Future<Map<int, ConsumptionProgress>> getConsumptionProgressByResources(
    List<int> ids,
  ) async {
    if (ids.isEmpty) return const {};
    final placeholders = List.filled(ids.length, '?').join(',');
    final rows = await _db.query(
      'consumption_progress',
      where: 'resource_id IN ($placeholders)',
      whereArgs: ids,
    );
    return {
      for (final r in rows)
        (r['resource_id'] as num).toInt(): _progressFromRow(r),
    };
  }

  Future<ConsumptionProgress?> getConsumptionProgressFor(int resourceId) async {
    final rows = await _db.query(
      'consumption_progress',
      where: 'resource_id = ?',
      whereArgs: [resourceId],
    );
    return rows.isEmpty ? null : _progressFromRow(rows.first);
  }

  Future<ConsumptionProgress> saveConsumptionProgress(
    ConsumptionProgress progress,
  ) async {
    final now = DateTime.now().toUtc();
    await _db.insert(
      'consumption_progress',
      {
        'resource_id': progress.resourceId,
        'item_key': progress.itemKey,
        'media_type': progress.mediaType,
        'position_seconds': progress.positionSeconds,
        'duration_seconds': progress.durationSeconds,
        'page_index': progress.pageIndex,
        'total_pages': progress.totalPages,
        'reading_mode': progress.readingMode,
        'completed': progress.completed ? 1 : 0,
        'updated_at': now.toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
    return ConsumptionProgress(
      resourceId: progress.resourceId,
      itemKey: progress.itemKey,
      mediaType: progress.mediaType,
      positionSeconds: progress.positionSeconds,
      durationSeconds: progress.durationSeconds,
      pageIndex: progress.pageIndex,
      totalPages: progress.totalPages,
      readingMode: progress.readingMode,
      completed: progress.completed,
      updatedAt: now,
    );
  }

  Future<void> deleteConsumptionProgress(int resourceId) async {
    await _db.delete(
      'consumption_progress',
      where: 'resource_id = ?',
      whereArgs: [resourceId],
    );
  }

  static ConsumptionProgress _progressFromRow(Map<String, Object?> r) =>
      ConsumptionProgress(
        resourceId: (r['resource_id'] as num).toInt(),
        itemKey: r['item_key'] as String?,
        mediaType: (r['media_type'] as num).toInt(),
        positionSeconds: (r['position_seconds'] as num?)?.toDouble(),
        durationSeconds: (r['duration_seconds'] as num?)?.toDouble(),
        pageIndex: (r['page_index'] as num?)?.toInt(),
        totalPages: (r['total_pages'] as num?)?.toInt(),
        readingMode: r['reading_mode'] as String?,
        completed: (r['completed'] as num?)?.toInt() == 1,
        updatedAt: DateTime.tryParse(r['updated_at'] as String? ?? '')?.toUtc(),
      );

  // ---------------------------------------------------------------------------
  // Phase 4: Offline Remote Catalog Cache
  // ---------------------------------------------------------------------------

  Future<void> saveRemoteCatalogSnapshot({
    required String serverId,
    required String serverName,
    required List<ResourceSummary> resources,
  }) async {
    final now = DateTime.now().toUtc().toIso8601String();
    await _db.transaction((txn) async {
      await txn.delete(
        'remote_catalog_cache',
        where: 'server_id = ?',
        whereArgs: [serverId],
      );
      for (final r in resources) {
        await txn.insert(
          'remote_catalog_cache',
          {
            'server_id': serverId,
            'resource_id': r.id,
            'display_name': r.displayName,
            'file_name': r.fileName,
            'path': r.path,
            'libraries_json': jsonEncode([
              for (final l in r.mediaLibraries)
                {'id': l.id, 'name': l.name, 'color': l.color},
            ]),
            'properties_json': jsonEncode([
              for (final prop in r.properties)
                {
                  'pool': prop.pool,
                  'propertyId': prop.propertyId,
                  'name': prop.name,
                  'type': prop.type,
                  'displayValues': prop.displayValues,
                },
            ]),
            'like_count': r.likeCount,
            'pinned': r.pinned ? 1 : 0,
            'rating': r.rating,
            'played_at': r.playedAt,
          },
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }
      await txn.insert(
        'remote_catalog_meta',
        {
          'server_id': serverId,
          'server_name': serverName,
          'item_count': resources.length,
          'synced_at': now,
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    });
  }

  Future<List<OfflineCatalogMeta>> getRemoteCatalogMeta() async {
    final rows = await _db.query(
      'remote_catalog_meta',
      orderBy: 'synced_at DESC',
    );
    return rows
        .map(
          (r) => OfflineCatalogMeta(
            serverId: r['server_id'] as String,
            serverName: r['server_name'] as String? ?? 'Server',
            itemCount: (r['item_count'] as num?)?.toInt() ?? 0,
            syncedAt:
                DateTime.tryParse(r['synced_at'] as String? ?? '')?.toUtc() ??
                DateTime.now().toUtc(),
          ),
        )
        .toList();
  }

  Future<SearchResult> searchRemoteCatalogCache(
    String serverId, {
    String? keyword,
    int page = 1,
    int pageSize = 60,
  }) async {
    final whereParts = <String>['server_id = ?'];
    final args = <Object?>[serverId];
    final kw = keyword?.trim();
    if (kw != null && kw.isNotEmpty) {
      whereParts.add(
        "(LOWER(COALESCE(display_name, '')) LIKE ? OR LOWER(COALESCE(file_name, '')) LIKE ? OR LOWER(COALESCE(properties_json, '')) LIKE ?)",
      );
      final q = '%${kw.toLowerCase()}%';
      args.addAll([q, q, q]);
    }
    final whereClause = whereParts.join(' AND ');
    final countRows = await _db.rawQuery(
      'SELECT COUNT(*) AS cnt FROM remote_catalog_cache WHERE $whereClause',
      args,
    );
    final total = (countRows.first['cnt'] as num?)?.toInt() ?? 0;
    final rows = await _db.query(
      'remote_catalog_cache',
      where: whereClause,
      whereArgs: args,
      orderBy: 'pinned DESC, resource_id DESC',
      limit: pageSize,
      offset: (page - 1) * pageSize,
    );

    final items = rows.map((r) {
      final libs = <ResourceBadgeInfo>[];
      try {
        final raw = jsonDecode(r['libraries_json'] as String? ?? '[]');
        if (raw is List) {
          for (final l in raw.whereType<Map<String, dynamic>>()) {
            libs.add(
              ResourceBadgeInfo(
                id: (l['id'] as num?)?.toInt() ?? 0,
                name: l['name'] as String? ?? '',
                color: l['color'] as String?,
              ),
            );
          }
        }
      } on Object {
        // Ignore corrupt json.
      }
      final props = <ResourcePropertyDisplay>[];
      try {
        final raw = jsonDecode(r['properties_json'] as String? ?? '[]');
        if (raw is List) {
          for (final prop in raw.whereType<Map<String, dynamic>>()) {
            props.add(
              ResourcePropertyDisplay(
                pool: (prop['pool'] as num?)?.toInt() ?? PropertyPool.custom,
                propertyId: (prop['propertyId'] as num?)?.toInt() ?? 0,
                name: prop['name'] as String? ?? '',
                type: (prop['type'] as num?)?.toInt() ?? PropertyType.singleLineText,
                displayValues: (prop['displayValues'] as List<dynamic>? ?? const [])
                    .whereType<String>()
                    .toList(),
              ),
            );
          }
        }
      } on Object {
        // Ignore corrupt json.
      }
      final likes = (r['like_count'] as num?)?.toInt() ?? 0;
      return ResourceSummary(
        id: (r['resource_id'] as num).toInt(),
        path: r['path'] as String? ?? '',
        displayName: r['display_name'] as String?,
        fileName: r['file_name'] as String?,
        hasLocalPath: (r['path'] as String? ?? '').isNotEmpty,
        playedAt: r['played_at'] as String?,
        pinned: (r['pinned'] as num?)?.toInt() == 1,
        likeCount: likes,
        isLiked: likes > 0,
        rating: (r['rating'] as num?)?.toDouble(),
        mediaLibraries: libs,
        properties: props,
      );
    }).toList();

    return SearchResult(
      resources: items,
      totalCount: total,
      page: page,
      pageSize: pageSize,
    );
  }

  Future<void> clearRemoteCatalogCache(String serverId) async {
    await _db.delete(
      'remote_catalog_cache',
      where: 'server_id = ?',
      whereArgs: [serverId],
    );
    await _db.delete(
      'remote_catalog_meta',
      where: 'server_id = ?',
      whereArgs: [serverId],
    );
  }

  // ---------------------------------------------------------------------------
  // P2 (B1): Offline Media Packages & Offline Progress Outbox
  // ---------------------------------------------------------------------------

  Future<void> saveOfflineMediaPackage({
    required String serverId,
    required int resourceId,
    required String serverName,
    required String title,
    String? coverLocalPath,
    required String manifestJson,
    required int totalBytes,
  }) async {
    await _db.insert(
      'offline_media_packages',
      {
        'server_id': serverId,
        'resource_id': resourceId,
        'server_name': serverName,
        'title': title,
        'cover_local_path': coverLocalPath,
        'manifest_json': manifestJson,
        'total_bytes': totalBytes,
        'downloaded_at': DateTime.now().toUtc().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<List<Map<String, Object?>>> queryOfflineMediaPackages({
    String? serverId,
  }) async {
    return _db.query(
      'offline_media_packages',
      where: serverId != null ? 'server_id = ?' : null,
      whereArgs: serverId != null ? [serverId] : null,
      orderBy: 'downloaded_at DESC',
    );
  }

  Future<Map<String, Object?>?> getOfflineMediaPackageRow(
    String serverId,
    int resourceId,
  ) async {
    final rows = await _db.query(
      'offline_media_packages',
      where: 'server_id = ? AND resource_id = ?',
      whereArgs: [serverId, resourceId],
      limit: 1,
    );
    return rows.firstOrNull;
  }

  Future<void> deleteOfflineMediaPackageRow(
    String serverId,
    int resourceId,
  ) async {
    await _db.delete(
      'offline_media_packages',
      where: 'server_id = ? AND resource_id = ?',
      whereArgs: [serverId, resourceId],
    );
  }

  Future<void> enqueueOfflineProgress(
    String serverId,
    ConsumptionProgress progress,
  ) async {
    await _db.insert(
      'offline_progress_outbox',
      {
        'server_id': serverId,
        'resource_id': progress.resourceId,
        'item_key': progress.itemKey,
        'media_type': progress.mediaType,
        'position_seconds': progress.positionSeconds,
        'duration_seconds': progress.durationSeconds,
        'page_index': progress.pageIndex,
        'total_pages': progress.totalPages,
        'reading_mode': progress.readingMode,
        'completed': progress.completed ? 1 : 0,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<ConsumptionProgress?> getOfflineProgressFor(
    String serverId,
    int resourceId,
  ) async {
    final rows = await _db.query(
      'offline_progress_outbox',
      where: 'server_id = ? AND resource_id = ?',
      whereArgs: [serverId, resourceId],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return _rowToProgress(rows.first);
  }

  Future<List<(String serverId, ConsumptionProgress progress)>>
  getOfflineProgressOutbox({String? serverId}) async {
    final rows = await _db.query(
      'offline_progress_outbox',
      where: serverId != null ? 'server_id = ?' : null,
      whereArgs: serverId != null ? [serverId] : null,
      orderBy: 'updated_at ASC',
    );
    return [
      for (final r in rows)
        (r['server_id'] as String? ?? '', _rowToProgress(r)),
    ];
  }

  Future<void> deleteOfflineProgressOutboxEntry(
    String serverId,
    int resourceId,
  ) async {
    await _db.delete(
      'offline_progress_outbox',
      where: 'server_id = ? AND resource_id = ?',
      whereArgs: [serverId, resourceId],
    );
  }

  ConsumptionProgress _rowToProgress(Map<String, Object?> r) =>
      ConsumptionProgress(
        resourceId: (r['resource_id'] as num).toInt(),
        itemKey: r['item_key'] as String?,
        mediaType: (r['media_type'] as num?)?.toInt() ?? MediaType.unknown,
        positionSeconds: (r['position_seconds'] as num?)?.toDouble(),
        durationSeconds: (r['duration_seconds'] as num?)?.toDouble(),
        pageIndex: (r['page_index'] as num?)?.toInt(),
        totalPages: (r['total_pages'] as num?)?.toInt(),
        readingMode: r['reading_mode'] as String?,
        completed: (r['completed'] as num?)?.toInt() == 1,
        updatedAt: DateTime.tryParse(r['updated_at'] as String? ?? ''),
      );

  // ---------------------------------------------------------------------------
  // P2 (C4): Local Bulk Resource Management (Delete & Bulk Property/Played)
  // ---------------------------------------------------------------------------

  Future<void> deleteLocalResources(
    List<int> ids, {
    bool deleteFiles = false,
  }) async {
    if (ids.isEmpty) return;
    final placeholders = List.filled(ids.length, '?').join(',');
    if (deleteFiles) {
      final rows = await _db.query(
        'resources',
        columns: ['path', 'is_file'],
        where: 'id IN ($placeholders)',
        whereArgs: ids,
      );
      for (final r in rows) {
        final rawPath = r['path'] as String? ?? '';
        if (rawPath.isEmpty) continue;
        try {
          final isFile = (r['is_file'] as num?)?.toInt() == 1;
          if (isFile) {
            final f = File(rawPath);
            if (f.existsSync()) await f.delete();
          } else {
            final d = Directory(rawPath);
            if (d.existsSync()) await d.delete(recursive: true);
          }
        } on Object {
          // Best-effort filesystem cleanup.
        }
      }
    }
    await _db.delete(
      'resource_library_mappings',
      where: 'resource_id IN ($placeholders)',
      whereArgs: ids,
    );
    await _db.delete(
      'property_values',
      where: 'resource_id IN ($placeholders)',
      whereArgs: ids,
    );
    await _db.delete(
      'collection_members',
      where: 'resource_id IN ($placeholders)',
      whereArgs: ids,
    );
    await _db.delete(
      'consumption_progress',
      where: 'resource_id IN ($placeholders)',
      whereArgs: ids,
    );
    await _db.delete(
      'play_history',
      where: 'resource_id IN ($placeholders)',
      whereArgs: ids,
    );
    await _db.delete(
      'resources',
      where: 'id IN ($placeholders)',
      whereArgs: ids,
    );
    await _bumpCatalogRevision();
  }

  Future<void> bulkPutPropertyValue(
    List<int> resourceIds, {
    required int propertyId,
    required bool isCustomProperty,
    String? value,
  }) async {
    for (final rid in resourceIds) {
      await putPropertyValue(
        rid,
        propertyId: propertyId,
        isCustomProperty: isCustomProperty,
        value: value,
      );
    }
  }
}
