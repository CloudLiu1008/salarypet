# SalaryPet

一个常驻系统托盘的 Electron 薪资计数器，根据月薪、考勤类型、上下班及午休时间，实时展示今日收入、秒薪和工作进度。

## 开发

要求 Node.js 20 或更高版本。

```powershell
npm install
npm start
```

如果个别 Windows 环境存在 GPU 兼容问题，可运行：

```powershell
npm run start:compat
```

兼容模式只关闭硬件加速，不会关闭 Chromium 沙箱。

## 验证

```powershell
npm test
npm run check
```

测试覆盖双休/大小休、午休暂停计薪、时间状态边界、工作日完成进度、日薪封顶和设置校验。

## 打包

```powershell
npm run pack
npm run dist
```

`pack` 生成未安装目录，`dist` 生成 Windows NSIS 安装包，产物位于 `dist/`。

## 当前计薪规则

- 月薪按当月计划工作日平均分配为日薪。
- 日薪按扣除午休后的有效工作时间平均分配为秒薪。
- 下班后今日收入封顶为日薪；额外时间单独显示为“白干”。
- 午休开始与结束时间由用户设置，午休期间收入暂停增长。
- 午休气泡可设置在午休前 3 或 5 分钟从桌面图标旁弹出。
- 当前版本不支持跨午夜班次，保存时会提示结束时间必须晚于开始时间。
- 大小休以用户最近一次保存时所在周为锚点，之后按周自动交替。

## 数据与安全

- 设置保存在 Electron `userData/settings.json`。
- 保存使用临时文件替换，降低写入中断造成损坏的风险。
- 损坏的设置文件会复制为带时间戳的 `.broken-*` 备份，然后回退到默认配置。
- 渲染器启用 Chromium 沙箱、上下文隔离、严格 CSP，并拒绝外部导航和新窗口。
