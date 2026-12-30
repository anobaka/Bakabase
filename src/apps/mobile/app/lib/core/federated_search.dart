import 'api_client.dart';
import 'generated/server_constants.dart';
import 'models.dart';
import 'node_client.dart';

/// A single resource search hit annotated with its originating Bakabase node
/// (either the on-device Local Mobile Node or a connected Remote PC/NAS).
class FederatedResourceHit {
  const FederatedResourceHit({
    required this.node,
    required this.sourceLabel,
    required this.resource,
  });

  final BakabaseNodeClient node;
  final String sourceLabel;
  final ResourceSummary resource;

  bool get isLocal => node.isLocal;
  String get compositeKey => '${node.nodeKey}:${resource.id}';
}

class FederatedSearchResult {
  const FederatedSearchResult({
    required this.hits,
    required this.totalCount,
    this.failedNodeNames = const [],
  });

  final List<FederatedResourceHit> hits;
  final int totalCount;
  final List<String> failedNodeNames;
}

/// Cross-node federated search engine (D4): fans out a query across all
/// available Bakabase nodes (e.g. phone local library + connected PC/NAS) in
/// parallel, isolates single-node failures, and merges results cleanly.
class FederatedSearchEngine {
  static Future<FederatedSearchResult> search({
    required List<BakabaseNodeClient> nodes,
    String? keyword,
    bool likedOnly = false,
    bool unplayedOnly = false,
    double? minRating,
    List<PropertyFilterClause> propertyFilters = const [],
    int page = 1,
    int pageSize = 40,
    int? sortProperty,
    bool sortAsc = false,
    String localLabel = 'Local',
  }) async {
    if (nodes.isEmpty) {
      return const FederatedSearchResult(hits: [], totalCount: 0);
    }

    final failed = <String>[];
    final perNodeHits = await Future.wait<List<FederatedResourceHit>>([
      for (final node in nodes)
        node
            .search(
              keyword: keyword,
              likedOnly: likedOnly,
              unplayedOnly: unplayedOnly,
              minRating: minRating,
              propertyFilters: propertyFilters,
              page: page,
              pageSize: pageSize,
              sortProperty: sortProperty,
              sortAsc: sortAsc,
            )
            .then((res) {
              final label = node.isLocal ? localLabel : node.nodeName;
              return res.resources
                  .map(
                    (r) => FederatedResourceHit(
                      node: node,
                      sourceLabel: label,
                      resource: r,
                    ),
                  )
                  .toList(growable: false);
            })
            .catchError((_) {
              failed.add(node.isLocal ? localLabel : node.nodeName);
              return const <FederatedResourceHit>[];
            }),
    ]);

    final merged = <FederatedResourceHit>[
      for (final list in perNodeHits) ...list,
    ];

    merged.sort((a, b) {
      final cmp = _compareHits(a.resource, b.resource, sortProperty);
      return sortAsc ? cmp : -cmp;
    });

    return FederatedSearchResult(
      hits: merged,
      totalCount: merged.length,
      failedNodeNames: failed,
    );
  }

  static int _compareHits(
    ResourceSummary a,
    ResourceSummary b,
    int? sortProperty,
  ) {
    return switch (sortProperty) {
      ResourceSearchSortableProperty.filename =>
        a.title.toLowerCase().compareTo(b.title.toLowerCase()),
      ResourceSearchSortableProperty.likeCount =>
        a.likeCount.compareTo(b.likeCount),
      ResourceSearchSortableProperty.preferenceScore =>
        (a.preferenceScore ?? -1.0).compareTo(b.preferenceScore ?? -1.0),
      ResourceSearchSortableProperty.playedAt =>
        (a.playedAt ?? '').compareTo(b.playedAt ?? ''),
      _ => a.id.compareTo(b.id),
    };
  }
}
