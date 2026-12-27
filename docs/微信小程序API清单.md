# 集换社微信小程序 API 清单

按本仓库采集脚本、历史快照和小程序观察记录整理。以下 3 个接口已由项目在微信内主动调用并校验结果。另有 1 个公开目录由采集器直接下载，6 个业务接口只在小程序页面操作中观察到。

| 需要的数据 | 已实现的入口 | 从哪里取结果 |
| --- | --- | --- |
| 卡包中的商品、版本和两种价格 | 云函数 `getCardVersions` | `result.data.data[]` |
| 卖家订单列表 | GET `/api/market/sellers/orders` | 响应体的 `data[]` |
| 每笔订单的商品、费用与数量 | GET `/api/market/sellers/orders/{order_id}` | 响应体的 `order_products[]` 和金额字段 |
| 游戏目录、类目、卡包编号 | 静态 GET `category_tree` | 各分类的 `packList[]` |

**示例约定**　GET 无 JSON 请求体，下文用 JSON 表示查询参数。云函数示例给出 `wx.cloud.callFunction` 的入参，列出的 HTTPS 地址是小程序代码中关联的 HTTP 路径，不能当作云函数的公开调用地址。尖括号表示运行时值，示例不包含真实凭据或订单号。

## 一、已通过微信实现并验证

### 1. 卡包商品、卡牌版本与价格

微信入口为 `wx.cloud.callFunction`，函数名为 `getCardVersions`。关联路径为 `GET https://api.jihuanshe.com/api/market/card-versions`。独立 HTTP 测试得到 HTTP 200 和业务错误 `MARKET_PERMISSION_DENY`，实际采集走云函数。

以数码宝贝简中 BT-26 第 1 页为例。

```json
{
  "name": "getCardVersions",
  "data": {
    "packId": 100027,
    "page": 1,
    "sorting_price_type": "product",
    "game_key": "dgm",
    "game_sub_key": "sc",
    "t": "<运行时整数时间戳>",
    "veary": "<运行时动态值>",
    "token": "<当前登录会话令牌>",
    "env": "production"
  }
}
```

- 采集脚本在每页请求时由小程序工具函数提供动态字段和环境值。`page` 从 1 到 `result.data.last_page`，卡包信息在 `result.headers.pack`。
- 版本按 `card_version_id` 去重。一个 `card_id` 可对应多个版本，每个版本分别返回最低价 `min_price` 和集换价 `avg_price`。两种价格来自同一次请求。集换价的计算口径未确认。
- 历史验证中，BT-26 共 10 页、136 个版本。EX-13（`packId=100028`）共 11 页、164 个版本，两个价格字段均无缺失。

页面还调用过同名云函数按类目查询。以下是该次观察保留的业务字段，使用 `categoryId` 代替 `packId`。自动采集器仍按卡包校验和保存。

```json
{"name":"getCardVersions","data":{"game_key":"ygo","game_sub_key":"sc","categoryId":5750,"page":1}}
```

依据见[采集脚本](../scripts/devtools/08-auto-collect.js#L59)、[云函数参数记录](调试进度与恢复指南.md#成功云调用的参数)、[价格验证](EX13市价采集.md)。

### 2. 卖家订单列表

`GET https://api.jihuanshe.com/api/market/sellers/orders`

```json
{
  "token": "<当前登录会话令牌>",
  "page": 1,
  "status": "complete,cancel,waiting_to_confirm,waiting_to_pay,waiting_to_send,waiting_to_receive,waiting_to_refund,waiting_to_return_goods"
}
```

`status` 是页面“全部”对应的单个逗号分隔字符串。自动导出脚本逐页读取当前账号可见的订单，核对 `current_page`、`last_page`、`total`，从 `data[]` 获取 `order_id`、`order_uuid`、`status`、`created_at` 等字段。

日报在本地按 `created_at` 筛选北京时间前一天 14:05（含）至当天 14:05（不含）。请求中没有起止时间参数。

### 3. 卖家订单详情

`GET https://api.jihuanshe.com/api/market/sellers/orders/{order_id}`

```json
{"token":"<当前登录会话令牌>"}
```

将路径中的 `{order_id}` 替换为列表返回的数字 ID。展示编号 `order_uuid` 不参与拼接。响应含 `product_price`、`shipping_price`、`handling_fee`、`actual_total_price` 和 `order_products[]`。导出文件将商品明细保存到 `items[]`。

首次完整验证读取 1 页列表和 3 笔详情。两个订单接口均由当前自动化脚本传入会话令牌。依据见[调用参数](../scripts/run-order-export.mjs#L23)、[分页与详情读取](../scripts/devtools/11-export-orders.js#L31)、[验证记录](卖家订单调试.md#首次订单导出完成)。

## 二、采集器直接读取的公开目录

`GET https://m-static-src.jihuanshe.com/configs/category_tree/{catalog_file}?time={当前毫秒时间戳}`

示例为 `https://m-static-src.jihuanshe.com/configs/category_tree/category_tree_dgm_sc_v2.json?time=1789940960762`。查询参数为 `{"time":1789940960762}`，无需登录。小程序也会读取此类目录。

以 [collection-config.json](../collection-config.json) 的 `catalog_file` 为准。部分文件省略语言或游戏名，不能直接拼接游戏和语言。

| 品类 ID | 目录文件 |
| --- | --- |
| dgm_sc | category_tree_dgm_sc_v2.json |
| dgm_default | category_tree_dgm_v2.json |
| gundam_sc | category_tree_gundam_sc_v2.json |
| gundam_jp | category_tree_gundam_jp_v2.json |
| ygo_sc | category_tree_ygo_sc_v2.json |
| ygo_ocg | category_tree_ocg_v2.json |
| op_sc | category_tree_op_sc_v2.json |
| op_default | category_tree_op_v2.json |
| lol_default | category_tree_lol_v2.json |
| vg_sc | category_tree_vg_sc_v2.json |
| vg_default | category_tree_vg_v2.json |

`type=2` 条目直接提供 `packId`。`type=1` 指向子类目，当前自动采集使用已核对的子包 ID。见[目录下载](../scripts/collect-auto.mjs#L83)、[卡包匹配](../scripts/pack-resolver.mjs)、[简中子包记录](../data/catalog/ygo-sc-ordinary-child-packs.json)。

## 三、页面发出过请求，项目未自动采集

下表只列观察到的业务参数或从页面调用代码核对的查询字段。观察器只保留部分字段，云函数示例省略公共动态参数和登录信息。回调记录本身不能证明业务结果完整。

| 用途 | 微信入口与对应地址 | 参数示例 | 已知结果 |
| --- | --- | --- | --- |
| 子类目下的卡包 | GET `https://api.jihuanshe.com/api/market/packs/get-packs-by-parent-category-id` | `{"game_key":"ygo","category_id":5750}` | 观察到 100007、100006、100005 等子包 ID |
| 卡包详情 | 云函数 `findPack`，关联 `https://api.jihuanshe.com/api/market/packs/100005` | `{"name":"findPack","data":{"game_key":"ygo","game_sub_key":"sc","pack_id":"100005"}}` | 返回“炽热支配”等信息 |
| 商品列表 | 云函数 `getProducts`，关联 `https://api.jihuanshe.com/api/market/products` | `{"name":"getProducts","data":{"game_key":"ygo","game_sub_key":"sc","page":1}}` | 有回调，未验证商品明细和总量 |
| 卡包或搜索筛选属性 | GET `https://api.jihuanshe.com/api/market/attributes` | `{"game_key":"ygo","language":"sc","type":"card_versions","pack_id":"100005"}` 或 `{"game_key":"ygo","language":"sc","type":"search"}` | 另一次独立 HTTP 测试用 dgm/sc、100027，返回 `[]` |
| 当前账号信息 | GET `https://api.jihuanshe.com/api/market/auth/getUserInfo` | `{"token":"<当前登录会话令牌>"}` | 观察到账号字段结构 |
| 当前账号统计 | GET `https://api.jihuanshe.com/api/market/auth/getUserInfoNumbers` | `{"token":"<当前登录会话令牌>"}` | 观察到购物车数量、卖家待发货数等字段 |

注意字段拼写。卡牌版本列表用 `packId` 或 `categoryId`，子包列表用 `category_id`，卡包详情与筛选属性用 `pack_id`。属性查询的 `language` 可能与 `game_sub_key` 不同，例如游戏王日文两者分别为 `jp`、`ocg`。

依据为[品类观察脚本](../scripts/devtools/09-observe-categories.js)、[订单观察脚本](../scripts/devtools/10-observe-orders.js)、[属性请求记录](抓包请求重放-对照结果.md)及本地 `runs/category-observer-*.json`、`runs/order-observer-*.json`。云函数对应路径及账号查询参数从本地归档 `runs/no-debugger-research/api_apilogic.js` 和 `utils_util.js` 核对。统计上报 `https://stat.jihuanshe.com/sync_xcx` 只记录到字符串类型，未保留内容，不计入业务采集。

## 四、微信内试过但未取得业务数据

| 尝试过的请求 | 查询参数示例 | 历史结果 |
| --- | --- | --- |
| GET `https://api.jihuanshe.com/api/market/cards/500696` | `{"card_id":500696,"game_key":"dgm","game_sub_key":"sc","token":"<当前登录会话令牌>"}` | HTTP 200，`MARKET_PERMISSION_DENY` |
| GET `https://api.jihuanshe.com/api/market/card-versions/base-info/503111` | `{"card_version_id":503111,"game_key":"dgm","game_sub_key":"sc","token":"<当前登录会话令牌>"}` | HTTP 404 |

见[两次微信普通 HTTP 请求记录](去调试器-结构化入口调查.md#本轮证据)。当前采集价格不依赖这两个接口。
