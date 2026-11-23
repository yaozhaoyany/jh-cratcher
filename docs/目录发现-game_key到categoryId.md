# 目录发现：game_key → categoryId → type

日期：2026-09-21。本功能已用独立 Python HTTP 实测，不需要 Token、Cookie 或微信请求头。

## 调用链

```text
game_key（例如 dgm；game_sub_key 默认 sc）
  → 发布的 category_tree JSON
  → 顶层 categoryId（例如 58=构筑，59=补充包）
  → packList 内条目的 type
       ├─ type=1 → categoryId：子类目入口，需要另行确认其展开方式
       └─ type=2 → packId：卡包入口，可交给卡牌列表采集层
```

type 是条目的路由标识，不是新的 URL 参数。此解释来自用户提供的实际返回；没有为未见过的 type 发明接口。其他 type 会保留并标记 unresolved。

## 使用

在仓库目录运行，默认读取该游戏所有顶层分类：

```powershell
.\collect.ps1 catalog -GameKey dgm
```

选择某个 categoryId 后再生成该分类的后续任务：

```powershell
.\collect.ps1 catalog -GameKey dgm -CategoryId 58
```

对应直接 Python 命令：

```text
python jh_collect.py catalog --game-key dgm --out runs/dgm-catalog.json
python jh_collect.py catalog --game-key dgm --category-id 58 --out runs/dgm-category58.json
```

也接受 `--game_key` 和 `--categoryId` 拼写。语言/子游戏可用 `--game-sub-key`（PowerShell 为 `-GameSubKey`），默认 sc；不同语言的目录不混用。现已实测 dgm/sc，其他 game_key 的命名模板与返回结构仍需分别验证，若不存在或结构不符会明确报错。

不传 Token 参数；catalog 模式不读取本地 Token，不使用此前的 debug 日志。它也不会自动调用所有卡包的列表或卖家价格接口。

## URL 与请求

```text
https://m-static-src.jihuanshe.com/configs/category_tree/category_tree_{game_key}_{game_sub_key}_v2.json?time={当前毫秒时间戳}
```

URL 模式来自用户抓包。首次验证还重放了用户提供的 time=1789940960762 URL，无 Authorization/Cookie，同样 HTTP 200。程序发送 Accept: application/json、Accept-Encoding: identity；保留 ETag、Last-Modified、抓取时间和正文哈希用于追踪快照，不把缓存标识当作完整性证明。

用户抓包中 Remote Address=127.0.0.1:7897 是本机连接端点，不用它替代上述 HTTPS 服务地址。

## 输出结构

| 字段 | 含义 |
|---|---|
| raw_tree | 原始目录内容，包括隐藏项、跨游戏周边和全部分类关系 |
| categories | 顶层分类列表 |
| selected_category_ids | 本次选择的顶层 categoryId，默认全部 |
| navigation | categoryId → entries → type → target 的完整导航关系 |
| packs | 按 game_key + game_sub_key + packId 去重的全部卡包，保留所属分类与可见状态 |
| category_references | type=1 的子类目入口，单独存储，不冒充 packId |
| pack_jobs | 选中分类、本游戏和语言、可见的去重卡包列表调用参数 |
| category_jobs | 同范围待展开的子类目；status=needs_expansion_adapter |
| pack_ids | pack_jobs 的唯一 packId 列表 |
| unknown_entries / metadata_conflicts | 未识别路由或重复 ID 元数据不一致情况 |
| complete | 仅表示目录抓取与解析完成，不代表卡牌或报价采集完成 |
| all_catalog_targets_resolved | 是否仍有待展开子类目或未解决目录项；不是卡牌采集完成标记 |

“近期更新”会重复引用正式分类里的卡包，队列只执行一次，但 memberships 保留全部来源。默认队列排除 mini_app_hidden 的条目以及 tcgsupply 等不属于当前游戏/语言的条目；这些仍完整保留在 raw_tree/packs 中。如果只选择某一分类，可见性按该分类内的条目判断，不借用其他分类的可见状态。

## 实测数据

用户提供的快照和独立请求解析得到：

- 6 个顶层分类、175 个条目。
- type=2 原始引用 157 条，去重后跨全部游戏共154个卡包身份。
- 本游戏 dgm/sc 可见卡包任务152个；另有隐藏/跨游戏条目保留但不入队。
- type=1 子类目入口18个，当前仍需取得其展开请求。
- BT-26：packId=100027；EX-12：packId=100026，均在近期更新和补充包中出现，队列中各一次。
- 选择 categoryId=58（构筑）：13个卡包任务、11个子类目任务。

38 项测试通过，覆盖真实快照、两种 type、跨游戏过滤、重复引用、隐藏条目、分类选择、错误 schema 及目录请求不带认证。两次 catalog 命令（全目录及58分类）已实际请求成功。

## 接下来的缺口

顶层目录层已打通。type=2 已可生成与成功小程序 POC 兼容的列表业务参数，但独立 HTTP 卡牌列表仍返回 MARKET_PERMISSION_DENY。type=1 的展开请求尚未捕获，不能声称已有所有叶子卡包；需要针对一个入口（如构筑下的子类目）观察真实请求。第二层卖家报价仍在本轮范围之外。
