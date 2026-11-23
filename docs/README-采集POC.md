# 集换社卡包列表采集 POC 记录

记录日期：2026-09-20（北京时间）。范围：第一层 packId → card_id / card_version_id；未执行第二层卖家挂牌价格采集。

## 结论与证据

用户已在现有微信小程序调试环境中成功执行分页脚本，并上传最终结果。当前会话对 JSON 做了实际解析与数量核对。

| 项目 | 实际结果 |
|---|---|
| packId | 100027 |
| 卡包 | BT-26 / TIMELESS BONDS |
| 分页 | 1～10 页，前 9 页各 15 条，第 10 页 1 条 |
| 接口 total | 136 |
| 导出版本记录 | 136 |
| 唯一 card_version_id | 136 |
| 唯一 card_id | 104 |
| 缺失 ID | 0 |
| card_ids 与 cards 的 ID 集合差异 | 空集 |
| complete | true |

注意：早期讨论目标是 EX-12，但本次实际参数与响应确认的是 BT-26，不能把本成果写成 EX-12 成功。全量指本次 getCardVersions 筛选条件下报告的全部记录，不包括已隐藏、下架或其他接口中的数据。单次数量核对不是服务端事务快照保证。

## 文件索引

- [`01-capture-context.js`](../scripts/devtools/01-capture-context.js)：断点暂停时保存运行环境和完整发送参数；成功 POC 的逻辑。
- [`02-collect-pages.js`](../scripts/devtools/02-collect-pages.js)：成功 POC 分页脚本，保留原逻辑。
- [`03-export-result.js`](../scripts/devtools/03-export-result.js)：导出命令，补充 complete 检查；不是独立 Node.js 程序。
- [BT26-card-versions.json](../data/poc/BT26/BT26-card-versions.json)：用户实际采集的最终结果。
- [BT26-card-ids.json](../data/poc/BT26/BT26-card-ids.json)：从最终结果提取的 104 个唯一 card_id。
- [evidence-cloud-wrapper.js](../data/poc/BT26/evidence-cloud-wrapper.js)：用户提供的 api/cloud.js，作为代码分析依据。
- [evidence-first-page.json](../data/poc/BT26/evidence-first-page.json)：用户提供的完整首屏云函数返回。
- `下一阶段-自动化路线.md`：后续路线、边界和待验证项。

## 已知环境与未知环境

用户已确认本次成功运行环境为 Windows，调试工具为 WMPFDebugger，DevTools 地址为 `devtools://devtools/bundled/inspector.html?ws=127.0.0.1:62000`，对应 CDP 地址 `ws://127.0.0.1:62000`。微信版本、小程序运行组件版本、调试工具版本仍未记录。历史分享记录曾涉及 macOS 微信 4.1.13，不适用于推定本次版本。

本记录从“已经能在 Sources 调试小程序逻辑代码”的状态开始，不声称完成或验证了调试工具安装、版本适配或端口连接。

## 代码层级与参数

在用户提供的 api/cloud.js 中，cloudRequest 的变量为：

- t：原始业务参数。
- e：云函数名称。
- r：HTTP 路径。
- l：HTTP 方法。

本次业务参数：

```json
{"packId":100027,"page":1,"sorting_price_type":"product","game_key":"dgm","game_sub_key":"sc"}
```

封装代码会把业务参数与 `_9s7fcd()` 返回字段合并，再附加 token、env；custom 环境还有 customApiHost。`_9s7fcd()` 的实现未在本会话提供，字段用途及有效期不能猜测。

顶层云函数包装器实际调用：

```javascript
wx.cloud.callFunction({ name: a, data: o });
```

此处局部 a 是函数名，局部 o 是最终发送参数。它与模块外层同名变量不同，必须选中正确调用帧。

返回后：

```javascript
return n = t.sent, t.abrupt("return", n);
```

本次捕获的 n 是含 errMsg、result、requestID 的完整对象。字段路径：

```text
n.result.data.data          卡牌版本数组
n.result.data.current_page  当前页
n.result.data.last_page     最后页
n.result.data.total         版本记录总数
n.result.headers.pack       JSON 字符串形式的卡包信息
```

同 card_id 可以有多个版本。例如雏鸡兽 card_id=500576，普通版 card_version_id=502592，特典版为 502520。因此按 card_version_id 保留版本，再生成独立 card_id 集合。

## 完整操作流程

1. 登录微信，打开目标小程序及卡包，打开已可用的小程序逻辑层 DevTools。
2. Sources 搜索 `wx.cloud.callFunction`，打开 api/cloud.js 对应模块；必要时用 `{}` 格式化。
3. 在发送调用行打断点，正常打开 BT-26 触发请求。暂停后检查 a 为 getCardVersions，o.packId 为 100027。
4. Console 执行 `01-capture-context.js` 内容。输出“参数已保存，卡包：100027”。参数只保存在当前逻辑层内存，包含会话字段，不导出整个 params。
5. Sources 右侧 Breakpoints 取消发送与返回断点的勾选。此前异常暂停会停在 ft 未定义的回退路径；本次操作关闭 caught/uncaught exception 暂停，保留代码正常执行。
6. 若仍显示 Paused，点 ▶ Resume script execution。暂停提示消失，小程序恢复。不要刷新、退出微信或重启小程序。
7. 打开 Console，执行 `typeof globalThis.__cardListPOC`，应返回 object。
8. 执行 `({packId:globalThis.__cardListPOC.params.packId,callType:typeof globalThis.__cardListPOC.call})`，应得到 100027 和 function。undefined 表示上下文错误或对象丢失，先解决此问题。
9. 粘贴 `02-collect-pages.js` 全文，执行一次。不要重复提交；不要同时切换卡包。
10. 等待逐页日志与“采集完成”。Promise pending 是异步执行状态。
11. 执行 `03-export-result.js`。copy 返回 undefined 属正常行为，内容在剪贴板。
12. 粘贴到记事本，以 UTF-8 保存 JSON，再按上述数量标准核验。

这些脚本依赖 DevTools 中的 wx、globalThis 及当前会话，不能直接用 node 或 python 执行。

## 本次验证与限制

已验证：同会话内重复调用云函数、修改 page、10 页结构化读取、版本去重、总数核验、结果导出。不需要 OCR 或逐页界面滚动。

未验证：跨卡包、微信重启、登录刷新、参数有效期、长时间运行、异常恢复、CDP 外部控制、脱离微信 HTTP 调用。

原分页脚本只在内存保存部分进度；失败时 complete=false、日志报错，没有自动恢复；没有防重复运行锁、请求超时、取消开关或持久化检查点。这些应作为下一版工程化改进，不能宣称现版本已具备。

本次未保存完整请求认证参数。采集结果中虽有 min_price/avg_price 的原始样本，但精简导出未保留价格，未验证具体卖家挂牌接口。

归档时已对三份操作脚本执行 Node.js 语法检查。该检查不等于在 Node.js 中执行采集；01、02 的实际有效性来自用户本次小程序执行结果，03 新增完成检查尚未由用户另行执行。

