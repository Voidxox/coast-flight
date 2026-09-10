# COAST / 海岸飞行

真实卫星地图与高程地形上的 WebGL 飞行产品。三个空域为香港西贡、大屿山和深圳大鹏半岛，使用本次制作的双发战斗机 GLB（6,496 三角面）。

## 运行

需要 Node.js。无需安装依赖，在本目录执行 `node serve.cjs`，打开 http://127.0.0.1:4311/ 。页面与 CesiumJS 1.145.0 已保存在 dist，Web 服务器应正确返回 `.mjs` 为 JavaScript MIME、`.wasm` 为 application/wasm。

地图依赖网络。浏览器需支持 WebGL 2 和硬件加速。地图服务失败时显示明确错误，不会用虚构地形冒充真实地图。未使用账号密钥。

## 操作

- 选择空域，点击“开始飞行”，从空中进入场景。
- W / S 抬头和低头；A / D 滚转；Q / E 方向舵；+ / - 油门。
- 空格暂停/继续；V 切换追尾、第一人称和自由观察；R 重新开始；H 操作说明。
- 自由观察暂停飞行，支持鼠标旋转和缩放。离开窗口或切换浏览器标签页也会暂停，防止键位卡住或意外飞行。
- 触屏提供操纵摇杆和方向按钮；油门可通过桌面侧栏滑块调节。
- “查看航迹”展示本次飞行记录，可导出 WGS84 GeoJSON，第三维为米制高度。航迹存在当前会话内，刷新后清空。

## 实现边界

飞行积分器只在 Web 端，使用固定 60 Hz 时间步长和轻量娱乐飞行模型。包含俯仰/滚转/转向、油门、低速下沉、辅助回正与已加载地形碰撞。不代表真实战机气动参数，不包含战斗、武器系统、起降流程或专业训练功能。

GLB 的 +X 右、+Y 上、-Z 前显式映射至 Cesium 东北天坐标。五个独立控制面围绕原铰链驱动；起落架在空中模式隐藏。第一人称是机头视角，不包含尚未制作的驾驶舱内饰。

真实地形不含独立城市建筑模型，城市通过卫星影像呈现。地形高度未加载时不伪造离地高度或碰撞结果。航迹 7,200 点后均匀稀疏，限制长时间会话内存。

CesiumJS 使用本地固定版本，无运行时 CDN 引擎依赖。字体使用 Google Fonts 并提供本地系统字体回退。地图服务在本次开发中通过 HTTP 与 CORS 检查；线上服务可用性仍受提供方与用户网络影响。

## 验证

`node --test tests/flight.test.mjs` 检查运动方向、左右转弯、俯仰、低速、辅助回正、碰撞状态、时间步长一致性、长时间数值稳定性、GLB 轴向与三角面数、GeoJSON 和页面资源引用。

完成 JavaScript 语法检查、本地 HTTP 入口与静态资源检查。当前未执行浏览器自动点击、画面截图或 GPU 渲染验收；实际显卡表现与移动设备交互仍需在浏览器体验确认。

可选 WebMCP 暴露 `read_flight_state` 与 `set_flight_paused`，复用页面会话状态并验证输入。当前环境未提供可用的 WebMCP 验证上下文，未宣称完成该接口实测。

## 数据和许可

- 三维渲染：[CesiumJS](https://cesium.com/platform/cesiumjs/)，Apache 2.0，许可见 dist/vendor/CESIUM-LICENSE.md。
- 卫星影像：Esri World Imagery，来源 Esri、Maxar、Earthstar Geographics 及 GIS User Community，页面保留来源信息。
- 高程：[Esri WorldElevation3D Terrain3D](https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer)。
- [Cesium 地形接口文档](https://cesium.com/learn/cesiumjs/ref-doc/ArcGISTiledElevationTerrainProvider.html)及[模型接口文档](https://cesium.com/learn/cesiumjs/ref-doc/Model.html)。

对外使用地图服务时应遵守提供方当前服务条件；代码未内置任何付费密钥或秘密。
