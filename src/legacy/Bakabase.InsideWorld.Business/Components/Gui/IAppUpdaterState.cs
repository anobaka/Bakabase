using System;
using System.Threading.Tasks;
using Bakabase.Infrastructures.Components.App.Upgrade.Abstractions;

namespace Bakabase.InsideWorld.Business.Components.Gui;

public interface IAppUpdaterState
{
    UpdaterState State { get; }
    event Func<UpdaterState, Task>? OnStateChange;
}
