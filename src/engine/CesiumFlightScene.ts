import * as C from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import atmosphere from './atmosphere.glsl?raw';
import { STREETS } from './trackMap';
import { DEG, GRID_RADIUS, GRID_STEP, flightBasis, groundAt, type GroundGrid, type FlightState, type FlightInput, type FlightView } from './flight';

interface SceneCallbacks { ready: () => void; error: (message: string) => void; notice: (message: string) => void }
interface ControlNode { node: C.ModelNode; rest: C.Matrix4; current: C.Matrix4; type: 'pitch' | 'roll' | 'yaw'; sign: number; angle: number }

export class CesiumFlightScene {
  private viewer: C.Viewer;
  private aircraft?: C.Model;
  private city?: C.Model;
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
  private preview = 1;
  private previewAngle = 0;
  private lacquer = new C.CustomShader({
    fragmentShaderText: `
      void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
        vec3 view = normalize(-fsInput.attributes.positionEC);
        vec3 normal = material.normalEC;
        float rim = pow(max(0., 1. - abs(dot(normal, view))), 3.);
        vec3 reflection = czm_inverseViewRotation * reflect(-view, normal);
        float sky = dot(reflection, normalize(czm_viewerPositionWC));
        float specular = pow(max(0., dot(reflection, czm_lightDirectionWC)), 70.);
        vec3 coat = mix(vec3(.04,.06,.09), vec3(.31,.57,.86), smoothstep(-.08,.12,sky));
        if (material.roughness < .2) {
          coat += vec3(.67,.53,.32) * exp(-abs(sky-.085)*16.);
          material.emissive += coat * (.32 + .6 * rim) + specular;
        } else {
          material.emissive += .29 * rim * coat + .16 * specular;
        }
      }`,
  });
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private imagery = new Set<string>();
  private disposed = false;
  private abort = new AbortController();
  private retryAfter = 0;
  private sampling?: C.Cartographic[];
  private groundGrid?: GroundGrid;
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
      credit: new C.Credit('© Esri, Maxar, Earthstar Geographics and the GIS User Community', true),
    });
    // 地形服务握手成功时，地面可能还只有全球概览。只用已返回的本地瓦片标记影像状态。
    const requestImage = imagery.requestImage.bind(imagery);
    imagery.requestImage = (x, y, level, request) => {
      const tile = requestImage(x, y, level, request);
      if (level >= 12) tile?.then(() => {
        const divisor = 2 ** (level - 12);
        this.imagery.add(`${Math.floor(x / divisor)}/${Math.floor(y / divisor)}`);
      }, () => {});
      return tile;
    };
    // 首屏先铺本地街区图，避免用全球低分辨率影像拉伸填满街区。高程仍只从地形服务获取。
    const streets = new C.SingleTileImageryProvider({
      url: `${import.meta.env.BASE_URL}assets/chengdu-streets.webp`, tileWidth: 1926, tileHeight: 2940,
      rectangle: C.Rectangle.fromDegrees(STREETS.west, STREETS.south, STREETS.east, STREETS.north),
      credit: new C.Credit('<a href="https://openfreemap.org/">OpenFreeMap</a> <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>', true),
    });
    this.viewer = new C.Viewer(container, {
      baseLayer: new C.ImageryLayer(streets), baseLayerPicker: false, geocoder: false,
      homeButton: false, sceneModePicker: false, navigationHelpButton: false, animation: false,
      timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
      shouldAnimate: false, shadows: window.innerWidth > 900, scene3DOnly: true, msaaSamples: 2,
      showRenderLoopErrors: false,
      contextOptions: { webgl: { alpha: false, powerPreference: 'high-performance', antialias: false } },
    });
    this.viewer.imageryLayers.add(new C.ImageryLayer(imagery, { minimumTerrainLevel: 10 }));
    this.viewer.useBrowserRecommendedResolution = false;
    this.viewer.resolutionScale = Math.min(devicePixelRatio || 1, 1.5) / (devicePixelRatio || 1);
    this.viewer.targetFrameRate = 60;
    const scene = this.viewer.scene;
    scene.shadowMap.maximumDistance = 2600;
    scene.shadowMap.darkness = .47;
    scene.shadowMap.softShadows = true;
    scene.globe.shadows = C.ShadowMode.RECEIVE_ONLY;
    scene.globe.depthTestAgainstTerrain = true;
    scene.globe.enableLighting = false;
    scene.globe.maximumScreenSpaceError = 2.4;
    scene.globe.showGroundAtmosphere = false;
    scene.globe.baseColor = C.Color.fromCssColorString('#405366');
    scene.globe.tileCacheSize = 250;
    scene.globe.preloadSiblings = false;
    scene.fog.enabled = true;
    scene.fog.density = .00055;
    scene.fog.renderable = false;
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
    if (scene.skyBox) scene.skyBox.show = false;
    if (scene.skyAtmosphere) scene.skyAtmosphere.show = false;
    scene.screenSpaceCameraController.enableInputs = false;
    scene.backgroundColor = C.Color.fromCssColorString('#82b2cc');
    const enu = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(initial.lon, initial.lat));
    scene.light = new C.DirectionalLight({
      direction: C.Matrix4.multiplyByPointAsVector(enu, C.Cartesian3.normalize(new C.Cartesian3(.58, .6, -.61), new C.Cartesian3()), new C.Cartesian3()),
      color: new C.Color(1, .906, .766), intensity: 3.8,
    });
    scene.postProcessStages.add(new C.PostProcessStage({ fragmentShader: atmosphere }));
    scene.postProcessStages.fxaa.enabled = true;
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
    this.update(initial, {}, 0, true);
  }

  get imageryReady() {
    const lat = this.carto.latitude;
    const x = Math.floor((1 + this.carto.longitude / Math.PI) * 2048);
    const y = Math.floor((1 - Math.asinh(Math.tan(lat)) / Math.PI) * 2048);
    return this.imagery.has(`${x}/${y}`);
  }

  async load(): Promise<void> {
    // 楼群用统一的本地东北天坐标。估算楼高仅用于展示，不参与地形取样和课目判定。
    void C.Model.fromGltfAsync({
      url: `${import.meta.env.BASE_URL}assets/chengdu.glb`,
      modelMatrix: C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(104.066, 30.657, 494)),
      upAxis: C.Axis.Z, forwardAxis: C.Axis.X, allowPicking: false,
      shadows: C.ShadowMode.CAST_ONLY,
    }).then(city => {
      if (this.disposed) { city.destroy(); return; }
      this.city = this.viewer.scene.primitives.add(city);
      city.show = false;
      city.errorEvent.addEventListener(() => this.callbacks.notice('楼群暂不可用，仍可查看卫星影像。'));
    }).catch(() => { if (!this.disposed) this.callbacks.notice('未能加载城区模型。'); });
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
          allowPicking: false, shadows: C.ShadowMode.DISABLED, customShader: this.lacquer,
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

  setView(view: FlightView, state: FlightState, standby: boolean): void {
    if (this.disposed) return;
    if (this.view === 'orbit' && view !== 'orbit') this.leaveOrbit();
    this.view = view;
    if (this.aircraft) this.aircraft.show = view !== 'cockpit';
    if (view === 'orbit') this.enterOrbit(state);
    else this.update(state, {}, 0, standby);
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
    control.minimumZoomDistance = 16;
    control.maximumZoomDistance = 1800;
    this.viewer.camera.lookAtTransform(
      this.transform,
      new C.HeadingPitchRange(state.heading + Math.PI * .6, -.35, 34),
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

  update(state: FlightState, input: FlightInput, dt: number, standby: boolean): void {
    if (this.disposed) return;
    const position = C.Cartesian3.fromDegrees(state.lon, state.lat, state.altitude, undefined, this.positionWorld);
    this.transform = C.Transforms.eastNorthUpToFixedFrame(position, undefined, this.transform);
    // 选课时的展示姿态只影响模型。开始课目后镜头平滑回到正后方，积分与航迹始终使用真实状态。
    if (standby && this.view === 'chase') this.preview = 1;
    else if (this.view !== 'chase' || this.reducedMotion.matches) this.preview = 0;
    else this.preview = Math.max(0, this.preview - dt / 1.25);
    const blend = this.preview * this.preview * (3 - 2 * this.preview);
    if (standby && !this.reducedMotion.matches) this.previewAngle += dt * .24;
    const side = state.region === 'tianfu' ? 1 : -1;
    const pose = blend ? { ...state, roll: state.roll - side * blend * .31, pitch: state.pitch + blend * .095 } : state;
    const basis = flightBasis(pose), f = basis.forward, up = basis.up, r = basis.right;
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
        const canvas = this.viewer.canvas;
        const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1);
        const narrow = canvas.clientWidth <= 1024 && aspect < 1.12;
        const compact = narrow && canvas.clientHeight <= 740;
        const offset = (state.region === 'jingrong' ? -.92 : state.region === 'jinjiang' ? -1.16 : 1.02);
        const angle = state.heading + (offset + Math.sin(this.previewAngle) * .072) * blend;
        const pitch = state.pitch * (1 - blend);
        const previewDistance = narrow ? (compact ? 21 : 18) : aspect > 2 ? 33 : 28;
        const distance = (43 + (previewDistance - 43) * blend) / Math.min(aspect, 1);
        const tilt = (.265 - blend * .087) - pitch;
        const back = distance * Math.cos(tilt);
        C.Cartesian3.fromElements(-Math.sin(angle) * back, -Math.cos(angle) * back, distance * Math.sin(tilt), this.eyeLocal);
        const heading = angle - (narrow ? 0 : (side < 0 ? .2 : .138) * blend);
        const flightTilt = narrow ? (compact ? .27 : .19) : Math.max(.151, .26 - .19 / aspect);
        const previewTilt = narrow ? (compact ? .441 : .38) : .159;
        const aim = pitch - flightTilt - (previewTilt - flightTilt) * blend;
        C.Cartesian3.fromElements(Math.sin(heading) * Math.cos(aim), Math.cos(heading) * Math.cos(aim), Math.sin(aim), this.lookLocal);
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
    // 地形服务切换时会短暂退回椭球。等到成都地表出现再显示楼群，避免初次加载时建筑悬空。
    if (this.city && !this.city.show && (this.viewer.scene.globe.getHeight(cart) ?? 0) > 0) this.city.show = true;
    // 屏幕上的粗层级地形在首屏可能高于出发海拔。离地和触地始终共用固定层级采样。
    const { lon, lat } = state;
    const grid = this.groundGrid;
    this.groundHeight = grid ? groundAt(grid, lon, lat) : null;
    if (this.sampling || performance.now() < this.retryAfter) return;
    if (grid && this.groundHeight !== null &&
        Math.max(Math.abs(lon - grid.lon), Math.abs(lat - grid.lat)) < GRID_RADIUS * GRID_STEP / 2) return;
    // 在采样区过半时预取下一片。切换空域后的旧请求不能覆盖新区域。
    const points: C.Cartographic[] = [];
    for (let y = -GRID_RADIUS; y <= GRID_RADIUS; y++) {
      for (let x = -GRID_RADIUS; x <= GRID_RADIUS; x++) {
        points.push(C.Cartographic.fromDegrees(lon + x * GRID_STEP, lat + y * GRID_STEP));
      }
    }
    this.sampling = points;
    C.sampleTerrain(this.terrain, 12, points, true).then(() => {
      if (!this.disposed && this.sampling === points) this.groundGrid = { lon, lat, points };
    }).catch(() => {
      if (this.sampling === points) this.retryAfter = performance.now() + 2000;
    }).finally(() => { if (this.sampling === points) this.sampling = undefined; });
  }

  resetGround(): void {
    this.sampling = undefined; this.groundGrid = undefined;
    this.groundHeight = null; this.retryAfter = 0; this.previewAngle = 0;
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.controls = [];
    if (!this.viewer.isDestroyed()) this.viewer.destroy();
    this.lacquer.destroy();
  }
}
