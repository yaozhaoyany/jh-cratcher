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

### 自动采集的商品分类

自动采集快照 `schema_version: 2` 在同一个 JSON 文件中按商品大类分组。三个数组始终存在，没有对应商品时为 `[]`。每条记录只进入一个数组，保留原始编号、稀有度、版本 ID、价格和分类字段。

| 数组 | 内容 |
| --- | --- |
| `cards` | 单卡，包括 TOKEN 和资源卡 |
| `boxes` | 原箱、原盒、原包 |
| `others` | 周边和待确认的商品 |

完整快照满足 `cards.length + boxes.length + others.length === expected_total`。分页的 `count` 也包含全部商品。`card_ids` 仅列出单卡的去重 ID。每条记录的 `source_index` 是从 0 开始的原始顺序，合并后按该字段升序可还原分页。跨卡包去重由消费端处理。

完整快照统一读取 `pack.id`，不再重复保存顶层 `packId`。采集失败时仍保留请求的 `packId` 便于排查。

`summary.cards`、`summary.boxes`、`summary.others` 是三个数组的记录数。`summary.needs_review` 是待确认记录数。`summary.missing_min_price` 和 `summary.missing_avg_price` 分别统计全部商品中对应价格为 null 的记录，两者可能重叠，价格为零不计入缺失。采集过程中这些数字仅覆盖已完成的分页，更新商品前仍须检查 `complete === true`。

旧快照未标注此版本，全部商品混合在 `cards` 中，部分旧记录也没有以下分类字段。

| product_category | product_type | needs_review |
| --- | --- | --- |
| 箱盒包 | 原箱、原盒、原包 | false |
| 周边 | 卡套、骰子、拼装板件、抽奖券、兑换券 | false |
| 单卡 | 单卡 | false |
| 周边 | 未知 | true |

箱盒包只包含原箱、原盒、原包。其他非单卡商品和无法识别的记录归入周边。自动更新时可按 `product_category` 筛选，并跳过 `needs_review === true` 的记录。读取旧快照时仍需使用原有判定规则。

采集器优先识别原箱、原盒、原包等明确的稀有度标识，再按游戏、编号和名称识别特殊商品。单卡编号规则参考 gjp-updater 的 brands.py。名称含未拆封标记但缺少明确包装类型的记录留待确认。

Windows写盘遇到EPERM/EACCES/EBUSY时，会对本地临时文件写入/原子替换分别有限重试（最多8次），不重发采集请求。若替换仍失败，保留旧JSON与最新.tmp快照并报告路径，不先删旧结果。2026-11-26的AD-01末页重命名失败已从完整.tmp恢复：20页293版本，恢复前副本在runs/recovery-ad01-*。

卡牌图片仅保存接口返回的 `image_url`。图片下载模块及本地图片缓存逻辑已移除；采集不再创建images文件夹、image_file字段或图片下载统计。

卡包显示名与目录名统一使用“编号 名称”（中间一个空格），例如 `GD03 铁华挽歌`、`BT-25 双重革命`。配置packs条目的number保留服务端编号，name保存完整显示名；重名卡包另保留packId等明确选择。输出目录为 `outputs/<分类id>/<编号 名称>/`，内部保存日期时间JSON，卡牌保留image_url，不下载图片。运行时目录名称来自实际选中卡包的packName，Windows不允许的字符会替换为下划线。

卡包重名时，packs可混合使用字符串和显式对象，例如 `["GD01", {"number":"GD03","packId":140}]`。该ID仍须匹配目录中的编号、游戏、语言与可见状态；不会随意选择第一个同名条目。单包命令GD03也会复用该配置。未配置ID的重名条目会报错并列出候选ID及名称，方便人工确认。当前gundam_sc/GD03已明确选择铁华挽歌140，排除发售纪念赛100030。

当前配置为 `collection-config.json`（schema_version=2），79条独立“品类+语言”记录，每条直接包含id、name、game_key、game_sub_key、enabled、catalog_file、packs；已移除languages嵌套。id用于命令选择和输出目录，game_key/game_sub_key仅用于服务端调用。数组顺序决定采集顺序，enabled控制all，显式选择可运行未启用的条目。

例如 `.\collect-auto.ps1 dgm_sc` 选择数码宝贝简中，`.\collect-auto.ps1 dgm_default` 选择数码宝贝日文；`.\collect-auto.ps1 all` 按配置逐条执行启用且非空的清单。旧的dgm/gundam/ygo/op短命令兼容映射到对应sc条目；无sc且存在多语言时需指定完整id，程序不猜语言。dgm_sc保留EX-12、BT-25，gundam_sc保留GD-06、GD-05，其他新增语言默认关闭且卡包为空。catalog_file为null表示目录尚未核实，填入卡包后也不能直接运行，须先确认目录地址。

输出改为 `outputs/<分类id>/<卡包>/`，例如 `outputs/dgm_sc/BT-25/` 和 `outputs/dgm_default/BT-25/`，避免不同语言互相覆盖；历史outputs/dgm等目录未自动搬迁，




一级品类接口调查：运行 `.\observe-categories.ps1`，在终端提示 `Category observer active` 后手动打开游戏选择面板、切换高达/游戏王等品类。该模式复用内嵌桥接并自动启动小程序，不执行采集清单；观察wx.request及云函数调用，记录去掉查询串的路径、白名单品类字段，并尝试读取分类缓存。日志每秒保存到 `runs/category-observer-<时间戳>.json`。不保存请求头、Token或完整业务响应。运行前先停止其他采集器；结束在原终端Ctrl+C，桥接停止时调试小程序可能关闭。被缓存的函数引用或只读API可能绕过观察钩子，因此无日志不代表没有分类接口，首次安装状态也会记入日志。



自动采集（微信已登录、WMPF运行时可附加）：

```powershell
.\collect-auto.ps1 dgm BT-24
```

结果按游戏和卡包保存到 `outputs/dgm_sc/BT-24/`。文件名格式为 `YYYY-MM-DD_HH-mm-ss_毫秒时间戳.json`，日期时间使用北京时间，取该卡包开始采集的时刻。运行锁和桥接诊断日志仍保存在 `runs/`。历史文件不自动搬迁。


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
