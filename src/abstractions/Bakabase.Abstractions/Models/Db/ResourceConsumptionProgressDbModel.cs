using System;
using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.Abstractions.Models.Db;

/// <summary>
/// Per-resource playback/reading resume state shared across Web and mobile clients.
/// </summary>
public record ResourceConsumptionProgressDbModel
{
    public int Id { get; set; }
    public int ResourceId { get; set; }
    public string? ItemKey { get; set; }
    public MediaType MediaType { get; set; }
    public double? PositionSeconds { get; set; }
    public double? DurationSeconds { get; set; }
    public int? PageIndex { get; set; }
    public int? TotalPages { get; set; }
    public string? ReadingMode { get; set; }
    public bool Completed { get; set; }
    public DateTime UpdatedAt { get; set; }
}
