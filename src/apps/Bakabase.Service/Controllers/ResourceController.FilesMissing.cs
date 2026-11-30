using System.ComponentModel.DataAnnotations;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Services;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

public partial class ResourceController
{
    // Like bulk-delete, maintenance includes paths from across this library and is a management action.
    [HttpGet("files-missing")]
    [SwaggerOperation(OperationId = "GetFilesMissingResources")]
    public Task<SearchResponse<ResourceReviewItem>> GetFilesMissingResources([FromServices] ResourceReviewService review,
        [FromQuery, Range(1, 10000000)] int page = 1, [FromQuery, Range(1, 100)] int pageSize = 50, CancellationToken ct = default) =>
        review.GetMissing(page, pageSize, ct);

    [HttpGet("files-missing/ids")]
    [SwaggerOperation(OperationId = "GetFilesMissingResourceIds")]
    public async Task<ListResponse<int>> GetFilesMissingResourceIds([FromServices] ResourceReviewService review, CancellationToken ct) =>
        new(await review.GetMissingIds(ct));

    [HttpPost("files-missing/remove")]
    [SwaggerOperation(OperationId = "RemoveFilesMissingResourceRecords")]
    public async Task<SingletonResponse<int>> RemoveFilesMissingResourceRecords([FromServices] ResourceReviewService review,
        [FromBody] int[] ids, CancellationToken ct) => new() {Data = await review.RemoveMissing(ids, ct)};
}
