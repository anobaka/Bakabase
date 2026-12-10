using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.Service.Models.Input;

public record ResourceCoverSaveFromFileInputModel
{
    public string FilePath { get; set; } = null!;
    public CoverSaveMode SaveMode { get; set; } = CoverSaveMode.Replace;
}
