# 联机服务与部署

## 选择入口

| 入口 | 大厅与匹配 | 赛车数据 |
| --- | --- | --- |
| GitHub Pages 在线版 | 托管的公共目录 | PeerJS 信令，WebRTC 直连 |
| 独立 Node 服务 | 进程内公共目录 | 同一台服务器转发 WebSocket |
| 局域网包 | 本地目录，转发与直连分开匹配 | 默认电脑转发，可选局域网 WebRTC |
| 直接打开离线 HTML | 无公共目录，可用好友房 | 有外网时尝试 WebRTC |

同一局比赛要使用相同的入口和版本。大厅服务独立于玩家页面。每局由一名玩家的浏览器运行比赛模拟，房主关页会终止该局，其他房间不受影响。直连有可能受限于双端的网络环境，转发模式能避开对 WebRTC 和公共信令的依赖。客户端模拟不适合用作有奖金的比赛裁决。

### 会话与隐私

- 进入大厅后才开始报告在线状态。服务分开统计浏览、排队、公开房和其他在线玩家。在线数字按页面会话计算。进入好友房或开赛后不会在公开列表展示房间。房间号仅用于邀请，请勿作为密码使用。
- 公开房会展示房主昵称、房号、赛道、圈数与人数。匹配组使用独立的随机凭证，未分配到该组的玩家拿不到凭证。排队时可选不限赛道，等到至少两人后自动组房。房主确认连接后有 5 秒补位窗口，最多 6 人。进入比赛后不再补位。
- 客户端按顺序号上报，过期或取消的旧心跳不能覆盖后来的操作。快赛排队租约为 9 秒，其他租约 25 秒。活跃状态过期后在下一次请求清理，服务会短时间保留序号以拒绝迟到的请求。数据库快照可能保留到下一次写入。不要记录凭证、完整请求体、邀请链接或实时比赛包。
- 直连玩家可能互见网络地址。使用转发时服务器会处理双方的网络地址和比赛包。浏览器里的改装、键位、纪录和幽灵存档不会上传到目录。

## 部署可选的 WebSocket 中转服

使用 Node.js 24 或更新版本。运行下列命令先在本机验收。

```sh
npm ci
npm run verify
PUBLIC_ORIGIN=http://127.0.0.1:8787 npm start
```

浏览器打开 `http://127.0.0.1:8787/`，或用 `npm run test:lobby` 启动临时服务，自动测试六人加入和快速匹配。PowerShell 用 `$env:PUBLIC_ORIGIN='http://127.0.0.1:8787'` 设置环境变量。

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
