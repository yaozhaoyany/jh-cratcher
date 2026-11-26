# jh-cratcher

集换社卡牌数据采集研究。已通过已登录微信 + WMPFDebugger 自动取得卡包列表、卡牌版本、最低价和集换价；当前目标是保留微信登录态，移除 WMPFDebugger 依赖。

WMPF 桥接现已登记为本地项目依赖。每次采集前自动检查依赖与上游版本，相关更新先下载为候选，不覆盖活动适配；默认上游检查缓存24小时。见 [依赖与更新策略](docs/WMPF依赖与更新策略.md)。

## 当前验收状态（2026-11-16）

2026-11-17 新增两参数集成原型：`node scripts/collect-auto.mjs dgm BT-27`。WMPFDebugger 作为内嵌组件，内部 IPC 替代 62000 通用代理；自动打开小程序与冷启动注入尚未验收。安装、限制及检查结果见 [集成原型说明](docs/两参数入口-集成原型.md)。用户已允许内嵌依赖与版本适配，仍排除界面采集。

用户已验收 EX-13 自动采集结果：11 页、164 个卡牌版本、77 个不同 card_id；最低价 `min_price` 与集换价 `avg_price` 均已采集。不同版本保留各自价格。详见 [EX-13 市价采集](docs/EX13市价采集.md)。

当前自动入口为 `scripts/cdp-worker.mjs` 与 `scripts/collect_from_worker.py`，仍需 WMPFDebugger 提供 CDP。下一目标与验收条件见 [移除 WMPFDebugger 路线](docs/移除WMPFDebugger-目标与路线.md)。下面九月份 POC 记录作为历史保留，其“价格未完成”“外部控制待验证”等描述已被本节取代。

## 已验证结果

2026-09-20，Windows + WMPFDebugger，CDP 地址为 `ws://127.0.0.1:62000`。针对 BT-26 / TIMELESS BONDS（packId `100027`），读取全部 10 页，得到 136 个唯一版本 ID、104 个唯一卡牌 ID，与接口总数一致。

这是一次已完成的 POC，不代表已实现跨会话长期运行或脱离微信调用。第二层卖家挂牌价格采集尚未完成。

## 使用入口

一级品类接口调查：运行 `.\observe-categories.ps1`，在终端提示 `Category observer active` 后手动打开游戏选择面板、切换高达/游戏王等品类。该模式复用内嵌桥接并自动启动小程序，不执行采集清单；观察wx.request及云函数调用，记录去掉查询串的路径、白名单品类字段，并尝试读取分类缓存。日志每秒保存到 `runs/category-observer-<时间戳>.json`。不保存请求头、Token或完整业务响应。运行前先停止其他采集器；结束在原终端Ctrl+C，桥接停止时调试小程序可能关闭。被缓存的函数引用或只读API可能绕过观察钩子，因此无日志不代表没有分类接口，首次安装状态也会记入日志。

自动入口在每包数据保存后下载图片至 `outputs/<游戏>/<卡包>/images/`，命名为 `编号number 稀有度rarity.jpg`（扩展名取响应类型）。同名版本加版本ID后缀；非法Windows文件名字符替换为下划线。JSON保留image_url，并增加相对路径image_file和images统计。images/index.json记录URL、文件及错误，相同版本且URL未变时复用已有图片；失败不影响卡牌数据，会打印错误，下一次运行再次尝试。并发最多3个，每张超时20秒。

跨品类批量采集：`.\collect-auto.ps1 all`。`collection-games.json` 的数组决定品类顺序（当前为 dgm、gdg、ygo、opcg），`collection-packs.json` 中各游戏数组决定卡包顺序。整批共用一次桥接，每项请求使用对应游戏参数，输出到 `outputs/<游戏>/<卡包>/`，全部完成后退出。未填写卡包的空数组会打印提示并跳过；当前仅 dgm 已填写卡包，其他品类待补。未知品类、目录缺失或卡包匹配不唯一会报错，不会猜测ID。中途失败保留已落盘结果并停止。

自动采集（微信已登录、WMPF运行时可附加）：

```powershell
.\collect-auto.ps1 dgm BT-24
```

结果按游戏和卡包保存到 `outputs/dgm/BT-24/`。文件名格式为 `YYYY-MM-DD_HH-mm-ss_毫秒时间戳.json`，日期时间使用北京时间，取该卡包开始采集的时刻。运行锁和桥接诊断日志仍保存在 `runs/`。历史文件不自动搬迁。

批量采集：`.\collect-auto.ps1 dgm all` 或 `.\collect-auto.ps1 dgm`。在根目录 `collection-packs.json` 中按游戏维护数组；当前 dgm 为 `BT-23、BT-24、EX-12、BT-25、BT-26、BT-27、EX-13`。这里的 all 指配置清单内全部卡包。程序先校验整份清单，再复用一次桥接连接顺序采集，各卡包独立保存到对应目录，文件时间为该卡包采集开始时间。整批完成后自动退出，`-KeepAlive` 则在整批完成后保持连接。中途失败立即停止，已落盘结果保留；再次运行会从清单第一项重新采集。

默认在采集完成、结果保存后停止桥接子进程并释放运行锁，终端返回提示符。断开桥接可能关闭调试模式下的小程序，但不会主动退出微信。若希望采集后保留连接，使用 `.\collect-auto.ps1 dgm BT-24 -KeepAlive`，之后在原终端按 Ctrl+C 停止。

遇到锁占用时，程序会确认锁中PID是否仍存在：已不存在则自动回收；仍存在则提示PID，需先停止旧终端中的采集器。更新脚本不会改变已经运行的旧进程。

顶层目录发现已独立 HTTP 跑通，无需 Token：

```powershell
.\collect.ps1 catalog -GameKey dgm
.\collect.ps1 catalog -GameKey dgm -CategoryId 58
```

链路为 `game_key → categoryId → 条目 type`：type=1 为子类目入口，type=2 为卡包入口。程序保留完整导航并生成去重任务；详见 [目录发现说明](docs/目录发现-game_key到categoryId.md)。抓取目录成功不代表卡牌列表独立调用已成功。

先阅读 [完整操作记录](docs/README-采集POC.md)，再按顺序使用：

1. [保存调用环境](scripts/devtools/01-capture-context.js)：在 Sources 的云函数发送断点暂停时执行。
2. 取消发送/返回断点，Resume；确认同一逻辑层可访问 `__cardListPOC`。
3. [自动分页](scripts/devtools/02-collect-pages.js)：在 Console 执行一次，等待完成日志。
4. [导出结果](scripts/devtools/03-export-result.js)：检查完成状态并复制 JSON。

这些脚本运行在小程序 DevTools 中，不是直接交给 Node.js 的采集程序。参数中的认证信息只保留在运行时内存，不应写入仓库。

## 目录

- `scripts/devtools/`：已验证 POC 的调用环境保存、分页脚本和带完成检查的导出命令。
- `docs/`：详细操作、限制、后续自动化路线。
- `data/poc/BT26/BT26-card-versions.json`：136 条版本记录和分页核验信息。
- `data/poc/BT26/BT26-card-ids.json`：104 个唯一 card_id。
- `data/poc/BT26/evidence-first-page.json`：原始第一页云函数返回。
- `data/poc/BT26/evidence-cloud-wrapper.js`：用户提供的第三方封装代码分析样本，不是本项目实现。
- `data/catalog/dgm-sc/`：原始目录快照及独立 HTTP 获取后的导航和任务清单。

## 下一阶段

已增加 [Python 独立采集程序](jh_collect.py) 和 [实施与阻塞清单](docs/Python独立采集-实施与阻塞清单.md)。程序支持一页探测、独立 HTTP 分页和离线回放；带 Token 的实时独立调用仍待验证，不能把离线测试当作打通。

Windows PowerShell：`./collect.ps1 probe -PromptToken`，按提示隐藏输入 Token。只请求第一页，诊断不包含凭据。验证通过后使用 `./collect.ps1 http -PromptToken` 全量采集。首次测试默认 BT-26。

测试：`python -m unittest discover -s tests -v`。`runs/` 存放本地运行输出，不进入 Git。

参见 [自动化路线](docs/下一阶段-自动化路线.md)。优先通过本地 CDP 控制现有微信运行环境，实现自动执行与落盘；独立于微信的调用需要另行验证入口、认证和会话更新。

## 本地检查

```powershell
node --check scripts/devtools/01-capture-context.js
node --check scripts/devtools/02-collect-pages.js
node --check scripts/devtools/03-export-result.js
```

以上只检查语法；真实分页成功的依据是归档的用户运行结果。
