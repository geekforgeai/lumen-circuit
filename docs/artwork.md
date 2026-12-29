# 美术素材

图片通过内置 image_gen 工具生成。初版大厅沿用海风 07 概念图，天空用于环绕赛道的背景。Three.js 的 MIT 许可证随构建文件附带。

## 五条新赛道和改装车库

v0.12 的选图背景基于审核过的效果图，去除了赛车、仪表和文字。比赛时按赛道几何和摄像机位置绘制 3D 场景。新车由[车身模型](../src/car-frontier.ts)和[改装配件](../src/fit-kit.ts)组合，[车库背景](../src/assets/workshop.webp)保留可旋转模型的展示位置。

| 赛道背景 | 场景实现 |
| --- | --- |
| [樱花山道](../src/assets/hanami.webp) | [电车、红桥和樱花](../src/course-hanami.ts) |
| [极夜都市](../src/assets/aurora.webp) | [生态穹顶、帆塔与水族隧道](../src/course-aurora.ts) |
| [云海天梯](../src/assets/skyway.webp) | [缆车、悬崖与跳台](../src/course-skyway.ts) |
| [熔岩遗迹](../src/assets/caldera.webp) | [日轮石门与火山](../src/course-caldera.ts) |
| [九曲龙脊](../src/assets/spine.webp) | [铜鳞护栏与盘山路](../src/course-spine.ts) |

## 四境巡回

四张赛道概念图去除车辆和操作界面后，用作选图和好友房间的 WebP 背景。实赛中的花架、石门、红桥和下沉匝道均沿[可行驶路线](../src/tour.ts)搭建。

| 赛道背景 | 3D 场景 | 对应赛车 |
| --- | --- | --- |
| [晴橘海湾](../src/assets/citrus.webp) | [滨海橘园与花架](../src/course-citrus.ts) | 青柑 16 的敞篷座舱与橙色饰带 |
| [金沙古城](../src/assets/bazaar.webp) | [古城石拱与市集](../src/course-bazaar.ts) | 砂狐 46 的拉力车身与四盏琥珀色前灯 |
| [霜峰天路](../src/assets/frost.webp) | [雪山缆车与红桥](../src/course-frost.ts) | 雪鸮 62 的长车顶与雪峰涂装 |
| [雾都叠环](../src/assets/neon.webp) | [夜色高架与灯楼](../src/course-neon.ts) | 烛龙 99 的低车鼻与金色鳞纹 |

四辆车沿用[赛车建模系统](../src/car-designs.ts)，[座舱、车灯和车身装饰](../src/car-tour.ts)分别根据车型概念图建模。车库和比赛共用车型设计，远处的对手车辆简化细节以减少绘制开销。

## 海岸巡回赛

新增的[绯樱山道选图背景](../src/assets/sakura.webp)以本项目风机岬实机截图为参考，重绘为春日山岭、粉白路肩和朱红鸟居。比赛中使用独立的山路几何与实时渲染。

根据第三阶段审核的概念图制作了去除界面与车辆的[海港展台](../src/assets/showroom.webp)及四张选图背景，分别为[白帆港](../src/assets/harbor.webp)、[风机岬](../src/assets/cape.webp)、[落日货港](../src/assets/port.webp)、[星潮大桥](../src/assets/bridge.webp)。WebP 图片随离线文件分发。车库的旋转车模和车型缩略图由 Three.js 渲染。赛道轮廓取自实际路线数据，比赛中的道路、建筑及赛车均为实时 3D 场景。

## v0.20 展台

使用内置图像生成工具，根据已审核的逐光环线概念图制作了无车、无界面文字的[白帆港大厅](../src/assets/marina.webp)、[日落车库](../src/assets/sunset-studio.webp)和[星潮大桥房间](../src/assets/bridge-grid.webp)背景。大厅和车库在背景上绘制可旋转的赛车，房间按玩家车型与改装绘制车位。计时结算保留实际赛道和冲线车辆的画面。

## [车库背景](../src/assets/garage.png)

Asset for the playable web game. Edit this original 16:9 widescreen garage menu image into a clean, cinematic in-game background plate. Keep the original beautiful sunny harbor garage, islands, sailboats, white-and-red lighthouse and same white-blue #07 racing car in front three-quarter view. Remove ALL UI everywhere, including every letter, wordmark, title, button, icon, pagination dot, top right symbols, bottom selector and all menu text. Leave the 07 painted on the car door. Reconstruct natural garage details where UI used to be. The left 32 percent of the scene behind the former menu needs to be dark navy shadowy open workshop equipment and metal wall for UI readability, naturally transitioning into the light on the right two thirds of the scene. Keep car entirely visible to the right of x=34%, its rightmost wheel at x=89%. Keep original framing and floor reflections, bright pop colors, high quality stylized clean 3D. No people, no other cars, no captions or watermark.

## [天空贴图](../src/assets/sky.png)

A game texture. Create a single ultra-wide 3:1 seamless horizontal panorama of pure blue sky ONLY, a stylized summer morning skybox for a high-quality 3D Japanese animated arcade racing game set on a Mediterranean coast. This is a flat painted sky texture, NOT a framed scene. No ground, horizon objects, mountains, water, birds, sun or text. RICH saturated deep azure sky at the top fading to light sky blue near the very bottom. The top 45 percent is almost pure clean blue. Along the bottom 45 percent, at varied intervals, are different masses of brilliant cottony, beautifully sculpted fluffy white towering cumulus clouds with soft pale periwinkle blue undersides and golden white lit edges. One huge puffy pile centered at 25 percent from left, one tall but narrower at 68 percent, several smaller low puffs, with substantial gaps of blue sky in between. A few very wispy diagonal brushstrokes of high altitude cirrus above. Hand-painted cel-shaded crisp anime look with exquisite soft light within cloud volumes, uplifting and saturated. The bottom 6 percent fades into clean bright powder blue atmospheric haze. No clouds at extreme left and right edges. No objects, letters, or border.
