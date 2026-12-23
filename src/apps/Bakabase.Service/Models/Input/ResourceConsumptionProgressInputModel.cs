using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.Service.Models.Input;

public record ResourceConsumptionProgressInputModel
{
    public string? ItemKey { get; set; }
    public MediaType MediaType { get; set; }
    public double? PositionSeconds { get; set; }
    public double? DurationSeconds { get; set; }
    public int? PageIndex { get; set; }
    public int? TotalPages { get; set; }
    public string? ReadingMode { get; set; }
    public bool Completed { get; set; }
}
