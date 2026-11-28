# Phase 0：环境与登录

目标：确认这台机器能跑通「专用 Chrome/Edge + 真实登录态」，失败就停下来告诉用户缺什么。

## 步骤

1. 调用 `boss_doctor`（或运行 `dsh-boss-job doctor`），检查四项：
   - Node 版本 ≥ 20；
   - 找到 Chrome 或 Microsoft Edge（Windows / macOS / Linux 自动探测）；
   - 数据目录可写（默认 `~/.dsh-boss-job`，可用 `BOSS_JOB_HOME` 覆盖）；
   - 是否已有专用 profile 与登录态。
2. 若未登录：调用 `boss_login`（或运行 `dsh-boss-job login`）。
   - 会拉起**独立 profile** 的浏览器窗口（不影响用户日常浏览器）；
   - 请用户在窗口里用手机验证码或微信扫码登录；
   - 登录完成后命令会检测到 `wt2` cookie 并返回。
3. 若 doctor 报「未找到 Chrome 或 Edge」：让用户安装 Google Chrome / Microsoft Edge，或用 `CHROME_PATH` 环境变量 / `--chrome <path>` 指定可执行文件。

## 常见问题

- **端口被占用**：Windows 保留段 9201–9300 会被自动跳过；仍冲突时可设置 `BOSS_JOB_PORT` 指定空闲端口（1024–65535）。
- **Chrome 136+ 不允许对默认 profile 开调试**：本包始终使用独立 profile，绝不碰用户日常 profile。
- **登录后仍提示未登录**：让用户确认登录的是弹出的专用窗口，而不是日常浏览器；必要时重跑一次 `login`。

## 完成标准

`doctor` 显示 `登录态: 已登录`，且 DevTools 端口可达。
