namespace Bakabase.Abstractions.Models.Input;

public record QuickImportInputModel(string ResourceConfigJson, int? MediaLibraryId = null);
