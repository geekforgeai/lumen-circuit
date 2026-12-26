# 逐光环线 · 白帆港

第二阶段可驾驶海风 07 在全长 2,017 米的白帆港参加六车竞速和单圈计时。双击 [逐光环线.html](dist/逐光环线.html) 即可在支持 WebGL 2 的桌面浏览器中离线游玩，无需安装开发工具。

## 手机上玩

1. 电脑和手机连到同一可信的家庭局域网。电脑需已安装 Node.js，本机已有。
2. 在电脑上双击 [手机试玩.cmd](手机试玩.cmd)，保持弹出的窗口打开。在手机上扫码或用浏览器输入窗口显示的完整地址，横屏操作。
3. 不再使用时关闭窗口。此入口仅在运行时为同一子网提供打包好的游戏 HTML，地址使用端口 4177。它不提供源码、存档或联机比赛服务。

若连接不上，可检查两台设备是否在同一子网、路由器是否开启访客隔离，或直接把游戏 HTML 放到自己的静态网站。手机端默认自动油门，可在“按键设置”切换左手或右手转向。

## 试跑

大厅右上角可切换两种操控，圈速、竞速成绩和幽灵车各自保存。已有的第二阶段纪录仍在“原版辅助”下。

- **自由操控**是默认档。松开方向键后车辆沿自己的行进方向前进，镜头也跟随实际运动。按键时间决定入弯角度。灯塔右弯可按住 ↑ 加速，临近弯口按住 → 和 Shift，看到出口后松开 →，轻点 ← 拉正，再松开 Shift。若车头偏向外侧，可轻点 → 修正。
- **原版辅助**保留原先的弯道修正和镜头设置，适合习惯原手感的玩家。

选择“六车竞速”或按 Enter，选定难度再开始比赛。也可点“计时挑战”或按 T 练习。倒数时就可以按住 W。起跑后留意灯塔前的提示，靠内侧金色光带漂移。出弯后按 E 使用氮气。

大厅和比赛暂停界面的“按键设置”均可修改九个操作的主键和副键。点击键位后按下新键，保存后生效。已占用的键会尝试互换，无法互换时会提示。按 Esc 取消录入。下表为默认布局。

| 动作 | 键盘 | 手机横屏 |
| --- | --- | --- |
| 油门与刹车 | W / S 或 ↑ / ↓，停下后继续刹车可倒车 | 自动加速，按住刹车优先减速 |
| 转向 | A / D 或 ← / → | 左侧方向按钮 |
| 漂移 | 车速达到 60 km/h 后转向并按住 Shift，松开结束漂移 | 漂移键 |
| 小喷 | 默认手动，看到提示后点按 F，每次一喷 | 点亮的小喷键 |
| 氮气 | E 或空格，每次消耗一管 | N₂O |
| 复位与暂停 | R / Esc | 画面顶部按钮 |

## 在灯塔右弯练习双喷

1. **小喷**　保持油门，转向漂移攒气，出弯松开 Shift。看到“小喷就绪”后，在 0.9 秒内点一下 F。提示下方的短横线表示剩余时间。按住 F 不会连续喷。
2. **双喷**　持续转向漂移约半秒，等到出弯再松开 Shift。看到“双喷就绪”就点两次 F，建议间隔 0.2 秒，第二下最迟要在第一下后 0.65 秒内按。车尾会先闪青色，再闪金橙色。
3. **断位漂移**　右漂蓄满一喷后松开右转，轻点左转反打。松开 Shift 后 0.35 秒内再点一次 Shift。也可先松漂再同时按左转和 Shift。若 Shift 比左转早按，按住它，系统允许最多 0.1 秒的先后差，仍须在 0.35 秒内完成。看到“断位”说明车身已经对齐行进方向，此时短漂也能接双喷。左弯的转向操作相反。
4. **氮气衔接**　有一管气时可以按 E → F → F 或 F → E → F。让氮气与小喷重叠能进一步提速，衔接成功会闪紫色尾焰。进入下一个弯道前留出减速距离。

习惯用 ↑ 加速、W 小喷的玩家，可在“按键设置”里将小喷主键改为 W。原本的 W 加速会换到 F，↑ 加速仍然可用。旧存档已占用 F 时，小喷会选用空闲字母键。也可选“自动小喷”，松漂后由系统释放已攒到的一喷或双喷。刹车、撞护栏或复位会取消未用的小喷。自由操控下，偶尔沿护栏轻擦一次仍可保留小喷，连续蹭墙会中断喷射。

## 自由操控下的控角与连漂

漂移提示旁的角度是车头和实际行进方向的夹角。保持方向键和 Shift 会逐渐加大角度，松一下方向键能收小角度。短暂反打后，趁车尾还在滑动，重新按原来的方向键就能继续这一漂。高速时车身回正需要更久，入弯和回正都要留出余量。

### 高速入弯与出弯

以右弯为例，按住油门，转向并按 Shift 起漂。起漂太早时，可立刻轻点左转，再按回右转，让车多向前滑一点。起漂偏晚时持续按住右转，让路线逐渐收紧。接近内侧护栏时，保持 Shift，松开右转约 0.1 秒，再按回来微调角度。

准备出弯时，松开方向和 Shift 会自然收漂。若车头仍朝弯内，可以先短按反方向再松漂，看到车头与行进方向对齐就放开反向键。氮气加速时仍有惯性，尽量在弯口前留出修正距离。

长右弯中，保持油门与右转，等第一漂蓄好小喷后松开 Shift，点 F，再按回 Shift。建议从 0.2 秒的松漂间隔开始练，最迟在松开后 0.35 秒内重新入漂。也可以在重按 Shift 时同时点 F，或在这次入漂后的 0.1 秒内补按一次。最多接上上一漂的一次剩余小喷。下一漂仍需有效转向和蓄气，达到条件后提示“连漂 ×2”。若要断位，松漂后改为反打再点 Shift。

### 连续左右弯

以右弯接左弯为例，先按住油门、右转和 Shift，漂到攒出小喷。接下来根据出弯方向决定按多久。

- **拉正走直线**　轻点左转约 0.1 秒，松开方向和 Shift，车头会顺着实际行进方向回正。高速时要稍早反打。
- **直接换左漂**　保持 Shift 不松，持续按左转约 0.2 秒。左右方向键短暂重叠时，新按下的方向优先。先左后右时对调方向键即可。
- **出弯接喷**　换向时点 F，最迟可以在新漂开始后 0.1 秒内补按。反打前稍早按下也能接上。新漂最多带入一发尚未过期的小喷，下一发仍需重新蓄力。开启自动小喷时会在换向时自动触发。

## 比赛与存档

**六车竞速**　与五位电脑车手同场跑三圈。新手、标准和高手的入弯、漂移频率和加速时机不同。玩家冲线后，系统会继续模拟尚未冲线的车手，随后按六人的真实模拟用时结算。每档难度各自保存三圈总用时纪录。

**计时挑战**　通过两座计时门并正向冲线后结算。首个有效计时圈生成不参与碰撞的青色幽灵车，后续只保留最快的可回放轨迹。左上角显示同一位置的时间差，负数表示领先。暂停时可开关对手显示。轨迹最长 10 分钟，第一阶段的成绩没有对应的历史轨迹。

浏览器会把纪录、按键与幽灵保存在本机。新版幽灵单独保存，首次挑战仍可追赶相同操控模式下的旧版幽灵。浏览器、设备、网址或本地文件路径改变后，原纪录可能不再显示。局域网模式不会在手机与电脑之间同步进度。

## 源码与验证

使用 Node.js 24，运行 `npm ci` 安装依赖，`npm run dev` 启动本地开发环境。运行 `npm run check` 检查类型，`npm test` 验证驾驶和计时逻辑，`npm run build` 生成单文件试玩版。安装 Chrome 后可以运行 `node tests/browser.mjs` 用模拟时钟验证真实构建包。测试产物在 .review 目录。

仅在 Vite 开发预览中，可以用 `/?roadTest=lap` 打开自由操控计时赛，按同一套规则进行按键测试。`/?roadTest=rhythm` 在两个长弯中各增加一次同向续漂。`/?roadTest=switch` 在起步直道上先做一次右漂接左漂，换向时点按小喷，再跑完八个弯。控制器根据当前位置和行进方向选择按键，车辆仍由正常物理引擎驱动。用 `/?roadTest=keys` 可以只开自动油门，手动测试键盘组合。这些试车都不会写入成绩或幽灵，返回无参数的首页即可恢复正常游玩。

- src/main.ts 管理按键、触控、倒计时、暂停、结算与存档。
- src/drive.ts 为 60 Hz 驾驶模拟。自由档按车速和转向积分世界坐标，投影到赛道后计算计圈与碰撞。辅助档和电脑车手沿用弯道辅助。
- src/race.ts 管理 AI 路线、碰撞、发车、圈时和冲线名次。src/traffic.ts 负责对手显示。
- src/ghost.ts 在每个物理步记录车身姿态，优先使用 IndexedDB。src/bindings.ts 负责键盘映射与左右手布局。
- src/world.ts、src/harbor.ts、src/car.ts、src/effects.ts 实时绘制赛道、赛车和特效。场景物件使用程序生成的模型和贴图。
- src/sound.ts 用 Web Audio 实时合成驾驶和界面音效。
- src/hud.ts、index.html 与 src/style.css 负责界面。首页为静态车库背景和可交互菜单，实跑采用三维追尾镜头。

本次范围不含夜赛、道具、杯赛及真人联网。游戏没有接入外部统计服务。

## 美术素材

图片通过内置 image_gen 工具生成。车库沿用了审核通过的第三张概念图，天空用于环绕赛道的背景。Three.js 的 MIT 许可证随构建文件附带。

### [车库背景](src/assets/garage.png)

Asset for the playable web game. Edit this original 16:9 widescreen garage menu image into a clean, cinematic in-game background plate. Keep the original beautiful sunny harbor garage, islands, sailboats, white-and-red lighthouse and same white-blue #07 racing car in front three-quarter view. Remove ALL UI everywhere, including every letter, wordmark, title, button, icon, pagination dot, top right symbols, bottom selector and all menu text. Leave the 07 painted on the car door. Reconstruct natural garage details where UI used to be. The left 32 percent of the scene behind the former menu needs to be dark navy shadowy open workshop equipment and metal wall for UI readability, naturally transitioning into the light on the right two thirds of the scene. Keep car entirely visible to the right of x=34%, its rightmost wheel at x=89%. Keep original framing and floor reflections, bright pop colors, high quality stylized clean 3D. No people, no other cars, no captions or watermark.

### [天空贴图](src/assets/sky.png)

A game texture. Create a single ultra-wide 3:1 seamless horizontal panorama of pure blue sky ONLY, a stylized summer morning skybox for a high-quality 3D Japanese animated arcade racing game set on a Mediterranean coast. This is a flat painted sky texture, NOT a framed scene. No ground, horizon objects, mountains, water, birds, sun or text. RICH saturated deep azure sky at the top fading to light sky blue near the very bottom. The top 45 percent is almost pure clean blue. Along the bottom 45 percent, at varied intervals, are different masses of brilliant cottony, beautifully sculpted fluffy white towering cumulus clouds with soft pale periwinkle blue undersides and golden white lit edges. One huge puffy pile centered at 25 percent from left, one tall but narrower at 68 percent, several smaller low puffs, with substantial gaps of blue sky in between. A few very wispy diagonal brushstrokes of high altitude cirrus above. Hand-painted cel-shaded crisp anime look with exquisite soft light within cloud volumes, uplifting and saturated. The bottom 6 percent fades into clean bright powder blue atmospheric haze. No clouds at extreme left and right edges. No objects, letters, or border.
