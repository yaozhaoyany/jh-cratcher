# 最新上游对照：现代 WMPF 初始化

2026-11-18 在线核对上游 main 分支，尚未将在线内容替换到可执行文件。此前本机源码属于旧实现，不能代表当前上游功能。

## 直接对应本次问题的变更

https://raw.githubusercontent.com/evi0s/WMPFDebugger/main/frida/hook.js 当前同时支持 SceneOffsets 旧配置与 MiniAppConfigStructOffsets 新配置。新配置恢复 launch config 与 remote debug config 的指针，设置连接 URL 为 ws://localhost:9421，并设置 RemoteDebugModeOffset 对应值为1。现场 mode=0、空字符串与缺少这部分初始化一致；仍需验证所有配置字段正确。

https://raw.githubusercontent.com/evi0s/WMPFDebugger/main/frida/autodetect/win32.js 当前 detectModern 不仅找场景链，还交叉核对 OnLoadStart 和 DevToolsWebSocketServer::Start 两处 guard，恢复 WebSocketURLStringOffset、RemoteDebugModeOffset；CDPFilterHookOffset 与 CastToJsonHookOffset 分开识别并检查调用关系和参数读取。说明不能只把旧第一调用目标当作现代最终消息过滤挂钩。

https://raw.githubusercontent.com/evi0s/WMPFDebugger/main/src/index.ts 的 HookConfig 对应增加 CastToJsonHookOffset、可选 SceneOffsets 与 MiniAppConfigStructOffsets。采用现代检测器时必须一起更新配置类型和hook处理，不能只下载一个偏移表。

## issue 交叉检查

https://github.com/evi0s/WMPFDebugger/issues/314 报告 26056 scene1101后不外拨9421，正文对另一种服务机制有推断；后续评论指出其PR按旧格式找错偏移并指向#305。因此不能把该issue正文的“架构完全改变、必须新握手”结论直接套用26134，优先依据当前代码与本地反汇编验证。

## 下一步

取得并固定上游源码版本，在研究分支/快照中对照 modern detection、hook 和类型定义，保留本项目IPC、双回环监听、清理和诊断；在本机26134 DLL上离线验证字段/ABI，补相应测试，最后再进行一次实机连接验收。长字符串写入需额外确认容量，不能无条件照抄写入；现有现场字符串为空，但不能假定所有后续对象都为空。

当前尚未合入上游完整现代适配，尚未通过26134连接验收。不会用“已找到修复代码”代替实际采集成功。

## 2026-11-18 上游现代适配已合入

本项目入口现使用 frida/autodetect/modern-win32.js 与 frida/modern-hook.js。前者为本轮从上游 raw main 完整读取的846行快照；后者基于上游206行hook，额外允许现代配置在scene已是1101时补初始化，并检查长字符串容量和短字符串上限。保留原旧文件供历史对照，其算法测试不代表现代适配实机验收。

scripts/validate-modern-offline.cjs 已在本机26134 PE文件上实际运行上游现代检测逻辑：字符串引用、函数边界、结构恢复与ABI检查均通过。Frida仅附加临时分析子进程，没有访问或修改桌面微信。结果 runs/modern-offline-validation.json：

- LoadStartHookOffset=0x2dedc70
- CDPFilterHookOffset=0x39d4e80（区别于旧路径的首个调用0x39dad50）
- CastToJsonHookOffset=0xbb418e0
- LaunchConfigOffsets=[64,1616,8]
- RemoteDebugConfigOffsets=[1544,16]
- SceneOffset=480
- WebSocketURLStringOffset=648（启动配置对象中的字段，并非先前仅观测的远程配置字符串）
- RemoteDebugModeOffset=748

src/index.ts 配置类型、加载路径已一起更新，保留本项目IPC、回环监听、状态日志和退出清理。外部修复安装脚本也改为同步现代文件，但使用项目collect-auto入口无需再修复外部目录。

37项测试通过；现代hook新增5项测试含实际离线配置回归、已1101场景再初始化、未知场景拒绝、长字符串容量不足拒绝、CastToJson调用参数。fixture已保存tests/fixtures，不依赖runs临时目录。JS语法及TS转译检查通过。

用户下一步只需停止旧采集进程，运行 .\collect-auto.ps1 dgm EX-13，runtime-ready之后重开集换社一次；无需浏览器、外部WMPFDebugger或worker。预期有 [hook] websocket url 与 [hook] remote debug mode →1，再出现 miniapp-connected、页数进度。尚未实机验证，不宣称已采集成功。
