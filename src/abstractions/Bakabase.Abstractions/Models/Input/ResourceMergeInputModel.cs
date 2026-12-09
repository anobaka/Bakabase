namespace Bakabase.Abstractions.Models.Input;

public record ResourceMergeInputModel
{
    /// <summary>
    /// The target resource ID that will survive the merge.
    /// Source links, external work identities, media library mappings, likes and list appearance history are consolidated here.
    /// </summary>
    public int TargetResourceId { get; set; }

    /// <summary>
    /// Resource IDs to be merged into the target (source links, work identities and library mappings transferred, then deleted).
    /// </summary>
    public int[] SourceResourceIds { get; set; } = [];

    /// <summary>
    /// Resource IDs to be deleted without merging any data.
    /// </summary>
    public int[] DeleteResourceIds { get; set; } = [];
}
