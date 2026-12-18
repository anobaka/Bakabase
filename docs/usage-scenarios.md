# Bakabase 使用方案

[在官网选择部署方式](https://www.bakabase.com/guide/deployment/) · [初次设置](https://www.bakabase.com/guide/setup/) · [连接 NAS](https://www.bakabase.com/guide/nas-playback/)

如果你通常在同一台电脑上整理和播放，直接启动桌面一体版就够了，即使文件都在 NAS 上也是如此。需要在这台电脑关机后继续访问媒体库时，再选择一台常开的设备运行 Bakabase。

选好运行设备后，看看[收藏管理最佳实践](https://www.bakabase.com/best-practices/)。你可以先用两部电影试收录，再比较[剧集按季和按集的效果](https://www.bakabase.com/best-practices/seasons/)，或把[几块盘上的目录归到同一个库](https://www.bakabase.com/best-practices/drives/)。

## 直接启动桌面一体版

如需给当前实例加锁，打开 **配置 → 常规 → 访问保护**，选择「设置密码」。本机桌面和浏览器都使用这个密码。登录会话最长有效 12 小时，也可以在同一位置手动锁定。通过公网访问时请使用 HTTPS。

忘记密码时，请先停止这个实例，将其应用数据目录中的 `instance-access/password.hash` 移出该目录，然后重新启动并设置新密码。服务器重启会结束原有密码会话。

1. 在日常使用的 Windows 或 Mac 电脑上安装并启动 Bakabase。桌面一体版自带服务端，安装一次就能在本机建库和播放。2.4 首次启动时，选一个目录保存应用数据，然后创建空白库或导入已有数据。[桌面安装与下载](../README.md#安装与更新) · [首次设置](setup.md)
2. 在 2.4 的「媒体库 → 概览」中点「添加本地资源」，选择存放作品的目录，例如 `D:\Movies`。如果影片在 NAS 上，先在资源管理器或访达中打开共享，再选这台电脑能读取的目录。选一部影片作为示例，核对「收录预览」，点「保存并同步」。
3. 在资源列表里打开影片。可以用内置播放器，也可以让本机的播放器直接打开原文件。整个过程都在这台电脑上完成，无需配置 Docker、设备配对或跨设备路径映射。

## 在 NAS 上运行 Docker

适合媒体已经放在一台支持 Docker 的 NAS 上，也希望其他电脑或手机随时能访问媒体库的情况。让 NAS 运行 Bakabase 容器，数据库和设置保存在独立挂载的 `/data` 中。把 NAS 上实际存放作品的目录（例如 `/volume1/Media`）直接挂为容器的 `/media`，在 Bakabase 中收录 `/media/Movies`。从其他设备连接时，使用 **NAS 的局域网地址和发布端口**。[Docker 安装步骤](docker-installation.md)

## 在独立服务器上运行 Docker

适合已有一台常开的服务器、希望让 NAS 专门存文件的情况。先通过 SMB 或 NFS 把共享挂到运行 Docker 的服务器，例如 Linux 的 `/mnt/nas/media` 或 Mac 的 `/Volumes/Media`。在服务器上确认能读到影片，再把这个挂载点挂为容器的 `/media`。此时连接 Bakabase 用 **服务器的局域网地址和发布端口**，观看电脑读取原文件仍用 NAS 的共享地址。[Docker 安装步骤](docker-installation.md)

## 从另一台设备播放 Docker 库中的资源

两种 Docker 方案都可以用浏览器打开服务地址，按服务端的访问设置浏览、播放。如果想让观看电脑上的播放器自动加载同目录字幕，或让漫画阅读器打开压缩包，在这台电脑的桌面一体版配对 Docker 服务，把 `/media` 映射到能直接打开的共享目录（例如 `\\nas\Media`），再在「播放设置」中优先选择映射路径。[NAS 挂载、播放设置与常见问题](docker-nas-playback.md)
