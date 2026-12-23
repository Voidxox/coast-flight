uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform vec3 u_sunLocal;
uniform vec3 u_horizonCool;
uniform vec3 u_horizonWarm;
uniform vec3 u_zenith;
uniform float u_fogDensity;
uniform float u_warmStrength;
uniform float u_cloudMix;
uniform float u_cloudBias;
in vec2 v_textureCoordinates;

// 用世界坐标投影云层，镜头转动时云与地平线保持一致。
float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031, .11369, .13787));
    q += dot(q, q.yzx + 19.19);
    return fract((q.x + q.y) * q.z);
}

float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}

float clouds(vec2 p) {
    float value = 0.;
    float weight = .53;
    for (int i = 0; i < 6; i++) {
        value += weight * noise2(p);
        weight *= .49;
        p = mat2(1.64, 1.28, -1.28, 1.64) * p + 23.5;
    }
    return value;
}

void main() {
    vec2 uv = v_textureCoordinates;
    vec3 rgb = texture(colorTexture, uv).rgb;
    float depth = texture(depthTexture, uv).r;
    vec4 eye = czm_windowToEyeCoordinates(gl_FragCoord.xy, depth);
    vec3 ray = normalize(czm_inverseViewRotation * eye.xyz);
    vec3 up = normalize(czm_viewerPositionWC);
    float elevation = dot(ray, up);
    vec3 east = normalize(cross(vec3(0,0,1),up));
    vec3 north = cross(up, east);
    vec3 sunlight = normalize(u_sunLocal.x * east + u_sunLocal.y * north + u_sunLocal.z * up);
    float sun = clamp(dot(ray, sunlight), 0., 1.);
    float warm = pow(sun, 6.) * u_warmStrength;
    vec3 horizon = mix(u_horizonCool, u_horizonWarm, warm);
    if (depth >= 1.) {
        vec3 sky = mix(horizon, u_zenith, 1. - exp(-max(elevation - .024, 0.) * 5.65));
        vec2 plane = vec2(dot(ray,east), dot(ray,north)) / (max(elevation,0.) + .058);
        vec2 p = plane * vec2(.98,1.35) + vec2(12.,24.);
        float body = clouds(p) + u_cloudBias;
        float density = smoothstep(.45,.69,body) * smoothstep(.035,.146,elevation);
        float edge = clamp((body - noise2(p + vec2(.07,.09))) * 2. + .52,0.,1.);
        vec3 cloud = mix(vec3(.74,.795,.857), vec3(1.,.977,.933), edge) + .075 * warm;
        rgb = mix(sky, cloud, density * u_cloudMix);
        rgb += u_horizonWarm * u_warmStrength * (.09*pow(sun,32.) + .24*pow(sun,450.) + .45*smoothstep(.99988,.99997,sun));
    } else {
        // 只在远处增加空气散射，避免近景机身、楼体和地面共用一层灰雾。
        float distanceM = length(eye.xyz) / max(eye.w, .0000001);
        float amount = 1. - exp(-max(0., distanceM - 260.) * u_fogDensity);
        vec3 ground = (rgb - .38) * 1.07 + vec3(.36,.374,.389);
        ground = mix(ground,vec3(dot(ground,vec3(.2126,.7152,.0722))),.06);
        rgb = mix(rgb,ground,smoothstep(55.,180.,distanceM));
        rgb = mix(rgb, horizon, amount);
    }
    out_FragColor = vec4(rgb,1.);
}
