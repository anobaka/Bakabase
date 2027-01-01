# Bakabase 集成脚本

在 Bakabase 中安装并启用带有脚本功能的站点插件，重启后从该服务安装集成脚本。更改插件组合后，重新安装脚本即可更新浏览器中的站点列表，原有偏好会保留。

点击小 Baka 展开概览。拖动小 Baka 或概览标题栏，可以把面板放到屏幕四角。面板会按站点记住位置和收起状态。首次在窄于 520 像素的窗口中使用时，面板默认收起。

- 点击任务数字可以打开 Bakabase 中的下载或解析页面。关闭任务概览后，可以在「脚本设置 → 页面」里恢复。
- 已阅图表按内容发布日期统计，带标记的柱子表示本页包含该日发布的内容。滚轮或左右方向键可以前后移动一周，点击日期范围返回本页。
- 封面操作按站点启用。打开后，点击封面可以添加任务或撤销排队。点击标题、按住 Ctrl 或 ⌘ 点击封面，或用鼠标中键点击封面，仍能打开原页面。
- 从 Bakabase 安装时，服务器会为首次使用填入地址和语言。直接构建的脚本只含通用界面，不匹配任何实际站点。

## 构建与验证

在本目录使用项目锁定的 pnpm 版本运行以下命令。临时目录包装脚本从 `BAKABASE_SCRATCH_ROOT` 读取已存在的可写目录，也可以通过 `--root` 指定目录。

```sh
../with-scratch.sh -- pnpm install --frozen-lockfile
../with-scratch.sh -- pnpm test
../with-scratch.sh -- pnpm test:browser
```

`pnpm test` 构建通用的 `dist/bakabase.user.js` 并检查 GM 请求、服务切换、解析、已阅记录和任务轮询。`pnpm test:browser` 复用 `src/tests/federation-browser-smoke` 中的 Playwright 和 Chromium。测试使用本地页面和模拟的 GM 接口，拦截所有外部请求，不访问真实账号或创建任务。

## 界面隔离

脚本直接使用主应用的 BakaUI Next 主题变量和小 Baka 组件。脚本与主应用使用不同版本的 React，Vite 将共享组件解析到脚本自己的 React。控件沿用脚本现有的 HeroUI 独立包，通过公开插槽和状态属性应用主题。

浮窗、站点标记和封面按钮分别挂载在 Shadow DOM 里，复用一份样式表。时区列表和提示层使用浮窗内独立的浮层容器。宿主页面只加载 `src/host.css` 中的挂载位置、已阅边框和隐藏规则。保留 React Aria 的 Shadow DOM 支持，确保鼠标、键盘和焦点处理可以找到实际操作的控件。
