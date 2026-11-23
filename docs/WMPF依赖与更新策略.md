# WMPF 依赖与更新策略

2026-11-18。

根 package.json 现在把 @jh/wmpf-bridge 声明为 file:vendor/wmpfdebugger 本地依赖。内嵌包保留上游来源和 GPL-2.0 许可，Frida、protobufjs、ws、ts-node、TypeScript 五个运行依赖使用当前环境的确切版本。后两项从开发依赖移到运行依赖，保证生产安装也可启动 TypeScript 桥接。尚未生成完整 npm lockfile，不能将直接依赖固定版本等同于全部传递依赖已锁定。

仍然只用两个采集参数：

```powershell
.\collect-auto.ps1 dgm EX-13
```

每次入口先检查依赖：本地符合固定版本就直接使用；缺失时通过本机 npm 准备内嵌包依赖，安装最长等待180秒。依赖安装失败时停止，不用不存在的库继续启动。当前机器已实际通过依赖预检查，未触发安装。

随后检查上游更新。默认成功结果缓存24小时，失败缓存5分钟，避免每包都访问GitHub。检查不可用时继续使用本地桥接；本会话实际联网检查返回不可用，未声称已验证线上下载成功。

更新范围：本阶段关注上游 frida 目录最后一次提交，以及该固定提交下 hook.js 和 autodetect/win32.js 的内容。比较未经本项目修改的原始基线；hook 基线保存为 upstream-hook-baseline.js，检测器当前保存的是完整上游快照。不会把我们自己的字符串容量补丁误判为上游变化。

发现相关源文件变化时，自动下载到 runs/wmpf-updates/<commit>/，验证JavaScript可解析，记录提交与SHA-256；不执行下载代码，也不覆盖活动适配。只有完成字段/ABI兼容验证及回归检查后才应升级活动版本。本策略是自动检查和候选更新，不是自动把 main 分支覆盖到当前注入代码。原因是运行时、配置类型、hook和协议转换必须配套，单文件盲更可能使采集失效。

可修改 wmpf-update.json：enabled、checkIntervalHours、failureRetryMinutes、requestTimeoutMs、autoStage。若确实要求每次联网检查，将 checkIntervalHours 设为0。需要手动强制检查时执行 npm run wmpf:check。令 applyPolicy 保持 validated-local-only；当前没有任何未经验证的自动安装上游代码路径。

4项更新测试通过：上游无变化及缓存、固定提交候选下载且不覆盖基线、离线回退、语法异常拒绝。新流程不代表26134的微信连接和采集已实机通过。
