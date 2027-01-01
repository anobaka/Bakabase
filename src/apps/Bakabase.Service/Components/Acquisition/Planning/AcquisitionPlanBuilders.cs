using Bakabase.Modules.Acquisition.Abstractions.Models.Domain;
using Bakabase.Service.Components.CloudDownloads;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace Bakabase.Service.Components.Acquisition.Planning;

public interface IAcquisitionPlanBuilder
{
    AcquisitionPlanBuilderDescriptor Descriptor { get; }
    Task<IReadOnlyList<AcquisitionPlanCandidate>> SearchAsync(string query, CancellationToken ct);
    AcquisitionPlan BuildPlan(AcquisitionPlanCandidate candidate, string title, string outputDirectory);
}
