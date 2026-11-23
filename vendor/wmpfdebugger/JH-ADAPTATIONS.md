# Vendored dependency

Imported 2026-11-17 from the user's installed WMPFDebugger source at C:\Users\yaozh\WMPFDebugger. Upstream: https://github.com/evi0s/WMPFDebugger. Preserve upstream LICENSE (GPL version 2); this copy has no node_modules. No verified upstream commit identifier was available from this local copy.

2026-11-22: Windows file-version parsing now accepts WMPF 2.x, including observed 2.6.0.26514. Desktop scene 1023 enabled for 26514 after offline modern-layout detection against its local flue.dll; addresses are still detected per build. 22 version/hook regression tests passed; live validation pending.

jh-cratcher changes in src/index.ts:
- Bind miniapp transport to loopback only.
- Replace CDP proxy startup with parent/child IPC; port 62000 is not opened.
- Resolve runtime assets from this vendored directory.
- Detach and close on parent disconnect/SIGTERM as well as SIGINT.

The original proxy function remains as unused source for provenance. Runtime injection, private protocol encoding and version auto-detection still derive from upstream. This is an embedded adaptation of WMPFDebugger, not an independent replacement of its debugging mechanisms.

Dependency installation: npm install --prefix vendor/wmpfdebugger. The bootstrap can also reuse already installed npm packages from ~/WMPFDebugger/node_modules (or JH_NODE_MODULES) during development; for standalone packaging install dependencies in this directory so the external directory is unnecessary.

2026-11-18: Windows process detection now supports versionless RadiumWMPF paths by reading executable file version, validates conflicts and selects an actual WMPF root process. Regression tests are in tests/wmpf-version.test.cjs.

2026-11-18: Automatic CDP filter detection deduplicates resolved first-call targets across all string-reference wrappers, requires function-entry boundaries, and still rejects ambiguous targets. Based on read-only 26134 candidate diagnostics; not yet live-hook validated.

2026-11-18：默认运行已切换上游现代检测器 modern-win32.js 和适配的 modern-hook.js。原有win32.js/hook.js保留为历史对照。来源 raw main 文件已完整读取，未记录上游commit，以下清单固定本地文件内容。保留全部原始许可。新增改动：重复scene1101可补初始化、C++字符串容量检查、现代配置类型；见 docs/最新上游现代WMPF适配对照.md。离线验证通过不等于实机连接验收。

2026-11-18: modern-hook.js adds deduplicated launch-decision diagnostics and enables observed desktop scene 1023 only for Windows build 26134 with the modern layout. Uses the existing scene/URL/mode initialization, preserving idempotence and other scene restrictions. Evidence: runs/auto-dgm-BT-24-1795008001017.json.bridge.json. Regression tests: tests/modern-hook.test.cjs. Live connection verification pending.
