import * as C from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import atmosphere from './atmosphere.glsl?raw';
import { STREETS } from './trackMap';
import {
  DEG, GRID_RADIUS, GRID_STEP, LANDMARKS, courseGates, flightBasis, groundAt,
  type GroundGrid, type FlightState, type FlightInput, type FlightView, type RegionId, type WeatherId,
} from './flight';

interface SceneCallbacks { ready: () => void; error: (message: string) => void; notice: (message: string) => void }
interface ControlNode { node: C.ModelNode; rest: C.Matrix4; current: C.Matrix4; type: 'pitch' | 'roll' | 'yaw'; sign: number; angle: number }
interface WeatherPreset {
  sunLocal: [number, number, number];
  lightColor: [number, number, number];
  lightIntensity: number;
  horizonCool: [number, number, number];
  horizonWarm: [number, number, number];
  zenith: [number, number, number];
  fogDensity: number;
  warmStrength: number;
  cloudMix: number;
  cloudBias: number;
  skyBg: string;
}

const WEATHER_PRESETS: Record<WeatherId, WeatherPreset> = {
  sunset: {
    sunLocal: [0.95, 0.235, 0.097],
    lightColor: [1, 0.906, 0.766],
    lightIntensity: 2.8,
    horizonCool: [0.74, 0.84, 0.91],
    horizonWarm: [0.94, 0.79, 0.63],
    zenith: [0.071, 0.29, 0.555],
    fogDensity: 0.00023,
    warmStrength: 0.72,
    cloudMix: 0.67,
    cloudBias: -0.06,
    skyBg: '#82b2cc',
  },
  day: {
    sunLocal: [0.45, 0.32, 0.83],
    lightColor: [0.98, 0.985, 1.0],
    lightIntensity: 3.2,
    horizonCool: [0.76, 0.86, 0.94],
    horizonWarm: [0.98, 0.95, 0.88],
    zenith: [0.11, 0.39, 0.72],
    fogDensity: 0.00015,
    warmStrength: 0.38,
    cloudMix: 0.58,
    cloudBias: -0.08,
    skyBg: '#88bedb',
  },
  mist: {
    sunLocal: [0.72, 0.28, 0.48],
    lightColor: [0.89, 0.93, 0.98],
    lightIntensity: 2.2,
    horizonCool: [0.72, 0.78, 0.84],
    horizonWarm: [0.85, 0.87, 0.89],
    zenith: [0.35, 0.46, 0.58],
    fogDensity: 0.00065,
    warmStrength: 0.16,
    cloudMix: 0.96,
    cloudBias: 0.14,
    skyBg: '#8ea3b5',
  },
};

function wrapDelta(target: number, current: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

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
  private weather: WeatherId = 'sunset';
  private showGuides = true;
  private preview = 1;
  private previewAngle = 0;
  private camHeading = 0;
  private camPitch = 0;
  private camRoll = 0;
  private camInitialized = false;
  private baseFov = C.Math.toRadians(60);
  private guideLines?: C.PolylineCollection;
  private guideLabels?: C.LabelCollection;
  private gateLines: { line: C.Polyline; distance: number; passed: boolean }[] = [];
  private gateRegion?: RegionId;
  private trailCollection?: C.PolylineCollection;
  private trailLine?: C.Polyline;
  private trailPoints: C.Cartesian3[] = [];
  private lastTrailPos?: C.Cartesian3;
  private weatherUniforms = {
    u_sunLocal: new C.Cartesian3(0.95, 0.235, 0.097),
    u_horizonCool: new C.Cartesian3(0.74, 0.84, 0.91),
    u_horizonWarm: new C.Cartesian3(1.0, 0.844, 0.645),
    u_zenith: new C.Cartesian3(0.071, 0.29, 0.555),
    u_fogDensity: 0.0004,
    u_warmStrength: 1.0,
    u_cloudMix: 0.93,
    u_cloudBias: 0.0,
  };
  private lacquer = new C.CustomShader({
    fragmentShaderText: `
      void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
        vec3 view = normalize(-fsInput.attributes.positionEC);
        vec3 normal = material.normalEC;
        float rim = pow(max(0., 1. - abs(dot(normal, view))), 3.);
        vec3 reflection = czm_inverseViewRotation * reflect(-view, normal);
        float sky = dot(reflection, normalize(czm_viewerPositionWC));
        float specular = pow(max(0., dot(reflection, czm_lightDirectionWC)), 70.);
        vec3 coat = mix(vec3(.025,.035,.045), vec3(.24,.37,.48), smoothstep(-.08,.18,sky));
        if (material.roughness < .2) {
          coat += vec3(.67,.53,.32) * exp(-abs(sky-.085)*16.);
          material.emissive += coat * (.18 + .38 * rim) + .45 * specular;
        } else {
          material.emissive += .10 * rim * coat + .06 * specular;
        }
      }`,
  });
  // 窗灯只在暮色亮起，玻璃幕墙和金属包边随观察角度反射天光。
  private facade = new C.CustomShader({
    uniforms: { u_lights: { type: C.UniformType.FLOAT, value: 0 } },
    fragmentShaderText: `
      void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
        material.emissive *= u_lights;
        if (material.roughness < .42) {
          vec3 view = normalize(-fsInput.attributes.positionEC);
          vec3 reflected = czm_inverseViewRotation * reflect(-view, material.normalEC);
          float elevation = dot(reflected, normalize(czm_viewerPositionWC));
          float rim = pow(max(0., 1. - abs(dot(view, material.normalEC))), 3.);
          vec3 sky = mix(vec3(.03,.047,.055), vec3(.27,.41,.55), smoothstep(-.28,.16,elevation));
          float sun = pow(max(0., dot(reflected, czm_lightDirectionWC)), 26.);
          material.emissive += sky * (.16 + rim * .46) + vec3(.44,.32,.18) * sun;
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
  private lightOrigin: { lon: number; lat: number };
  groundHeight: number | null = null;

  constructor(container: HTMLElement, private callbacks: SceneCallbacks, initial: FlightState) {
    this.lightOrigin = { lon: initial.lon, lat: initial.lat };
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
      shouldAnimate: false, shadows: window.innerWidth > 900, scene3DOnly: true, msaaSamples: 4,
      showRenderLoopErrors: false,
      contextOptions: { webgl: { alpha: false, powerPreference: 'high-performance', antialias: false } },
    });
    this.viewer.imageryLayers.add(new C.ImageryLayer(imagery, {
      minimumTerrainLevel: 10, saturation: .78, contrast: 1.06, brightness: .96,
    }));
    // 只给两片近景补道路、绿地和岸线，透明区域仍然使用卫星影像。
    for (const [area, tileWidth, tileHeight, west, south, east, north] of [
      ['central', 3072, 2688, 104.043, 30.634, 104.106, 30.682],
      ['south', 1792, 1792, 104.045, 30.568, 104.086, 30.602],
    ] as const) {
      const details = new C.SingleTileImageryProvider({
        url: `${import.meta.env.BASE_URL}assets/chengdu-${area}.webp`, tileWidth, tileHeight,
        rectangle: C.Rectangle.fromDegrees(west, south, east, north),
      });
      this.viewer.imageryLayers.add(new C.ImageryLayer(details, { minimumTerrainLevel: 9 }));
    }
    this.viewer.useBrowserRecommendedResolution = false;
    this.viewer.resolutionScale = Math.min(devicePixelRatio || 1, 1.5) / (devicePixelRatio || 1);
    this.viewer.targetFrameRate = 60;
    const frustum = this.viewer.camera.frustum;
    if (frustum instanceof C.PerspectiveFrustum && frustum.fov) this.baseFov = frustum.fov;
    const scene = this.viewer.scene;
    scene.shadowMap.maximumDistance = 2600;
    scene.shadowMap.darkness = .58;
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
    this.applyWeather('sunset');
    scene.postProcessStages.add(new C.PostProcessStage({
      fragmentShader: atmosphere,
      uniforms: {
        u_sunLocal: () => this.weatherUniforms.u_sunLocal,
        u_horizonCool: () => this.weatherUniforms.u_horizonCool,
        u_horizonWarm: () => this.weatherUniforms.u_horizonWarm,
        u_zenith: () => this.weatherUniforms.u_zenith,
        u_fogDensity: () => this.weatherUniforms.u_fogDensity,
        u_warmStrength: () => this.weatherUniforms.u_warmStrength,
        u_cloudMix: () => this.weatherUniforms.u_cloudMix,
        u_cloudBias: () => this.weatherUniforms.u_cloudBias,
      },
    }));
    scene.postProcessStages.fxaa.enabled = true;
    this.initSpatialGuides(initial.region);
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

  private initSpatialGuides(region: RegionId): void {
    const scene = this.viewer.scene;
    const labels = scene.primitives.add(new C.LabelCollection({ scene }));
    const lines = scene.primitives.add(new C.PolylineCollection());
    const trail = scene.primitives.add(new C.PolylineCollection());
    this.guideLabels = labels;
    this.guideLines = lines;
    this.trailCollection = trail;
    this.trailLine = trail.add({
      positions: [],
      width: 2.2,
      material: C.Material.fromType('Color', { color: C.Color.fromCssColorString('#f2c574').withAlpha(0.55) }),
    });
    trail.show = false;

    // 成都真实地标浮标与细垂线（仅飞行中可见，避免遮挡选课页主画面）
    for (const lm of LANDMARKS) {
      const top = C.Cartesian3.fromDegrees(lm.lon, lm.lat, lm.altitude + 90);
      const base = C.Cartesian3.fromDegrees(lm.lon, lm.lat, lm.altitude);
      lines.add({
        positions: [base, top],
        width: 1.2,
        material: C.Material.fromType('Color', { color: C.Color.fromCssColorString('#eef2f7').withAlpha(0.38) }),
      });
      labels.add({
        position: top,
        text: lm.name,
        font: '500 12px "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif',
        fillColor: C.Color.fromCssColorString('#eef2f7'),
        outlineColor: C.Color.fromCssColorString('#0d131d'),
        outlineWidth: 3,
        style: C.LabelStyle.FILL_AND_OUTLINE,
        showBackground: true,
        backgroundColor: C.Color.fromCssColorString('#0d131d').withAlpha(0.62),
        backgroundPadding: new C.Cartesian2(8, 4),
        verticalOrigin: C.VerticalOrigin.BOTTOM,
        pixelOffset: new C.Cartesian2(0, -4),
        distanceDisplayCondition: new C.DistanceDisplayCondition(260, 6800),
        translucencyByDistance: new C.NearFarScalar(1400, 0.94, 6500, 0.0),
      });
    }
    this.rebuildGates(region);
    labels.show = false;
    lines.show = false;
  }

  private rebuildGates(region: RegionId): void {
    if (!this.guideLines || this.gateRegion === region) return;
    for (const gate of this.gateLines) this.guideLines.remove(gate.line);
    this.gateLines = [];
    this.gateRegion = region;
    const amberMat = C.Material.fromType('Color', { color: C.Color.fromCssColorString('#e6ae53').withAlpha(0.72) });
    for (const gate of courseGates(region)) {
      const center = C.Cartesian3.fromDegrees(gate.lon, gate.lat, gate.altitude);
      const enu = C.Transforms.eastNorthUpToFixedFrame(center);
      const rightX = Math.cos(gate.heading);
      const rightY = -Math.sin(gate.heading);
      const radius = 58;
      const sides = 8;
      const ring: C.Cartesian3[] = [];
      for (let i = 0; i <= sides; i++) {
        const theta = (i / sides) * Math.PI * 2 + Math.PI / sides;
        const r = Math.cos(theta) * radius;
        const z = Math.sin(theta) * radius * 0.72;
        const local = new C.Cartesian3(rightX * r, rightY * r, z);
        ring.push(C.Matrix4.multiplyByPoint(enu, local, new C.Cartesian3()));
      }
      const line = this.guideLines.add({ positions: ring, width: 2, material: amberMat });
      this.gateLines.push({ line, distance: gate.distance, passed: false });
    }
  }

  setWeather(weather: WeatherId): void {
    if (this.disposed || this.weather === weather) return;
    this.applyWeather(weather);
  }

  private applyWeather(weather: WeatherId): void {
    this.weather = weather;
    this.facade.setUniform('u_lights', weather === 'sunset' ? .7 : 0);
    const p = WEATHER_PRESETS[weather];
    C.Cartesian3.fromElements(p.sunLocal[0], p.sunLocal[1], p.sunLocal[2], this.weatherUniforms.u_sunLocal);
    C.Cartesian3.fromElements(p.horizonCool[0], p.horizonCool[1], p.horizonCool[2], this.weatherUniforms.u_horizonCool);
    C.Cartesian3.fromElements(p.horizonWarm[0], p.horizonWarm[1], p.horizonWarm[2], this.weatherUniforms.u_horizonWarm);
    C.Cartesian3.fromElements(p.zenith[0], p.zenith[1], p.zenith[2], this.weatherUniforms.u_zenith);
    this.weatherUniforms.u_fogDensity = p.fogDensity;
    this.weatherUniforms.u_warmStrength = p.warmStrength;
    this.weatherUniforms.u_cloudMix = p.cloudMix;
    this.weatherUniforms.u_cloudBias = p.cloudBias;

    const scene = this.viewer.scene;
    scene.backgroundColor = C.Color.fromCssColorString(p.skyBg);
    scene.fog.density = p.fogDensity * 1.35;
    const enu = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(this.lightOrigin.lon, this.lightOrigin.lat));
    // 天空太阳、机身高光和楼群投影共用一个光源方向，避免日落与阴影相互矛盾。
    scene.light = new C.DirectionalLight({
      direction: C.Matrix4.multiplyByPointAsVector(
        enu,
        C.Cartesian3.normalize(new C.Cartesian3(-p.sunLocal[0], -p.sunLocal[1], -p.sunLocal[2]), new C.Cartesian3()),
        new C.Cartesian3(),
      ),
      color: new C.Color(p.lightColor[0], p.lightColor[1], p.lightColor[2]),
      intensity: p.lightIntensity,
    });
    // 自定义天空不参与 Cesium 默认环境采样，以同色天空漫射补足背光面，保留直接光的曲面层次。
    for (const model of [this.aircraft, this.city]) {
      if (!model) continue;
      const fill = model === this.city ? 1.5 : weather === 'sunset' ? 1.2 : .9;
      model.imageBasedLighting.sphericalHarmonicCoefficients = Array.from({ length: 9 }, (_, i) =>
        i === 0 ? new C.Cartesian3(p.horizonCool[0] * fill, p.horizonCool[1] * fill, p.horizonCool[2] * fill) : new C.Cartesian3(),
      );
    }
  }

  setGuides(enabled: boolean): void {
    this.showGuides = enabled;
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
      // 保留楼群落在街区上的投影，避免低角度光源在幕墙和屋面产生自阴影条纹。
      shadows: C.ShadowMode.CAST_ONLY, customShader: this.facade,
      credit: new C.Credit('<a href="https://doi.org/10.5281/zenodo.7064268">估算楼高 · W. Wu / CNBH-10m</a>'),
    }).then(city => {
      if (this.disposed) { city.destroy(); return; }
      this.city = this.viewer.scene.primitives.add(city);
      this.applyWeather(this.weather);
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
          this.applyWeather(this.weather);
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

    // 同步空间引导门框、地标浮标与 3D 航迹丝带
    const guidesVisible = this.showGuides && !standby && this.view !== 'orbit';
    if (this.guideLabels) this.guideLabels.show = guidesVisible;
    if (this.guideLines) this.guideLines.show = guidesVisible;
    if (this.gateRegion !== state.region) this.rebuildGates(state.region);
    if (guidesVisible) {
      for (const gate of this.gateLines) {
        const passed = state.distance >= gate.distance;
        if (passed !== gate.passed) {
          gate.passed = passed;
          gate.line.material = C.Material.fromType('Color', {
            color: C.Color.fromCssColorString(passed ? '#58c9a5' : '#e6ae53').withAlpha(passed ? 0.56 : 0.72),
          });
        }
      }
    }
    if (this.trailCollection && this.trailLine) {
      const showTrail = !standby && this.view !== 'cockpit' && this.showGuides;
      this.trailCollection.show = showTrail && this.trailPoints.length > 1;
      if (!standby && !state.crashed) {
        if (!this.lastTrailPos || C.Cartesian3.distance(position, this.lastTrailPos) >= 22) {
          const clone = C.Cartesian3.clone(position);
          this.lastTrailPos = clone;
          this.trailPoints.push(clone);
          if (this.trailPoints.length > 150) this.trailPoints.shift();
          this.trailLine.positions = this.trailPoints;
        }
      }
    }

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

    // 柔和追尾相机惯性滞后与空速 FOV 呼吸感（开启减少动态效果时保持刚性）
    if (!this.camInitialized || standby || dt <= 0 || this.reducedMotion.matches) {
      this.camHeading = state.heading;
      this.camPitch = state.pitch;
      this.camRoll = 0;
      this.camInitialized = true;
    } else {
      const k = 1 - Math.exp(-7.2 * dt);
      this.camHeading += wrapDelta(state.heading, this.camHeading) * k;
      this.camPitch += (state.pitch - this.camPitch) * k;
      this.camRoll += (state.roll * 0.16 - this.camRoll) * (1 - Math.exp(-5.5 * dt));
    }

    const frustum = this.viewer.camera.frustum;
    if (frustum instanceof C.PerspectiveFrustum) {
      const speedDelta = standby || this.reducedMotion.matches ? 0 : Math.max(-0.25, Math.min(1, (state.speed - 160) / 180));
      const targetFov = this.baseFov + speedDelta * C.Math.toRadians(6.5);
      frustum.fov = frustum.fov ? frustum.fov + (targetFov - frustum.fov) * (dt > 0 ? 1 - Math.exp(-4 * dt) : 1) : targetFov;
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
        const baseHeading = blend > 0.01 ? state.heading : this.camHeading;
        const angle = baseHeading + (offset + Math.sin(this.previewAngle) * .072) * blend;
        const pitch = (blend > 0.01 ? state.pitch : this.camPitch) * (1 - blend);
        const previewDistance = narrow ? (compact ? 21 : 18) : aspect > 2 ? 33 : 28;
        const speedPull = standby || this.reducedMotion.matches ? 0 : Math.max(-2, Math.min(4.5, (state.speed - 160) * 0.025));
        const distance = (43 + speedPull + (previewDistance - 43) * blend) / Math.min(aspect, 1);
        const tilt = (.265 - blend * .087) - pitch;
        const back = distance * Math.cos(tilt);
        C.Cartesian3.fromElements(-Math.sin(angle) * back, -Math.cos(angle) * back, distance * Math.sin(tilt), this.eyeLocal);
        const heading = angle - (narrow ? 0 : (side < 0 ? .2 : .138) * blend);
        const flightTilt = narrow ? (compact ? .27 : .19) : Math.max(.151, .26 - .19 / aspect);
        const previewTilt = narrow ? (compact ? .441 : .38) : .159;
        const aim = pitch - flightTilt - (previewTilt - flightTilt) * blend;
        C.Cartesian3.fromElements(Math.sin(heading) * Math.cos(aim), Math.cos(heading) * Math.cos(aim), Math.sin(aim), this.lookLocal);
        const bank = this.camRoll * (1 - blend);
        C.Cartesian3.fromElements(Math.cos(heading) * Math.sin(bank), -Math.sin(heading) * Math.sin(bank), Math.cos(bank), this.upLocal);
      }
      const direction = C.Cartesian3.normalize(
        C.Matrix4.multiplyByPointAsVector(this.transform, this.lookLocal, this.dirWorld),
        this.dirWorld,
      );
      const upWorld = C.Cartesian3.normalize(
        C.Matrix4.multiplyByPointAsVector(this.transform, this.upLocal, this.upWorld),
        this.upWorld,
      );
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
    // 屏幕上的粗层级地形在首屏可能高于出发海拔。离地和触地始终共用固定层级采样。
    const { lon, lat } = state;
    const grid = this.groundGrid;
    this.groundHeight = grid ? groundAt(grid, lon, lat) : null;
    // 粗地形也有正高程。楼脚下延 10 米，首次显示时等地表误差落到这段范围内。
    if (this.city && !this.city.show) {
      const globe = this.viewer.scene.globe;
      const surface = globe.getHeight(cart);
      if (surface && (this.groundHeight === null ? globe.tilesLoaded : Math.abs(surface - this.groundHeight) < 10)) {
        this.city.show = true;
      }
    }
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
    this.camInitialized = false;
    this.trailPoints = [];
    this.lastTrailPos = undefined;
    if (this.trailLine) this.trailLine.positions = [];
    for (const gate of this.gateLines) {
      gate.passed = false;
      gate.line.material = C.Material.fromType('Color', { color: C.Color.fromCssColorString('#e6ae53').withAlpha(0.72) });
    }
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.controls = [];
    if (!this.viewer.isDestroyed()) this.viewer.destroy();
    this.lacquer.destroy();
    this.facade.destroy();
  }
}
