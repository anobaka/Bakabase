using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Constants;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Input;
using Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.ExHentai;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Business.Components.Downloader.Models.Db;
using Bakabase.InsideWorld.Business.Components.Downloader.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Acquisition.Abstractions.Models.Db;
using Bakabase.Modules.Acquisition.Abstractions.Models.Domain.Constants;
using Bootstrap.Models.Constants;
using Microsoft.EntityFrameworkCore;

namespace Bakabase.Service.Components.Acquisition.Downloads;

public sealed class ExHentaiAcquisitionQueue(ExHentaiDownloaderHelper helper, DownloadTaskService downloads)
    : IExHentaiAcquisitionQueue
{
    public async Task<DownloadTaskDbModel> BuildAsync(string sourceKey, string? name, string directory,
        CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!int.TryParse(Path.GetFileName(Path.GetDirectoryName(directory)), out var acquisitionTaskId))
            throw new InvalidOperationException("The acquisition working directory is invalid.");
        var tasks = await helper.BuildAcquisitionTasks(acquisitionTaskId, new DownloadTaskAddInputModel
        {
            ThirdPartyId = ThirdPartyId.ExHentai,
            Type = (int) ExHentaiDownloadTaskType.SingleWork,
            Keys = [$"https://exhentai.org/g/{sourceKey}/"],
            Names = string.IsNullOrWhiteSpace(name) ? null : [name],
            DownloadPath = directory,
            // This task only produces the platform result. Its owning workflow chooses the
            // content transfer, regardless of the independent downloader's default mode.
            Options = """{"downloadResultWorkflowId":null,"downloadMode":3}"""
        });
        if (tasks.Length != 1) throw new InvalidOperationException("The ExHentai downloader refused this gallery.");
        var task = tasks[0].ToDbModel()!;
        task.DownloadPath = directory;
        task.Status = DownloadTaskDbModelStatus.Disabled;
        return task;
    }

    public async Task StartAsync(int downloadTaskId, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        // Targeted starts must produce a structured result even when an older torrent is cached.
        var response = await downloads.Start(t => t.Id == downloadTaskId, targeted: true);
        if (response.Code != (int) ResponseCode.Success && response.Code != (int) ResponseCode.Conflict)
            throw new InvalidOperationException(response.Message ?? "The ExHentai download could not start.");
    }

    public async Task StopAsync(int downloadTaskId, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        await downloads.Stop(t => t.Id == downloadTaskId);
    }
}
