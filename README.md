# 逐光环线 · Lumen Circuit

**[在线试玩 · Play now](https://geekforgeai.github.io/lumen-circuit/?v=0.12.0)**　·　[下载电脑局域网联机包](https://geekforgeai.github.io/lumen-circuit/lumen-lan.zip)

15 辆赛车，14 条赛道，1 个漂移训练场。电脑用键盘，手机横屏触控。支持 2–4 人好友赛、六车竞速和计时挑战。

[![CI](https://github.com/geekforgeai/lumen-circuit/actions/workflows/ci.yml/badge.svg)](https://github.com/geekforgeai/lumen-circuit/actions/workflows/ci.yml)
[![Code license MIT](https://img.shields.io/badge/code-MIT-176655)](LICENSE)
[美术授权](ASSETS.md) · [驾驶指南](docs/driving.md) · [更新记录](CHANGELOG.md) · [参与开发](CONTRIBUTING.md)

## 🌐 About (English)

**Lumen Circuit** is an HTML5 arcade racer with 15 cars and 14 circuits. Race with 2–4 friends online via WebRTC or over local Wi-Fi using a computer as a relay. Race five AI drivers or chase your own ghost offline. Keyboard and touch controls are supported.

- 🚀 Quick start: Node.js 24 — `npm ci && npm run dev` (see below)
- 📱 To host a LAN game, extract the [LAN package](https://geekforgeai.github.io/lumen-circuit/lumen-lan.zip) and run `node phone.mjs` with Node.js 24 or later. Everyone opens the same local URL.
- 📄 Code: MIT (see LICENSE); game artwork all rights reserved (see ASSETS.md)

在「我的车库」选车，点「改装车库」更换车漆、拉花、轮毂、尾翼和喷焰。「保存改装」会装备这辆车，好友也能看到。外观逐车保存，不改变性能和纪录。

首次体验腾空喷，推荐星鳐 81 跑云海天梯。起跑直行驶过蓝色跳台，离地后松开再按油门，落地再松按一次。手机在两个时机各点一次「小喷」。

在「选择赛道」中切换六车竞速或计时挑战。下次进入大厅，可直接用上次选择的车和赛道开跑。

| 赛道 | 难度 | 主路单圈 | 跑法 |
| --- | --- | ---: | --- |
| 星潮大桥 | ★ | 2.68 km | 大半径缓弯，长直道接氮气 |
| 白帆港 | ★★ | 2.02 km | 驾驶海风 07 熟悉首个右弯，出弯反打接双喷 |
| 晴橘海湾 | ★★ | 2.30 km | 起步靠右，沿花架直穿海湾，汇合后准备右转 |
| 落日货港 | ★★★ | 2.39 km | 过货船后选线，左侧宽路留出漂移空间，右侧穿集装箱走内线 |
| 金沙古城 | ★★★ | 2.97 km | 靠左穿石门，连续直角弯之间提前收漂 |
| 樱花山道 | ★★★ | 4.07 km | 红桥下向右入弯，沿湖提前对准右侧鸟居 |
| 风机岬 | ★★★★ | 2.29 km | 上坡先左漂，提前收角准备连续发夹弯 |
| 霜峰天路 | ★★★★ | 3.51 km | 连续换向后靠右进雪棚，红桥尽头接急左弯 |
| 极夜都市 | ★★★★ | 4.59 km | 穿过水族隧道后保持节奏，提前向左选近道 |
| 绯樱山道 | ★★★★★ | 2.96 km | 连续回头弯，提前反打，等走线稳定再接喷 |
| 雾都叠环 | ★★★★★ | 4.17 km | 连续弯后贴左进下沉匝道，合流后向右，留力应对反向发夹弯 |
| 云海天梯 | ★★★★★ | 5.12 km | 越过跳台接落地喷，靠右进入岩洞 |
| 熔岩遗迹 | ★★★★★ | 4.16 km | 穿过日轮石门后靠左选线，入窄道前拉直车头 |
| 九曲龙脊 | ★★★★★★ | 6.84 km | 右侧切入近道，连续九个发夹弯前先松方向再反打 |

## 和好友比赛

v0.12 更新了好友赛数据格式。一起玩之前，请全员刷新在线版，或使用同一份新版局域网包。

1. 打开[在线游戏](https://geekforgeai.github.io/lumen-circuit/?v=0.12.0)，选择「好友联机」，填写昵称并创建房间。
2. 点「扫码邀请」让好友扫描二维码，也可私下发送邀请链接或六位房间码。打开邀请链接会填好房间码，好友确认昵称后点「加入房间」。每人可独立换车。
3. 房主选好赛道和 1–3 圈。所有客人点「准备」后，房主即可开始。换图或改圈数需重新准备。
4. 大家加载完才同步倒计时。好友赛无车身碰撞，打开联机菜单仍计时。首车到达后还有 30 秒，单场上限 10 分钟。「退出比赛」可留在房间等待结算，结算后点「返回房间」再赛。

房主的浏览器负责判圈和排名，需保持页面开启。房主离开会解散房间。客人短暂掉线时请留在原页面等待自动重连，刷新页面无法恢复本场。好友赛不写入个人计时和单机竞速纪录。

公网版仅在点击创建或加入时连接 [PeerJS](https://peerjs.com/) 公共信令服务。玩家通过 WebRTC 直连，传送昵称、赛车信息、输入和比赛状态。房间码没有密码保护，直连可能暴露网络地址，请仅与信任的好友分享。

### 同一 Wi-Fi 下联机

公网房间连不上，或想在没有外网时比赛，可以让一台电脑转发比赛数据。手机只需浏览器。

1. 电脑安装 Node.js 24 或更高版本，完整解压[联机包](https://geekforgeai.github.io/lumen-circuit/lumen-lan.zip)。游戏内也可从「好友联机 → 局域网联机」下载。包内已包含游戏和转发服务，无需安装 npm 依赖。
2. 电脑和手机接入同一可信局域网。Windows 双击「手机试玩.cmd」，其他系统在解压目录运行 `node phone.mjs`。从源码运行时，先执行 `npm ci` 和 `npm run build`。
3. **所有玩家，包括房主，都打开电脑窗口显示的同一个本地地址**，一般以 `/?lan=1` 结尾。任选一人建房，看到「局域网 · 电脑转发」后，邀请其他人扫码或输入房间码加入。
4. 比赛期间保持电脑服务和房主页面开启。结束后关闭终端或按 Ctrl+C 即可停止分享。

默认使用 WebSocket 转发，无需公网信令或 WebRTC。也可让所有人将本地地址末尾换成 `/?lan=rtc`，使用本地信令和 WebRTC 直连。公网、局域网转发、局域网直连三种模式的房间互不相通。局域网转发使用明文连接，请勿将端口映射到公网。

**排查连接问题**

- 打不开本地地址时，确认手机没有切换到移动网络，电脑和手机在同一子网。访客 Wi-Fi 和设备隔离可能阻止互访。检查电脑防火墙是否允许 Node.js 在专用网络使用 TCP 4177。
- 页面能打开但找不到房间时，核对版本、地址、联机模式和房间码。旧版玩家请在开赛前重新打开同一份邀请链接。公网直连受限时，同一局域网的玩家可改用上面的电脑转发模式重新建房。

![白帆港灯塔弯的游戏实机画面](docs/harbor.jpg)

## 开始试玩

打开 [GitHub Pages 在线版](https://geekforgeai.github.io/lumen-circuit/?v=0.12.0) 即可开跑。主分支每次推送通过构建、驾驶测试和浏览器验证后，自动发布游戏和局域网联机包。纪录、键位和幽灵车保存在当前浏览器，在线版与本地版各自保存。

已下载离线版时，用支持 WebGL 2 的浏览器打开 `逐光环线.html` 即可。键盘按 **T** 进入计时挑战，按 **Enter** 进入六车竞速。支持手机横屏、自动油门和左右手触控布局。

从源码启动需要 Node.js 24 和 npm。

```sh
git clone https://github.com/geekforgeai/lumen-circuit.git
cd lumen-circuit
npm ci
npm run dev
```

打开终端显示的本地地址。用 `npm run build` 生成独立文件 `dist/逐光环线.html`。GitHub Actions 通过验证后，也可在对应的 [CI 运行记录](https://github.com/geekforgeai/lumen-circuit/actions/workflows/ci.yml) 中下载 `lumen-circuit` 构建包。

## 练漂移与慢动作回放

大厅点 **漂移训练场**，选择入弯、连续换向、发夹弯或出弯双喷，起步速度可选静止、180 和 250 km/h。练习场单圈 2.34 km，可以连续绕圈。练习不会写入成绩或幽灵。

点 **再练** 从相同位置重新出发。青色线表示这一次的轨迹，金色线表示上一次。点 **慢放** 可切换俯视、拖动时间轴、逐帧查看，或用 0.25×、0.5× 和 1× 播放。计时挑战的暂停与结算页也有慢动作回放。每次最多回看最近 180 秒，返回大厅后清空。详见[驾驶指南](docs/driving.md)。

## 白帆港的第一个右弯

| 操作 | 默认键位 | 要领 |
| --- | --- | --- |
| 油门和刹车 | W / S 或 ↑ / ↓ | 倒计时即可按住油门 |
| 起漂 | D 或 → 加 Shift | 时速达到 60 km/h 后，转向并按住漂移 |
| 点漂与深漂 | 短点或持续按住方向和 Shift | 松方向和 Shift 后沿弧线滑出，深漂滑得更久 |
| 出弯回正 | 右漂轻点 ←，左漂轻点 → | 继续按原方向会延长滑行，反打能快速拉正车头 |
| 连续左右弯 | 保持 Shift，按反方向约 0.2 秒 | 攒好双喷后，反打时回按油门出一喷，调整走线再回按一次 |
| 高速侧身 | 右漂时轻点左转 | 刚起漂时短按反方向，再按回右转，保持 Shift |
| 贴弯控角 | 短松右转，再按回来 | 靠内太近就减小角度，跑宽时重新收紧路线 |
| 小喷与双喷 | W 或 ↑，与油门共用 | 松开油门再按下即可小喷，双喷时第二下可按住继续加速 |
| Link 喷 | 出弯稍等，再快速回按两次油门 | 绿色 Link 提示出现时出第一喷，第二喷在 0.2 秒内接上 |
| 氮气 | E 或空格 | 可穿插在两次小喷之间 |
| 复位与暂停 | R / Esc | 暂停后可调整键位和切换自动小喷 |

第一次练双喷时，按住 ↑、→ 和 Shift 右漂。攒好双喷后松开 →，轻点 ← 拉正，再松开 Shift。松开 ↑，点一下 ↑，再按住 ↑ 就能双喷。也可以全程按住 ↑，出弯点两次 W。

首次打开默认使用「大角度」，已有存档会沿用原来的选择。想试新手感，在大厅右上角点 **大角度**。入发夹弯时按住方向和 Shift 约一秒，车尾会摆得更开，路线也会收紧。手机上同时按住方向和漂移即可，好友赛也能用。

「自由操控」保留原来的漂移手感，「原版辅助」提供弯道修正。三种模式分别保存成绩和幽灵车。更多操作见[驾驶指南](docs/driving.md)。

## 在手机上玩

用浏览器打开[在线试玩](https://geekforgeai.github.io/lumen-circuit/?v=0.12.0)，将手机横过来。油门自动开启，按住方向和漂移入弯。保持漂移手指不动，另一指从右转滑到左转就能反打，滑回即可再次换向。松漂后点小喷，攒好双喷时连点两次。

在大厅或暂停菜单打开 **按键设置 → 手机触控**。可以切换左手或右手转向，选择手动或自动小喷。进入 **自定义按键布局**，拖动任一按键，点 **− / +** 调整大小，再点 **保存设置**。空间不足时先移开旁边的按键。编辑器的 **恢复默认** 只重置位置和大小，保留手位。布局保存在当前浏览器中。

## 开发与验证

| 命令 | 内容 |
| --- | --- |
| `npm run verify` | 类型检查、模拟测试、打包、资源检查及在源码目录外解压运行局域网服务 |
| `npm test` | 驾驶、AI、计时、回放和按键回归测试 |
| `npm run test:friends` | 构建后用两个独立 Chrome 环境分别测试 WebSocket 转发和本地 WebRTC，验证邀请、换图、开赛、断线恢复、退赛结算与再赛 |
| `npm run test:browser` | 构建后用本机 Chrome 检查桌面与模拟触屏流程 |

开发预览下打开 `/?roadTest=side`，使用白帆港、海风 07 和「自由操控」进入计时挑战，可观察两次高速侧身和提前双喷。试车不会写入成绩和幽灵。更多测试入口和复现要求见[贡献指南](CONTRIBUTING.md)。

- [驾驶模型](src/drive.ts) 以 60 Hz 更新车身朝向、行进方向、侧滑和喷射。
- [比赛](src/race.ts) 处理 AI、车间接触与冲线顺序。[幽灵](src/ghost.ts) 记录和读取逐帧轨迹。
- [场景](src/world.ts)、[赛道](src/harbor.ts)和[赛车](src/car.ts)使用 Three.js 渲染。[音效](src/sound.ts) 使用 Web Audio 合成。
- [入口](src/main.ts) 管理比赛流程和输入。[键位](src/bindings.ts)与[仪表](src/hud.ts)分别管理映射和驾驶提示。

发现问题可[提交 Issue](https://github.com/geekforgeai/lumen-circuit/issues/new/choose)。安全问题请按[安全报告指南](SECURITY.md)私下反馈。

## 授权

**代码采用 [MIT](LICENSE)，游戏美术保留所有权利。** 使用图片、截图或分发带有原美术的构建包前，请阅读[美术授权说明](ASSETS.md)。[素材记录](docs/artwork.md)列出车库和天空贴图的制作方式。离线 HTML 内含本项目、Three.js、PeerJS 和相关依赖的许可声明。
