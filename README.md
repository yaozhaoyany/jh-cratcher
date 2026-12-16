# jh-cratcher

从集换社小程序采集卡包内商品及各版本的最低价和集换价，按卡包保存 JSON 快照。

## 采集

在 Windows 上登录微信，准备 Node.js 22+ 和可附加的微信小程序运行环境。在项目根目录打开 PowerShell，按需选择一条命令。

```powershell
.\collect-auto.ps1 dgm_sc BT-24   # 单个卡包
.\collect-auto.ps1 dgm_sc         # 数码宝贝简中清单
.\collect-auto.ps1 all            # 所有已启用且非空的清单
```

脚本会检查内嵌 WMPF 桥接依赖和上游版本。结束后默认断开桥接，可能关闭调试中的小程序。需要保留连接时加 `-KeepAlive`，按 Ctrl+C 停止。遇到锁占用，先按提示的 PID 找到并停止旧采集器。

## 配置清单

编辑 [collection-config.json](collection-config.json) 的 `games` 数组。命令使用区分语言的 `id`，例如 `dgm_sc` 为简中，`dgm_default` 为日文。

- `all` 按数组顺序运行。`enabled` 只影响 `all`，显式指定品类仍可运行。若 `catalog_file` 为空，先核实目录地址。
- `packs` 可写编号或对象。重名时根据报错列出的候选指定 ID，例如 `{"number":"GD03","packId":140}`。

## 查看结果

单包示例会在 `outputs/dgm_sc/BT-24 时空异客/` 下生成以采集开始时间（北京时间）命名的 JSON。运行锁和诊断日志在 `runs/`。写入失败时先检查报错中的 `.tmp` 快照，保留原文件。

**更新商品前先检查 `complete === true`**，再核对 `summary.needs_review`，跳过待确认记录。新版快照（`schema_version: 2`）把单卡放入 `cards`，原箱、原盒、原包放入 `boxes`，周边和待确认商品放入 `others`。三个数组的长度之和应等于 `expected_total`。

旧快照把所有商品放在 `cards`。仍按 `cards.length` 校验总数的 gjp-updater 版本无法直接导入含箱盒包或周边的新版快照。

## 按需查阅

- [采集参考](docs/采集参考.md) 包含快照字段、商品分类、重名处理、目录发现、品类观察和历史验证。
- [桥接依赖与更新](docs/WMPF依赖与更新策略.md) · [调试与恢复](docs/调试进度与恢复指南.md)
- 本地测试用 `npm run test:bridge` 和 `python -m unittest discover -s tests`。
