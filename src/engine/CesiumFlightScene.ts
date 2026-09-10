import * as C from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { DEG, flightBasis, type FlightState, type FlightInput, type FlightView } from './flight';

interface SceneCallbacks { ready: () => void; error: (message: string) => void; notice: (message: string) => void }
interface ControlNode { node: C.ModelNode; rest: C.Matrix4; current: C.Matrix4; type: 'pitch' | 'roll' | 'yaw'; sign: number; angle: number }

export class CesiumFlightScene {
  private viewer: C.Viewer;
  private aircraft?: C.Model;
  private terrain?: C.ArcGISTiledElevationTerrainProvider;
  private controls: ControlNode[] = [];
  private transform = new C.Matrix4();
  private localMatrix = new C.Matrix4();
  private modelMatrix = new C.Matrix4();
  private nodeRotation = new C.Matrix4();
  private scratchRot = new C.Matrix3();
  private localArray = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
  private carto = new C.Cartographic();
  private eyeLocal = new C.Cartesian3();
  private lookLocal = new C.Cartesian3();
  private upLocal = new C.Cartesian3();
  private destWorld = new C.Cartesian3();
  private dirWorld = new C.Cartesian3();
  private upWorld = new C.Cartesian3();
  private positionWorld = new C.Cartesian3();
  private view: FlightView = 'chase';
  private disposed = false;
  private abort = new AbortController();
  private lastSample = 0;
  private samplePending = false;
  private sample: { lon: number; lat: number; height: number } | null = null;
  groundHeight: number | null = null;

  constructor(container: HTMLElement, private callbacks: SceneCallbacks, initial: FlightState) {
    C.Ion.defaultAccessToken = '';
    // 预打包后的 Cesium 会按模块 URL 找天空盒；必须在创建 Viewer 前指到 /cesium/，否则会把 HTML 当 JPEG 解码并停掉渲染。
    (C.buildModuleUrl as typeof C.buildModuleUrl & { setBaseUrl: (value: string) => void })
      .setBaseUrl(new URL(`${import.meta.env.BASE_URL}cesium/`, document.baseURI).href);
    const imagery = new C.UrlTemplateImageryProvider({
      url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maximumLevel: 16,
      enablePickFeatures: false,
      credit: new C.Credit('Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community', true),
    });
    this.viewer = new C.Viewer(container, {
      baseLayer: new C.ImageryLayer(imagery), baseLayerPicker: false, geocoder: false,
      homeButton: false, sceneModePicker: false, navigationHelpButton: false, animation: false,
      timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
      shouldAnimate: false, shadows: false, scene3DOnly: true, msaaSamples: 1,
      showRenderLoopErrors: false,
      contextOptions: { webgl: { alpha: false, powerPreference: 'high-performance', antialias: false } },
    });
    this.viewer.useBrowserRecommendedResolution = false;
    this.viewer.resolutionScale = Math.min(devicePixelRatio || 1, 1.5) / (devicePixelRatio || 1);
    this.viewer.targetFrameRate = 60;
    const scene = this.viewer.scene;
    scene.globe.depthTestAgainstTerrain = true;
    scene.globe.enableLighting = false;
    scene.globe.maximumScreenSpaceError = 4;
    scene.globe.tileCacheSize = 250;
    scene.globe.preloadSiblings = false;
    scene.fog.enabled = true;
    scene.fog.density = .00008;
    scene.screenSpaceCameraController.enableInputs = false;
    scene.backgroundColor = C.Color.fromCssColorString('#82b2cc');
    scene.light = new C.DirectionalLight({ direction: new C.Cartesian3(.4, -.7, -.6), intensity: 2.4 });
    scene.postProcessStages.fxaa.enabled = false;
    scene.renderError.addEventListener((_scene, error) => {
      console.error(error);
      if (!this.disposed) this.callbacks.error('三维渲染中断，请确认浏览器已开启硬件加速后重新连接。');
    });
    this.viewer.canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      this.callbacks.error('图形上下文已断开，请重新连接飞行地图。');
    }, { signal: this.abort.signal });
    imagery.errorEvent.addEventListener(() => {
      if (!this.disposed) this.callbacks.notice('部分卫星影像加载失败，地图会继续重试。');
    });
    this.update(initial, {}, 0);
  }

  async load(): Promise<void> {
    try {
      // 地形和飞机独立加载；卸载期间完成的模型立即销毁，避免异步资源泄漏。
      await Promise.all([
        C.ArcGISTiledElevationTerrainProvider.fromUrl('https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer').then(provider => {
          if (this.disposed) return;
          this.terrain = provider;
          this.viewer.terrainProvider = provider;
          provider.errorEvent.addEventListener(() => {
            if (!this.disposed) this.callbacks.notice('部分地形暂未加载，请保持安全高度。');
          });
        }),
        C.Model.fromGltfAsync({
          url: `${import.meta.env.BASE_URL}assets/modern_jet_fighter.glb`, modelMatrix: this.transform,
          upAxis: C.Axis.Z, forwardAxis: C.Axis.X, scale: 1, minimumPixelSize: 48,
          allowPicking: false, shadows: C.ShadowMode.DISABLED,
        }).then(model => {
          if (this.disposed) { model.destroy(); return; }
          this.aircraft = this.viewer.scene.primitives.add(model);
        }),
      ]);
      if (this.disposed || !this.aircraft) return;
      const configure = () => {
        if (this.disposed || !this.aircraft) return;
        const definitions = [
          ['Aileron_L', 'roll', 1], ['Aileron_R', 'roll', 1], ['Elevator', 'pitch', -1],
          ['Rudder', 'yaw', 1], ['Rudder_R', 'yaw', 1],
        ] as const;
        for (const [name, type, sign] of definitions) {
          const node = this.aircraft.getNode(name);
          if (!node) { this.callbacks.error(`战斗机缺少控制面 ${name}`); return; }
          this.controls.push({ node, type, sign, rest: C.Matrix4.clone(node.matrix), current: C.Matrix4.clone(node.matrix), angle: 0 });
        }
        // 空中模式隐藏起落架，不伪造资产尚未制作的收放动画。
        for (const suffix of ['Main_L', 'Main_R', 'Nose']) {
          for (const prefix of ['Gear_', 'Gear_Wheel_', 'Gear_Hub_', 'Gear_Door_']) {
            const node = this.aircraft.getNode(prefix + suffix);
            if (node) node.show = false;
          }
        }
        this.aircraft.show = this.view !== 'cockpit';
        this.callbacks.ready();
      };
      if (this.aircraft.ready) configure();
      else this.aircraft.readyEvent.addEventListener(configure);
    } catch (error) {
      if (this.disposed) return;
      console.error(error);
      this.callbacks.error('地图或战斗机加载失败，请检查网络连接后重新连接。');
      this.destroy();
    }
  }

  setView(view: FlightView, state: FlightState): void {
    if (this.disposed) return;
    if (this.view === 'orbit' && view !== 'orbit') this.leaveOrbit();
    this.view = view;
    if (this.aircraft) this.aircraft.show = view !== 'cockpit';
    if (view === 'orbit') this.enterOrbit(state);
    else this.update(state, {}, 0);
  }

  // 自由观察绕飞机东北天原点旋转缩放；禁止把参考系切回世界坐标，否则滚轮会对准地形，高空飞机出画。
  private enterOrbit(state: FlightState): void {
    const control = this.viewer.scene.screenSpaceCameraController;
    control.enableInputs = true;
    control.enableRotate = true;
    control.enableTilt = true;
    control.enableZoom = true;
    control.enableTranslate = false;
    control.enableLook = false;
    control.enableCollisionDetection = false;
    control.minimumZoomDistance = 28;
    control.maximumZoomDistance = 1800;
    this.viewer.camera.lookAtTransform(
      this.transform,
      new C.HeadingPitchRange(state.heading + Math.PI * .6, -.45, 180),
    );
  }

  private leaveOrbit(): void {
    const control = this.viewer.scene.screenSpaceCameraController;
    control.enableInputs = false;
    control.enableTranslate = true;
    control.enableLook = true;
    control.enableCollisionDetection = true;
    control.minimumZoomDistance = 1;
    control.maximumZoomDistance = Number.POSITIVE_INFINITY;
    this.viewer.camera.lookAtTransform(C.Matrix4.IDENTITY);
  }

  update(state: FlightState, input: FlightInput, dt: number): void {
    if (this.disposed) return;
    const position = C.Cartesian3.fromDegrees(state.lon, state.lat, state.altitude, undefined, this.positionWorld);
    this.transform = C.Transforms.eastNorthUpToFixedFrame(position, undefined, this.transform);
    const basis = flightBasis(state), f = basis.forward, up = basis.up, r = basis.right;
    // GLB +X 右、+Y 上、-Z 前直接映射到东北天，不再叠加 Cesium 默认的模型轴修正。
    const local = this.localArray;
    local[0] = r[0]; local[1] = r[1]; local[2] = r[2];
    local[4] = up[0]; local[5] = up[1]; local[6] = up[2];
    local[8] = -f[0]; local[9] = -f[1]; local[10] = -f[2];
    C.Matrix4.fromColumnMajorArray(local, this.localMatrix);
    if (this.aircraft) this.aircraft.modelMatrix = C.Matrix4.multiply(this.transform, this.localMatrix, this.modelMatrix);
    for (const control of this.controls) {
      control.angle += ((input[control.type] || 0) * 22 * DEG * control.sign - control.angle) * (1 - Math.exp(-8 * dt));
      const rotation = control.type === 'yaw'
        ? C.Matrix3.fromRotationY(control.angle, this.scratchRot)
        : C.Matrix3.fromRotationX(control.angle, this.scratchRot);
      C.Matrix4.fromRotationTranslation(rotation, undefined, this.nodeRotation);
      // ModelNode.matrix 按引用保存，不能五个舵面共用一块 scratch。
      control.node.matrix = C.Matrix4.multiply(control.rest, this.nodeRotation, control.current);
    }
    if (this.view === 'orbit') {
      // 只更换参考系，不传入 offset，保留用户当前的旋转和缩放距离。
      this.viewer.camera.lookAtTransform(this.transform);
    } else {
      if (this.view === 'cockpit') {
        C.Cartesian3.fromElements(f[0] * 5 + up[0], f[1] * 5 + up[1], f[2] * 5 + up[2], this.eyeLocal);
        C.Cartesian3.fromElements(f[0], f[1], f[2], this.lookLocal);
        C.Cartesian3.fromElements(up[0], up[1], up[2], this.upLocal);
      } else {
        C.Cartesian3.fromElements(-Math.sin(state.heading) * 83, -Math.cos(state.heading) * 83, 29, this.eyeLocal);
        C.Cartesian3.fromElements(f[0] * 95 - this.eyeLocal.x, f[1] * 95 - this.eyeLocal.y, f[2] * 95 - this.eyeLocal.z, this.lookLocal);
        C.Cartesian3.fromElements(0, 0, 1, this.upLocal);
      }
      const direction = C.Cartesian3.normalize(
        C.Matrix4.multiplyByPointAsVector(this.transform, this.lookLocal, this.dirWorld),
        this.dirWorld,
      );
      const upWorld = C.Matrix4.multiplyByPointAsVector(this.transform, this.upLocal, this.upWorld);
      this.viewer.camera.setView({
        destination: C.Matrix4.multiplyByPoint(this.transform, this.eyeLocal, this.destWorld),
        orientation: { direction, up: upWorld },
      });
    }
    this.updateGround(state);
  }

  private updateGround(state: FlightState): void {
    if (!this.terrain) return;
    const cart = C.Cartographic.fromDegrees(state.lon, state.lat, 0, this.carto);
    const visible = this.viewer.scene.globe.getHeight(cart);
    const nearby = this.sample && Math.hypot((state.lon - this.sample.lon) * Math.cos(state.lat * DEG), state.lat - this.sample.lat) < .002;
    this.groundHeight = Number.isFinite(visible) ? visible! : nearby ? this.sample!.height : null;
    const now = performance.now();
    if (this.samplePending || now - this.lastSample < 1600) return;
    this.lastSample = now; this.samplePending = true;
    const { lon, lat } = state;
    C.sampleTerrain(this.terrain, 11, [C.Cartographic.fromDegrees(lon, lat)]).then(points => {
      if (!this.disposed && Number.isFinite(points[0].height)) this.sample = { lon, lat, height: points[0].height };
    }).catch(() => {}).finally(() => { this.samplePending = false; });
  }

  resetGround(): void { this.sample = null; this.groundHeight = null; this.lastSample = 0; }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.controls = [];
    if (!this.viewer.isDestroyed()) this.viewer.destroy();
  }
}
