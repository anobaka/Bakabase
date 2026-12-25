// GENERATED CODE — DO NOT MODIFY BY HAND.
// Source: Bakabase.Service (BakabaseDartConstantsGenerator) via Bakabase.Cli dart-constants.
// Regenerate with `cd src/web && yarn run gen-sdk`.
library;

abstract final class ResourceAdditionalItem {
  static const int none = 0;
  static const int properties = 32;
  static const int alias = 64;
  static const int displayName = 288;
  static const int hasChildren = 512;
  static const int mediaLibraryName = 2048;
  static const int cover = 16416;
  static const int playableItem = 32768;
  static const int collectionName = 65536;
  static const int all = 117600;
}

abstract final class PropertyPool {
  static const int internal = 1;
  static const int reserved = 2;
  static const int custom = 4;
  static const int all = 7;
}

abstract final class InternalProperty {
  static const int rootPath = 1;
  static const int parentResource = 2;
  static const int resource = 3;
  static const int filename = 15;
  static const int directoryPath = 16;
  static const int createdAt = 17;
  static const int fileCreatedAt = 18;
  static const int fileModifiedAt = 19;
  static const int playedAt = 23;
  static const int mediaLibraryV2 = 24;
  static const int mediaLibraryV2Multi = 25;
  static const int source = 26;
  static const int healthScore = 28;
  static const int collectionMulti = 29;
  static const int hasLocalPath = 30;
  static const int filesMissing = 31;
  static const int hasResourceMark = 32;
  static const int likeCount = 33;
  static const int isLiked = 34;
  static const int seenInList = 35;
  static const int preferenceScore = 36;
  static const int preferenceTier = 37;
}

abstract final class ReservedProperty {
  static const int introduction = 12;
  static const int rating = 13;
  static const int cover = 22;
  static const int name = 27;
}

abstract final class PropertyType {
  static const int singleLineText = 1;
  static const int multilineText = 2;
  static const int singleChoice = 3;
  static const int multipleChoice = 4;
  static const int number = 5;
  static const int percentage = 6;
  static const int rating = 7;
  static const int boolean = 8;
  static const int link = 9;
  static const int attachment = 10;
  static const int date = 11;
  static const int dateTime = 12;
  static const int time = 13;
  static const int formula = 14;
  static const int multilevel = 15;
  static const int tags = 16;
}

abstract final class PropertyValueScope {
  static const int manual = 0;
  static const int synchronization = 1;
  static const int bakabase = 1000;
  static const int exHentai = 1001;
  static const int bangumi = 1002;
  static const int dLsite = 1003;
  static const int regex = 1004;
  static const int kodi = 1005;
  static const int tmdb = 1006;
  static const int av = 1007;
  static const int ai = 1008;
  static const int steam = 1009;
}

abstract final class SearchOperation {
  static const int equals = 1;
  static const int notEquals = 2;
  static const int contains = 3;
  static const int notContains = 4;
  static const int startsWith = 5;
  static const int notStartsWith = 6;
  static const int endsWith = 7;
  static const int notEndsWith = 8;
  static const int greaterThan = 9;
  static const int lessThan = 10;
  static const int greaterThanOrEquals = 11;
  static const int lessThanOrEquals = 12;
  static const int isNull = 13;
  static const int isNotNull = 14;
  static const int inList = 15;
  static const int notIn = 16;
  static const int matches = 17;
  static const int notMatches = 18;
}

abstract final class SearchCombinator {
  static const int and = 1;
  static const int or = 2;
}

abstract final class ResourceSearchSortableProperty {
  static const int fileCreateDt = 1;
  static const int fileModifyDt = 2;
  static const int filename = 3;
  static const int addDt = 6;
  static const int playedAt = 11;
  static const int healthScore = 12;
  static const int likeCount = 13;
  static const int preferenceScore = 14;
}

abstract final class RemoteAccessMode {
  static const int disabled = 0;
  static const int enabled = 1;
  static const int unrestricted = 2;
}

abstract final class RemoteDevicePlatform {
  static const int unknown = 0;
  static const int windows = 1;
  static const int macOS = 2;
  static const int linux = 3;
  static const int android = 4;
  static const int ios = 5;
}

abstract final class ServerKind {
  static const int unknown = 0;
  static const int desktop = 1;
  static const int headless = 2;
  static const int mobile = 3;
}

abstract final class PairingFailure {
  static const int none = 0;
  static const int codeRejected = 1;
  static const int requestRejected = 2;
  static const int notYetApproved = 3;
  static const int tooManyAttempts = 4;
}

abstract final class DataOrigin {
  static const int manual = 1;
  static const int fileSystem = 2;
  static const int steam = 3;
  static const int dLsite = 4;
  static const int exHentai = 5;
  static const int externalIdentity = 6;
}

abstract final class MediaType {
  static const int image = 1;
  static const int audio = 2;
  static const int video = 3;
  static const int text = 4;
  static const int application = 5;
  static const int unknown = 1000;
}

abstract final class CollectionMemberFilter {
  static const int all = 0;
  static const int owned = 1;
  static const int missing = 2;
  static const int acquiring = 3;
  static const int ignored = 4;
  static const int goneFromSource = 5;
}

abstract final class ServerProtocolConstants {
  static const String archiveEntrySeparator = '!';
  static const int defaultSearchPageSize = 100;
}
