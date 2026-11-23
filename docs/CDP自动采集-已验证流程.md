# CDP 自动采集已验证流程

日期：2026-11-16。

本次通过用户本机 cdp-worker.mjs 与仓库命令文件连接，自动识别逻辑层 contextId=3（每次可能变化），读取模块接口，复用 utils/util.js 的 _9s7fcd 和 getEnv、当前 getApp().globalData.jwt，调用 wx.cloud.callFunction。凭证仅在小程序内存使用，没有导出到命令文件。

结果 runs/auto-BT26-20261116.json：complete=true，10 页，136 个唯一 card_version_id，104 个不同 card_id，packId=100027。已独立读取落盘 JSON 验证页码连续、总数一致、版本不重复。临时禁用断点后已恢复启用（未删除用户断点）；恢复命令返回成功。采集通过文件桥接完成，无屏幕查看。

## 下次运行

1. 用户登录微信，打开集换社。
2. 在 C:\Users\yaozh\WMPFDebugger 运行 npx tsx src/index.ts --auto-detect，保持运行。
3. 在本仓库运行 node scripts/cdp-worker.mjs，保持运行。Ctrl+C 停止；不要同时启动多个 worker。
4. 运行 scripts/collect_from_worker.py，或让助手通过 worker 执行采集。当前机器 python 命令指向不可用的 WindowsApps 别名，可使用以下解释器：

```powershell
& 'C:\Users\yaozh\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe' -B scripts\collect_from_worker.py
```

Python 入口自动发现逻辑层，逐页保存检查点，并在退出时重新启用断点。它目前固定 BT-26；小程序已暂停时会要求先处理暂停，避免自动推进未知业务现场。此入口本轮做了语法检查；本次成功采集使用同一份 08-auto-collect.js 核心，由助手通过 worker 分步触发和落盘，尚未对 Python 入口做独立端到端重跑。

## 当前限制

仍依赖微信和 WMPFDebugger，不代表独立 HTTP 权限已解决。目录批量遍历、子类目展开、价格采集、断线恢复与调试器启动自动化尚未完成。旧 jh_signing.py 的历史候选未参与本次运行；本次使用小程序当前函数生成动态参数。

旧快照脚本的暂停事件曾停在测试表达式 1+1。助手确认并恢复该表达式后，才执行采集。后续不再靠测试表达式触发暂停定位业务代码。
