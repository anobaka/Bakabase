[中文](README.md) · [English](README-en.md)

# Bakabase

把散落在电脑、硬盘和 NAS 上的电影、剧集、漫画、小说、音乐、游戏和素材整理成可搜索的个人媒体库。文件可以留在原处。

**[www.bakabase.com](https://www.bakabase.com/)** · [下载正式版](https://github.com/anobaka/Bakabase/releases/latest) · [图文更新日志](https://www.bakabase.com/changelog/) · [使用手册](https://www.bakabase.com/docs/#/cn/)

## 功能

- **收录**　选一个文件或文件夹作为例子，预览按集、按季或整部作品收录的结果。
- **查找**　自动补充封面和资料，按作者、标签、片长或字幕语言组合筛选。
- **播放与整理**　在同一列表里搜索已配对设备的媒体库，播放收藏，预览文件整理结果。

[查看功能截图](https://www.bakabase.com/#features) · [浏览使用场景](https://www.bakabase.com/#stories) · [详细功能指南](docs/feature-guide.md)

## 安装与更新

| 平台 | 从这里开始 |
| --- | --- |
| Windows x64 | 在[发布页](https://github.com/anobaka/Bakabase/releases/latest)选择安装版 `.exe`，或需手动更新的免安装 ZIP。 |
| macOS | 在[发布页](https://github.com/anobaka/Bakabase/releases/latest)选择 Apple 芯片版 `osx-arm64` 或 Intel 版 `osx-x64`。 |
| Linux / NAS | 按 [Docker 安装指南](docs/docker-installation.md) 挂载应用数据和媒体目录。首次部署后打开容器日志中 `Server setup:` 后的完整链接。 |

首次启动可创建空白库或[导入已有数据](docs/setup.md)。升级前请退出程序或停止容器，备份完整应用数据目录。[升级步骤和自建更新源](docs/feature-guide.md#安装与更新)

## 最佳实践

从[两部电影](docs/best-practices.md#先试两部电影)开始试收录，或阅读[不同收藏类型的整理示例](docs/best-practices.md)。

## 使用方案

[桌面版与服务器部署](docs/usage-scenarios.md) · [在电脑上播放 NAS 中的作品](docs/docker-nas-playback.md)

## 文档与贡献

[测试版进展](docs/feature-guide.md#开发中新功能) · [2.4 功能回顾](docs/feature-guide.md#24-新功能) · [反馈问题](https://github.com/anobaka/Bakabase/issues) · [参与开发](https://www.bakabase.com/docs/#/cn/development)
