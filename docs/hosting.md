# 联机服务与部署

## 选择入口

| 入口 | 大厅与匹配 | 赛车数据 |
| --- | --- | --- |
| 中国大陆 Makers 版 | 项目内云函数及 Blob 强一致读写 | 优先 WebRTC 直连，失败时尝试双方启用的华为国内中转，最后尝试 Render 新加坡 WebSocket 中转 |
| GitHub Pages 在线版 | 托管的公共目录 | PeerJS 信令，WebRTC 直连 |
| 独立 Node 服务 | 进程内公共目录 | 同一台服务器转发 WebSocket |
| 手机辅助（局域网包） | 仅公网好友房 | 电脑与手机在可信 Wi-Fi 内转发，手机用 WebRTC 与异地好友连接 |
| 局域网包 | 本地目录，转发与直连分开匹配 | 默认电脑转发，可选局域网 WebRTC |
| 直接打开离线 HTML | 无公共目录，可用好友房 | 有外网时尝试 WebRTC |

同一局比赛要使用相同的入口和版本。大厅服务独立于玩家页面。每局由一名玩家的浏览器运行比赛模拟，房主关页会终止该局，其他房间不受影响。直连有可能受限于双端的网络环境，转发模式能避开对 WebRTC 和公共信令的依赖。客户端模拟不适合用作有奖金的比赛裁决。

### 会话与隐私

- 进入大厅后才登记大厅会话。服务分开统计浏览、排队、公开房和其他在线玩家。大厅在线数字按页面会话计算，好友在线状态单独更新。进入好友房或开赛后不会在公开列表展示房间。房间号仅用于邀请，请勿作为密码使用。
- 公开房会展示房主昵称、房号、赛道、圈数与人数。匹配组使用独立的随机凭证，未分配到该组的玩家拿不到凭证。排队时可选不限赛道，等到至少两人后自动组房。房主确认连接后有 5 秒补位窗口，最多 6 人。进入比赛后不再补位。
- 客户端按顺序号上报，过期或取消的旧心跳不能覆盖后来的操作。快赛排队租约为 9 秒，其他租约 25 秒。活跃状态过期后在下一次请求清理，服务会短时间保留序号以拒绝迟到的请求。数据库快照可能保留到下一次写入。不要记录凭证、完整请求体、邀请链接或实时比赛包。
- 直连玩家可能互见网络地址。使用转发时服务器会处理双方的网络地址和比赛包。名片会同步一项最佳单圈及对应赛道，改装、键位、完整成绩档案和幽灵存档留在浏览器。

### 好友服务

好友功能通过同源 `POST /lumen/directory` 的 `social` 操作提供。两位车手应使用同一站点和联机模式。GitHub Pages 静态站、离线 HTML 和仅中转模式都不提供此接口。需要好友名片和邀请时，请一起打开[大陆版](https://race.zjxlink.cn/)，或使用下列同源部署。

| 部署方式 | 数据保存方式与限制 |
| --- | --- |
| 腾讯云 Makers | 复用现有云函数和 `lumen-lobby` 存储，在 `social-v1/` 下单独保存好友快照。凭证仅保存 SHA-256 指纹。 |
| 独立 Node 服务 | 通过同源 `self` 或 `dual` 模式提供。重启会清空进程内的车手 ID、好友关系、邀请和点赞。 |
| 局域网包 | 电脑转发和局域网直连各用独立的内存目录，服务重启后需要重新加好友。两种模式均通过明文 HTTP 传送身份凭证和好友信息，仅限可信网络，禁止公网端口映射。 |

首次点击头像、打开好友栏或进入联机大厅时，浏览器会在支持好友功能的站点启用同步。之后打开同一站点会恢复同步。身份凭证保存在浏览器本地，只发送给同源目录。清除站点数据、切换浏览器或退出无痕窗口可能丢失身份，公开的 8 位 ID 不能用于找回。请勿记录完整请求体或分享本地存储内容。

持有完整车手 ID 的玩家可以查看昵称、头像、赛车、获赞数和最佳单圈。好友可查看在线状态并邀请空闲车手，邀请包含六位房间码、赛道和圈数，30 秒后过期。屏蔽会移除好友关系、双方的申请和邀请，历史点赞保留且同一身份不能重复计数。最近同场列表由浏览器保存，最多 12 人。同场车手之间会交换公开 ID 和头像编号，不能用昵称、ID 或客户端上报的成绩验证真实身份或裁决赛事。

每个目录最多保留 1,024 份名片，连续 90 天未活跃的档案在后续写入时清理。每人最多有 32 位好友、32 个屏蔽名额，收到和发出的待处理申请各限 16 条。服务限制查询、申请、邀请和点赞频率。在线状态最多保留 75 秒，页面隐藏或正在比赛时暂停定时查询，因此好友状态可能滞后。

Makers 对资料和状态未变、距上次写入不足 28 秒的普通同步优先只读。查询和更新仍会消耗云函数及 Blob 免费额度。部署前核对项目套餐和用量，额度耗尽或服务繁忙时可改用房间码。GitHub Pages 的自动发布不会更新腾讯云，需单独上传同一版本的 Makers 包。

运行 `npm run build` 后用 `npm run test:social` 在本机验证桌面与模拟手机的好友邀请、联机和赛后互动。设置环境变量 `SOCIAL_LAP=1` 可跑完整一圈。正式站验收时请使用两个独立的浏览器环境，同一浏览器的普通标签页通常共享身份。

## 腾讯云 Makers 大陆版

在 Node.js 24 环境中运行 `npm ci` 和 `npm run build:makers`，将生成的 `dist/lumen-makers.zip` 直接上传至 Makers。选择已备案域名对应的中国大陆可用区。压缩包包含网页、局域网联机包、静态健康标记和同源的 `/lumen/directory` 云函数，无需填写数据库密码或在网页中添加 API 密钥。SDK 仅在云函数中使用项目自动下发的凭证。

- 默认公开地址为 `https://race.zjxlink.cn`。部署到其他域名时，构建前将 `LUMEN_MAKERS_ORIGIN` 设为自己的 HTTPS 源地址，不含路径或末尾斜线。云函数在平台内部转发时也会校验页面来源。
- 在 Makers 中添加域名，按控制台返回的记录完成 DNS 验证和 CNAME 解析，启用免费 HTTPS。验证 `/healthz.json` 和首页后，再用两个浏览器实际组队，确认目录写入与玩家直连均可用。
- 每个项目独享大厅。Makers 版不访问海外试玩版目录。直连依赖公共信令。大陆线上版本给直连受限的玩家启用了中转。
- 仅浏览大陆版大厅时，活跃页面每约 15 秒刷新一次，闲置 30 秒后改为约 17 秒，90 秒后暂停。可手动刷新。列表不会即时反映刚建的房间。匹配队列独立保活。加载、比赛和结算阶段撤下目录登记，返回房间后恢复。大厅人数不含比赛中的车手。
- 进入大厅后，匹配、房间保活和状态查询会消耗云函数与 Blob 操作额度。静态流量和动态操作的计费规则不同。定期查看 Makers 工作空间的用量，尤其是 Blob 复杂操作和云函数调用次数。免费版适合小范围测试，额度耗尽可能中断相应功能，未提供可用性保证。
- 直接上传的项目与 GitHub Pages 独立发布。升级时重新构建 ZIP，上传到原项目，并在域名下复测。回滚时选择上一次通过验收的部署。

## 部署可选的 WebSocket 中转服

使用 Node.js 24 或更新版本。运行下列命令先在本机验收。

```sh
npm ci
npm run verify
PUBLIC_ORIGIN=http://127.0.0.1:8787 npm start
```

浏览器打开 `http://127.0.0.1:8787/`，或用 `npm run test:lobby` 启动临时服务，自动测试六人加入和快速匹配。PowerShell 用 `$env:PUBLIC_ORIGIN='http://127.0.0.1:8787'` 设置环境变量。

### 选择传输方式

- `LUMEN_SERVER_MODE=self` 为默认值，同一服务提供游戏、大厅和中转。客户端只走 WebSocket。
- `LUMEN_SERVER_MODE=dual` 提供游戏、大厅和中转。房主同时登记两条线路。客人优先直连，直连不可用时立即尝试中转，等待 3.5 秒仍未连通时并行尝试中转。第一条连通的线路负责入房。已经开始的比赛在原线路上尝试断线重连。
- `LUMEN_SERVER_MODE=relay` 仅开放 `/healthz` 和 `/lumen/relay`。将 `PUBLIC_ORIGIN` 设为中转服务的 HTTPS 源，例如 `https://relay.example.com`，并在 `EXTRA_ORIGINS` 中列明游戏网页的 HTTPS 来源。部署平台如需监听所有网卡可设 `HOST=0.0.0.0`，由 HTTPS 网关控制访问。

若游戏网页与中转分开部署，在构建游戏时设置 `LUMEN_RELAY_ORIGIN=https://relay.example.com`，运行 `npm run build` 或 `npm run build:makers`，再发布生成物。地址必须是受控的 HTTPS 源，不含路径、凭证或末尾斜线。邀请链接无法修改中转地址。公网中转可见比赛报文和连接地址，部署前请说明数据流向与流量费用。

### 大陆版中转配置

大陆站使用 Render 新加坡 Free Web Service，构建命令为 `npm ci --omit=dev --ignore-scripts --no-audit --no-fund`，健康检查路径为 `/healthz`。启动命令如下。

```sh
PUBLIC_ORIGIN="$RENDER_EXTERNAL_URL" HOST=0.0.0.0 EXTRA_ORIGINS=https://race.zjxlink.cn LUMEN_SERVER_MODE=relay npm start
```

只在打包大陆站时注入中转地址。保持通用变量 `LUMEN_RELAY_ORIGIN` 未设置，GitHub Pages 与下载包不接入此中转。关闭自动部署，更新中转程序时在无比赛时段手动发布。仅更新页面时，无需重启中转。

```sh
LUMEN_MAKERS_RELAY_ORIGIN=https://lumen-circuit-relay.onrender.com npm run build:makers
```

- 房主向中转登记房号，使用独立的随机密钥。大厅会话凭证留在腾讯云与客户端。未启用华为时客人按双通道规则入房，直连时不转发比赛帧，房内可同时容纳直连和中转玩家。
- [Render 免费实例](https://render.com/docs/free)闲置 15 分钟后可能休眠，首次连接可能耗时约一分钟。仅在玩家主动使用时连接，不做定时唤醒。中转玩家的输入等待上限为 1.2 秒，预测回放保留 2.2 秒，直连窗口保持不变。高延迟时对方车辆的位置仍会滞后。
- 保持免费实例且不绑定付款方式。用量超过工作区的[免费出站流量](https://render.com/docs/outbound-bandwidth)可能暂停服务。需停用中转时取消 `LUMEN_MAKERS_RELAY_ORIGIN` 并重新构建发布，存量页面需刷新。

### 华为国内中转

此集成仅用于已开通联机对战服务的独立 Web 游戏项目。[官方 SDK](https://developer.huawei.com/consumer/cn/doc/AppGallery-connect-Library/gameobe-sdkdownload-jssdk-0000001226603167/) 、账号和密钥均不属于本仓库。先核对[免费政策](https://developer.huawei.com/consumer/cn/doc/games-guides/gameobe-pricing-0000002361670420/)和服务开关，仍需考虑腾讯云的云函数、存储操作额度。禁止用已开通计费的环境进行无预算压测。

1. 在腾讯云的函数运行环境配置 `LUMEN_GOBE_APP_ID`、`LUMEN_GOBE_CLIENT_ID`、`LUMEN_GOBE_CLIENT_SECRET`。不要提交或打包密钥。仅使用独立联机项目的 SDK 凭证。客户端初始化需要[项目级接入令牌](https://developer.huawei.com/consumer/cn/doc/games-guides/games-appendix-token-0000002304569840/)，浏览器使用者可以读取该令牌。同源校验不等于身份认证。若凭据还可操作其他业务，禁止启用。确认项目只提供此游戏的联机功能后，运行环境设置 `LUMEN_GOBE_ENABLE=web-only`。
2. 将构建环境变量 `LUMEN_GOBE_ZIP` 指向华为原版 14.0.1.301 JS SDK 压缩包。保留上面的 `LUMEN_MAKERS_RELAY_ORIGIN`。运行 `npm run build:makers`，脚本会核对官方 SHA-256 后把 JS 及同源云函数加入大陆版。构建时还会把本地适配器与压缩包里的 `GOBE.d.ts` 对照检查，并验证云函数缺少配置时拒绝提供凭据。请核对[官方下载页的开源软件说明](https://developer.huawei.com/consumer/cn/doc/AppGallery-connect-Library/gameobe-sdkdownload-jssdk-0000001226603167/)和[联机对战 SDK 隐私声明](https://developer.huawei.com/consumer/cn/doc/games-guides/gameobe-sdksecurity-js-0000002395190653/)。未指定 ZIP 时不加载 SDK、不发布华为接口。移除变量后重新打包可回退。
3. 运行 `node tests/makers-gobe.mjs`，用桌面和手机视口检查实际 SDK 的加载及拒绝授权后的请求情况。此测试拦截网络请求，不使用真实凭据。在预览环境分别验证拒绝授权、同意、未配置凭据、信令失败、混合房间和比赛结束。默认不会在浏览大厅时加载 SDK。允许后房主同时登记华为房间及备用中转。跨平台映射使用 90 秒租约，每 30 秒续约，公开房和快赛查找时还会核验大厅中的房主身份。原始大厅会话令牌和快赛组密钥不会发送到华为。
4. 客人会给 WebRTC 3.5 秒优先时间，接着尝试华为，给予华为 7.5 秒优先时间后可并行尝试备用线路。明确失败时提前尝试下一条。首条完成连接的线路负责入房，华为还需原房主回包确认。切换发生在入房期间，比赛中按原线路重连。房间码不是口令，仅向好友分享。
5. 运行 `npm run test:domestic`，本机使用仿真 SDK，注入单向 30 毫秒延迟。每个房间丢弃一名玩家的首份结算末片，核对补发后 30 名车手的成绩。该测试不能证明公网容量或延迟。请用两个设备在不同网络进行私房赛，先检查双方房间顶部显示的线路。验证国内中转时，至少有一方需无法使用 WebRTC，且双方都允许加载 SDK。记录赛中往返延迟的中位数和第 95 百分位，单独报告开局耗时与重连次数。

### 本地负载验证

执行 `npm run test:stress`。脚本只启动本机临时服务，运行 30 份独立客户端逻辑、真实驾驶模拟与 WebSocket 传输。5 个六人房间各跑白帆港一圈，分别中断一名房主和其余四个房间的一名客人，验证重新同步、名次、完赛和资源释放。可用 `npm run test:stress -- --uncompressed` 对比不压缩时的下行字节数。

一次本机运行中，30 人全部完赛，14,064 份输入和 14,073 份状态均送达，9 个受影响的客人均恢复同步。合计下行约 11.2 MB。计数取本机 WebSocket 连接读取的字节，不包含公网 TLS、重试与其他业务开销。赛道、圈数、网络质量和玩家人数会改变结果。这项测试不衡量公网延迟、云服务容量或免费额度可用性。

### 常驻运行

在有现成 Linux 主机的情况下，可以把构建后的项目置于 `/opt/lumen`，使用单独的非特权账户 `lumen`，在系统服务里设置正确的 Node 路径与域名。运行时需要 `ws`、`signal.mjs`、`server/*.mjs`、`src/catalog.ts` 和 `dist/逐光环线.html`。示例单元文件如下。

```ini
[Unit]
Description=Lumen Circuit
After=network.target

[Service]
Type=simple
User=lumen
WorkingDirectory=/opt/lumen
Environment=PUBLIC_ORIGIN=https://race.example.com
Environment=HOST=127.0.0.1
Environment=PORT=8787
ExecStart=/usr/bin/node server/start.mjs
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
```

在系统中保存为 `/etc/systemd/system/lumen.service` 后，执行 `sudo systemctl daemon-reload` 和 `sudo systemctl enable --now lumen`。仅让反向代理连接 8787。以下为已有 Caddy 服务的一条独立站点配置，域名需替换为自己的主机名。

```caddyfile
race.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8787
}
```

代理应保留原始 Host 和 WebSocket 升级，提供有效证书。按来源做流量和请求限速。默认只允许同源页面发起大厅和联机请求。若确需跨站调用，`EXTRA_ORIGINS` 可填逗号分隔的完整 HTTPS 来源，同时为游戏页面设置 `<meta name="lumen-server" content="https://race.example.com">`。受信任的来源必须由自己控制。不要直接对公网开放 `phone.mjs` 或开发服务器。

### 运行检查

1. 在公网和代理所在机器分别请求 `/healthz`，应收到 HTTP 200 和 `ok`。用独立的外部监控检查 HTTPS 状态、证书和延迟。
2. 用两个不同网络的设备打开同一域名，建公开房并加入，确认显示「服务器中转」，能开赛、重连、结算。核对反向代理是否支持 `/lumen/relay` 的长连接和 `/lumen/directory` 的 POST。
3. 单进程的上限是 256 个在线会话、128 个转发房间与 256 条转发连接。上限是资源保护阈值，实际承载量还要看带宽、延迟和服务器。服务重启会清空目录及转发连接。升级前先等已开赛房间结束，不要对多个互不共享状态的实例做随机分流。
4. 遇到故障用 `systemctl status lumen` 和 `journalctl -u lumen` 检查启动错误。回滚前保留上一版的代码、依赖和 HTML，整体切回同一版再重启。
