using System;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Input;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Downloader.Cloud;

namespace Bakabase.Service.Components.DownloadIntents;

/// <summary>
/// A plugin-owned URL shape and the site task it maps to. Matching and account
/// checks are local. Only the existing downloader queue may perform the transfer.
/// </summary>
public interface ISiteDownloadMethod
{
    ThirdPartyId Site { get; }
    DownloadMethodDescriptor Descriptor { get; }
    bool Matches(Uri uri);
    DownloadRequirement? CheckAccount(IServiceProvider services);
    DownloadTaskAddInputModel CreateTask(CloudSource source, string? title, string directory);
}
