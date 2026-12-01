using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;

namespace Bakabase.Abstractions.Models.View;

/// <summary>The player selection failed before any launch was attempted.</summary>
public sealed class PlaybackUnavailableResponse(string reason, string message)
    : BaseResponse((int)ResponseCode.Conflict, message)
{
    public string Reason { get; } = reason;
}
