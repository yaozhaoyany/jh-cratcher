# Python 独立采集：实施与阻塞清单

日期：2026-09-20。目标为完全脱离微信客户端；只覆盖卡包列表，不涉及第二层卖家报价。

2026-09-21 新增已完成的顶层目录功能：`catalog --game-key dgm`，按 game_key → categoryId → type 导航，独立 HTTP 无 Token 已实测成功。生成152个可见卡包任务和18个待展开子类目；见 [目录发现说明](目录发现-game_key到categoryId.md)。这不解除下述列表 HTTP 认证阻塞。

## 已实现的程序

`jh_collect.py` 使用 Python 3.10+ 标准库，无 pip 依赖、无 wx 对象、无 CDP、无微信进程依赖。

- `probe`：独立 GET 一页，报告 HTTP 状态与安全的业务错误码，核对卡包与响应结构。
- `http`：独立 HTTP 自动分页；每页校验并原子写入 JSON；同一输出文件加锁。
- `replay`：用已归档的 136 条记录和页数离线重建分页，用于验证程序逻辑。标记 mode=replay，不能当作实时采集成功。
- 支持隐藏输入 Token 或从指定环境变量读取，不把凭据写进结果或诊断。
- 错误、分页重复、错误卡包、版本 ID 重复、总数变化或不符时停止，complete=false，已完成页仍保存。
- 不跟随重定向、不对拒绝/限流做自动重试、不覆盖既有结果；Bearer 只发往 HTTPS。
- 当前是重新运行，不提供跨运行断点续采；会话更新由用户按已有方式提供 Token。

测试：15 项 unittest 通过；离线十页回放与原始归档的 cards、card_ids 完全一致。实际带 Token 独立调用尚未运行，不能宣称全自动链路已通。

后续更新：用户已于 2026-09-20 23:24（北京时间）执行带 Token 的 probe，返回 HTTP 400，Content-Type 为 text/plain，正文 26 字节；未取得卡牌 JSON。原诊断仅保存哈希，无法从中恢复错误文字，当前不能判断是认证、参数还是代理原因。已增加脱敏错误文字 error_text、Token 格式预检及明确的 authorization_sent 标记，20 项测试通过。旧字段 authenticated=true 仅代表发送了 Authorization，不代表服务端认证成功。下一步重新运行带 Token probe，读取具体错误文字。

## 实际独立网络测试

地址来自用户首屏响应的 path，而非猜测接口名。无凭据测试：

1. `http://api.jihuanshe.com/api/market/card-versions` 返回 301。
2. Location 指向 `https://api.jihuanshe.com/api/market/card-versions`。
3. HTTPS GET 使用 packId=100027、page=1、sorting_price_type=product、game_key=dgm、game_sub_key=sc。
4. 返回 HTTP 200，JSON 为 `code:200`、`error:MARKET_PERMISSION_DENY`、`msg:抱歉，无权限操作`，没有卡牌列表。

这证明地址可达、匿名调用被业务拒绝。HTTP 200 和 code=200 不能视为采集成功。不能仅凭匿名拒绝判断原因一定是缺少 Token，也不能认定带 Token 后必定成功。

本轮确认 Token 是此前从 Proxyman 观察正常小程序 API 请求取得；用户报告按约两个月更新。记录为用户已提供的使用条件，不是本程序验证过的有效期、刷新机制或微信外可用性。

## 按顺序解决的剩余事项

| 编号 | 问题 | 状态 | 具体下一步与通过标准 |
|---|---|---|---|
| 1 | URL 与网络可达 | 已解决 | HTTPS 地址实际返回 JSON |
| 2 | Token 来源和更新计划 | 用户已明确 | 正常抓包取得；约两个月更新；不再追问有没有 Token |
| 3 | Bearer 是否足够访问此列表 | 当前第一阻塞项 | 用有效 Token 运行 probe，返回目标 pack 与卡牌数组 |
| 4 | 实际请求方法、完整业务字段 | 部分确认 | 源码默认 GET；确认 getCardVersions 的 r、l，以及成功 HTTP 请求是否含 raw_data 或其他字段 |
| 5 | ft.encrypt / _9s7fcd 的作用 | 未确认，按第3项结果决定必要性 | 若 Token 仍被拒绝，查看 utils/util.js 中 apiHost、_9s7fcd 定义及对应正常请求；不先假设要破解 MMTLS |
| 6 | 原生 HTTP 返回结构 | 实时未确认 | 当前适配捕获云函数 envelope 及源码指向的直接 pagination body；以真实成功响应校准 |
| 7 | 微信关闭后仍可运行 | 未验证 | 用户正常退出微信后进行同样 probe；程序本身不启动或连接微信 |
| 8 | 全量独立采集 | 未验证 | 带 Token probe 成功后运行 http，10页/136版本/104卡牌；数据若有变化，以本次服务端总数与ID核对 |
| 9 | 长期运行与认证更新 | 待验证 | 按用户更新周期替换 Token；失效时错误退出，不无限重试；重启 Python 后可重新成功 |
| 10 | 生产运行稳定性 | 部分实现 | 已有超时、间隔、逐页落盘、输出锁、错误退出；调度、持续重试、历史差异和断点续采后续做 |
| 11 | 第二层卖家挂牌价格 | 本轮不做 | 第一层独立成功后再定位其独立请求及版本ID关联 |

最新进展：带 Token 请求已实际执行，仍收到 MARKET_PERMISSION_DENY，未取得数据。Token payload 声明 production、60天有效期且当前未过期；未验证签名。第3项结果为“当前简单 Bearer 明文请求未通过”，下一步转第4、5项获取实际 HTTP 调用上下文，见 [带Token验证记录](独立调用-带Token验证记录.md)。

2026-09-21 更新：已用用户抓包头重放 attributes，并对照无 Token 请求，两者均返回 []；相同抓包头用于列表仍被拒绝，使用 pack_id/language 参数名的单次映射实验也被拒绝。详见 [抓包重放对照结果](抓包请求重放-对照结果.md)。下一步仍是获取列表的实际调用配置，而非继续猜测请求头。

没有必要先实现所有潜在加密或签名。第3项成功，很多问题直接消失；第3项失败，再用正常成功请求对比定位缺失条件。

## 现在如何做下一项测试

在仓库目录的 PowerShell 中执行：

```powershell
.\collect.ps1 probe -PromptToken
```

提示 Token 时粘贴纯 Token 值（不要加 Bearer），按回车。输入不会显示。脚本只请求第一页，输出诊断文件位置。不要把凭据粘贴进聊天。

输入处理更新：现在也接受 `Bearer ...`、`Authorization: Bearer ...` 和一层匹配引号，会去掉这些明确的包装。其他异常会报告类别（内部空格、控制字符、非 ASCII/不可见字符、整段 JSON），不显示 Token 原文；同一命令最多允许三次输入。遇到终端粘贴控制字符，尝试右键粘贴或 Shift+Insert。格式检查失败未发送网络请求，不能判定服务端接受或拒绝 Token。三次失败会保存 request_sent=false 的本地诊断。更新后 24 项测试通过。

用户明确要求明文调试后，新增 `./collect.ps1 probe -DebugToken`：使用可见输入，把每次原始输入、格式检查结果和成功规范化后的 Token 写入与结果同目录的 `.token-debug.log`。控制字符按 JSON 转义保存，便于诊断；日志包含真实凭据，默认 runs 目录与 .log 均被 Git 忽略。普通响应诊断仍脱敏。此功能不验证 Token 服务端有效性。相关更新后 26 项测试通过。

`probe` 成功后，正常退出微信，再执行一次同样命令，用于验证无宿主依赖。随后执行全量：

```powershell
.\collect.ps1 http -PromptToken
```

或在已设置 Token 环境变量的终端中：

```powershell
.\collect.ps1 probe -TokenEnv JH_TOKEN
.\collect.ps1 http -TokenEnv JH_TOKEN
```

`collect.ps1` 优先查找本机 Codex 自带 Python；也可用 `-PythonExe` 指定安装的 Python。输出保存在 runs（gitignore），避免每次运行污染仓库。脚本不包含凭据默认值。

直接 Python 命令为：

```text
python jh_collect.py probe --url https://api.jihuanshe.com/api/market/card-versions --prompt-token --out runs/probe-auth.json
python jh_collect.py http --url https://api.jihuanshe.com/api/market/card-versions --prompt-token --out runs/BT26-live.json
python jh_collect.py replay --out runs/BT26-offline.json --interval 0
python -m unittest discover -s tests -v
```

输出路径已存在时程序拒绝覆盖，换一个新文件名即可。进程被强杀可能残留 .lock；先确认没有运行中的任务，再处理该锁。模式为 http 不代表成功，必须核对 complete=true、pack、页数及版本数。

## 资料与判断依据

- 本仓库 evidence-cloud-wrapper.js：n(l,r,...) 设置 Authorization Bearer，但生产 ft 路径发送 raw_data，云函数路径另外添加 token/env。
- Python HTTP 实现参考：https://docs.python.org/3/library/urllib.request.html
- 当前选择 Python 是为了独立运行、部署与文件处理；将 wx.cloud.callFunction 原样翻译成 Python 并不会自动获得微信运行时的能力。
