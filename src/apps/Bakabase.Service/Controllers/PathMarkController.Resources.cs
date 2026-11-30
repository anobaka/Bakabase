using System.ComponentModel.DataAnnotations;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Services;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

public partial class PathMarkController
{
    [HttpGet("{id:int}/resources")]
    [SwaggerOperation(OperationId = "GetPathMarkResources")]
    public async Task<SearchResponse<ResourceReviewItem>> GetPathMarkResources(int id, [FromServices] ResourceReviewService review,
        [FromQuery, Range(1, 10000000)] int page = 1, [FromQuery, Range(1, 100)] int pageSize = 50, CancellationToken ct = default) =>
        await review.GetMarkResources(id, page, pageSize, ct) ?? new SearchResponse<ResourceReviewItem>(404);
}
