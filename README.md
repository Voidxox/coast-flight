# 低空空域数字孪生培训 · 成都市区

在真实卫星影像与高程地形上做市区低空预演：选课目、空中接入、高度保持，结束后用卫星底图讲评航迹。面向课前地形与空域认知，不是民航全动模拟机，也不代表真实战机气动。

<p align="center">
  <img src="./docs/screenshots/01-finance-briefing.png" alt="南部新区金融城课目简报与双发喷气模型展示" width="49%" />
  <img src="./docs/screenshots/02-low-altitude-flight.png" alt="成都金融城上空低空飞行 HUD、姿态仪与小地图" width="49%" />
</p>
<p align="center">
  <img src="./docs/screenshots/03-flight-review.png" alt="卫星底图课目讲评、多维高度曲线与 GeoJSON 导出" width="49%" />
  <img src="./docs/screenshots/04-mobile-flight.png" alt="移动端竖屏触控遥测与飞行视图" width="49%" />
</p>

三个空域：

| 空域 | 课目 | 最低海拔 | 最低离地 | 最低航程 |
|---|---|---:|---:|---:|
| 天府广场 · 中心城区 | 中心城区低空认知 | 620 m | 100 m | 2 km |
| 金融城 · 南部新区 | 南部新区走廊 | 620 m | 100 m | 2 km |
| 锦江走廊 · 沿江 | 锦江沿岸预演 | 620 m | 80 m | 2 km |

战斗机模型为 Blender 制作原创展示涂装的双发喷气 GLB（CF-01，12,692 三角面），采用珍珠灰蒙皮、深蓝垂尾与金色识别带。

成都城区模型（`public/assets/chengdu.glb`）在 Blender 中按建筑轮廓批量生成。交子双子塔、339 熊猫塔、安顺廊桥单独建模。立面、屋顶、树冠和暮色亮窗为程序化近似。主城区与金融城的透明贴图（`chengdu-central.webp`、`chengdu-south.webp`）在卫星影像上补充河岸、绿地和主要道路，底图加载期间使用 `chengdu-streets.webp`。

`public/assets/chengdu.json` 保留 23,321 条轮廓和建筑分部，坐标单位为百万分之一度，第四项记录高度来源。3,051 条沿用地图渲染高度（`osm`）。[OpenMapTiles 的高度规则](https://github.com/openmaptiles/openmaptiles/blob/master/layers/building/building.sql)可能将缺少高度的楼设为 5 米，因此对原值为 5 米的轮廓，取轮廓内有效栅格中心点的高度中位数并取整（`cnbh`，19,407 条），其余 863 条保留 5 米（`default`）。这也可能覆盖原本确为 5 米的楼。遥感估算存在年份差异、相邻建筑混合及配准误差，不能用作单楼实测高度。

## 运行

需要 Node.js 24+。克隆后安装依赖并启动开发服务器：

```bash
npm install
npm run dev
```

浏览器打开 http://127.0.0.1:4311/ 。端口被占用时 Vite 会因 `--strictPort` 直接退出。

其他命令：`npm test`、`npm run typecheck`、`npm run build`。构建产物可用 `npm run preview`，或先 `npm run build` 再 `node serve.cjs`（读取 `dist/`）。

地图依赖外网。浏览器需 WebGL 2 与硬件加速。影像与地形来自 Esri，国内网络下首包可能较慢；服务失败时页面会提示，不会用虚构地形冒充真实地图。未内置 Ion 或其他密钥。

## 操作

- 选择空域与气象时段（暮色 / 晴日 / 轻雾），点击「开始课目」，从空中进入场景。
- W / S 俯仰，A / D 滚转，Q / E 方向舵，+ / − 油门。
- 空格暂停或继续（触地后空格重新开始）；V 切换追尾、第一人称、自由观察；G 切换空间引导门框与成都地标浮标；M 切换程序化引擎与航电音效；R 重新开始；H 操作说明。
- 点击飞行小地图右上角可在「北向上 / 机头向上」间切换；小地图同样内置本地街区图作为加载与离线托底。
- 自由观察会暂停飞行：拖动绕飞机旋转，滚轮靠近或远离飞机，缩放始终对准飞机而不是地面。
- 离开窗口或切换标签页会暂停，避免键位卡住。
- 触屏使用左下摇杆与方向按钮；油门在遥测侧栏调节。
- 「课目讲评」给出合格/不合格原因，支持在卫星底图上查看越限段、切换海拔/离地/空速三类曲线并按 1×/2× 回放，可导出 WGS84 GeoJSON（高度单位为米）。合格记录按空域缓存在本地 `localStorage`。

合格条件：未触地、飞行中海拔与离地不低于课目要求、航程达到最低距离。地形尚未加载时不把离地高度算作违规。

## 实现边界

- 技术栈：Vue 3 + Vite + CesiumJS 1.145，飞行积分在浏览器内以固定 60 Hz 步进。
- 模型包含俯仰 / 滚转 / 转向、油门、低速下沉、辅助回正，以及**已加载地形**上的碰撞。不含武器、起降流程或专业训练鉴定。
- GLB 的 +X 右、+Y 上、−Z 前映射到 Cesium 东北天。五个控制面绕原铰链驱动；空中模式隐藏起落架。第一人称是机头外视，没有驾驶舱内饰。
- 城区楼群基于公开建筑轮廓与估算高度生成，仅用于低空景观纵深参考，不参与地形取样、碰撞或课目评分；缺失轮廓的街区由卫星影像或本地街区底图承接。地形高度未知时不伪造离地高度或碰撞。
- 离地仪表与触地判定共用固定精度（12 级）的地形网格采样与平滑插值，避免冷启动或快速切换空域时受粗层级地形影响。
- 航迹超过 7,200 点后均匀稀疏；讲评页支持拖动或自动回放多维曲线，并在卫星瓦片未到或加载失败时以本地街区图兜底。字体优先系统内置无衬线字体（苹方 / HarmonyOS Sans / 思源黑体 / 微软雅黑），不请求外网字体 CDN。
- 音效由浏览器内置 Web Audio API 程序化合成（双发涡扇低频、气流风噪及航电提示音），零外部音频依赖，且在无音频设备或静音时安全降级。
- Cesium 资源从本地 `node_modules/cesium` 提供，开发时由 Vite 中间件挂到 `/cesium/`，构建时通过 `vite-plugin-static-copy` 平铺复制到 `dist/cesium/`，避免静态托管将资源请求回退成 HTML。

## 验证

`npm test` 覆盖 16 项单元测试：平飞方向、左右转弯、俯仰与空速、低速下沉、辅助回正、未知地形不伪判触地、高程网格插值与切换失效、60/120 Hz 积分一致性、长时间有限值、GLB 轴向与控制面/三角面数、城区压缩模型与轮廓溯源、GeoJSON 导出、讲评地图缩放比例尺、课目合格判定、航道门框与地标气象配置，以及本地飞行日志解析汇总。

同时已通过 Playwright 对生产构建（`vite build` + `vite preview`）执行桌面端、触屏端（竖屏/横屏旋转）、冷启动快速切换、卫星影像中断兜底及地形连接失败重连验证。可选 WebMCP 工具 `read_flight_state`、`set_flight_paused` 复用页面会话；未宣称已在外部 MCP 宿主实测。

## 数据与许可

- 三维引擎：[CesiumJS](https://cesium.com/platform/cesiumjs/)，Apache 2.0，许可见 `node_modules/cesium/LICENSE.md`。
- 卫星影像：Esri World Imagery（Esri、Maxar、Earthstar Geographics 及 GIS User Community），页面保留来源信息。
- 高程：[Esri WorldElevation3D Terrain3D](https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer)。
- 城区建筑轮廓与街区底图：[OpenFreeMap](https://openfreemap.org/) / [OpenMapTiles](https://openmaptiles.org/) / [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（ODbL），页面保留署名。
- 楼高估算：Wanben Wu，[CNBH-10m](https://doi.org/10.5281/zenodo.7064268)（2020 年，10 米栅格，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)），在成都局部范围内按建筑轮廓汇总。

对外使用地图服务须遵守提供方当前条款；本仓库代码未内置付费密钥。
