import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../local/local_library_db.dart';
import '../local/local_node_client.dart';
import 'connection.dart';
import 'node_client.dart';

/// Which peer node is currently active in the UI: this mobile device's local
/// library, or a connected remote PC/NAS server.
enum ActiveNodeTarget { local, remote }

/// Lazily opens this mobile device's persistent SQLite database.
/// Overridable in tests with an in-memory FFI database.
final localDatabaseProvider = FutureProvider<LocalLibraryDatabase>((ref) async {
  final db = await LocalLibraryDatabase.openDefault();
  ref.onDispose(db.close);
  return db;
});

final localNodeClientProvider = FutureProvider<LocalNodeClient>((ref) async {
  final db = await ref.watch(localDatabaseProvider.future);
  final identity = await db.getIdentity();
  return LocalNodeClient(db, deviceName: identity.deviceName);
});

/// User's explicit node choice. Null means "prefer connected remote server when
/// available, otherwise operate on this device's local library".
final activeNodeTargetProvider = StateProvider<ActiveNodeTarget?>(
  (ref) => null,
);

/// Monotonic revision bumped whenever local library metadata/resources mutate
/// (e.g. after a PathMark scan or library creation) so views refresh.
final localDataVersionProvider = StateProvider<int>((ref) => 0);

/// Resolves the active [BakabaseNodeClient].
final activeNodeClientProvider = Provider<BakabaseNodeClient?>((ref) {
  final target = ref.watch(activeNodeTargetProvider);
  final connection = ref.watch(connectionProvider);

  final wantRemote = target == ActiveNodeTarget.remote ||
      (target == null && connection is Connected);

  if (wantRemote && connection is Connected) {
    return RemoteNodeClient(api: connection.api, server: connection.server);
  }

  return ref.watch(localNodeClientProvider).valueOrNull;
});
