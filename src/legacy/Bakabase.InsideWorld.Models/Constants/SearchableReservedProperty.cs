using System;

namespace Bakabase.InsideWorld.Models.Constants;

public enum SearchableReservedProperty
{
	FileName = ResourceProperty.Filename,
	DirectoryPath = ResourceProperty.DirectoryPath,
	CreatedAt = ResourceProperty.CreatedAt,
	FileCreatedAt = ResourceProperty.FileCreatedAt,
	FileModifiedAt = ResourceProperty.FileModifiedAt,
	// [Obsolete]
	// Category = ResourceProperty.Category,
    // [Obsolete]
    // MediaLibrary = ResourceProperty.MediaLibrary,
	Introduction = ResourceProperty.Introduction,
	Rating = ResourceProperty.Rating,
	Cover = ResourceProperty.Cover,
	[Obsolete]
    MediaLibraryV2 = ResourceProperty.MediaLibraryV2,
	MediaLibraryV2Multi = ResourceProperty.MediaLibraryV2Multi,
	Source = ResourceProperty.Source,
	Name = ResourceProperty.Name,
	HasLocalPath = ResourceProperty.HasLocalPath,
    FilesMissing = ResourceProperty.FilesMissing,
    HasResourceMark = ResourceProperty.HasResourceMark,
	CollectionMulti = ResourceProperty.CollectionMulti,
    LikeCount = ResourceProperty.LikeCount,
    IsLiked = ResourceProperty.IsLiked,
    SeenInList = ResourceProperty.SeenInList,
    PreferenceScore = ResourceProperty.PreferenceScore,
    PreferenceTier = ResourceProperty.PreferenceTier,
}
