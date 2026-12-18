import {BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Matrix4, Mesh, ShaderMaterial, type Texture} from 'three'
import type {Pose} from './case'
import type {Part} from './types'

// Same displacement scale in both forward rendering and the scan overlay.
export const displacementColor = `vec3 displacementColor(float distanceMoved) {
  float hue = .57 - .56 * min(1.,distanceMoved/3.);
  vec3 k = mod(vec3(0.,8.,4.) + hue*12.,12.);
  return .55 - .3645*clamp(min(k-3.,9.-k),-1.,1.);
}`

// The original UVs follow each crown and the fitted gum collar. Reuse the
// model's color, tangent detail and cavity maps in a single forward pass.
export function archMaterial(kind: Part['kind'], lower: boolean,
  maps: {atlas: Texture[], detail: {value: number}}) {
  const gum = kind === 'gingiva'
  const base = kind === 'base'
  return new ShaderMaterial({
    side: base ? DoubleSide : FrontSide,
    defines: base ? {BASE: 1} : gum ? {GUM: 1} : lower ? {LOWER: 1} : {},
    uniforms: {
      selected: {value: 0},
      collarShadow: {value: 0},
      biteShadow: {value: 0},
      displacement: {value: false},
      detail: maps.detail,
      albedo: {value: maps.atlas[0]},
      relief: {value: maps.atlas[1]},
      cavity: {value: maps.atlas[2]},
      ...(gum ? {crowns: {value: Array.from({length: 14}, () => new Matrix4())}} : {}),
    },
    vertexShader: `
      #ifdef GUM
        uniform mat4 crowns[14];
        attribute vec3 neighbors, weights;
      #elif !defined(BASE)
        attribute vec2 personal;
        attribute float collar;
        uniform bool displacement;
        ${displacementColor}
      #endif
      varying vec3 n, eye;
      varying vec2 tex;
      varying float edge, height, margin;
      varying vec3 heat;
      void main() {
        vec3 p = position;
        vec3 direction = normal;
        #ifdef GUM
          for (int i=0;i<3;i++) {
            mat4 crown = crowns[int(neighbors[i])];
            p += ((crown * vec4(position,1.)).xyz - position) * weights[i];
            direction += (mat3(crown) * normal - normal) * weights[i];
          }
          edge = smoothstep(4.,14.,abs(position.y));
        #elif defined(BASE)
          edge = smoothstep(5.,16.,abs(position.y));
        #else
          edge = personal.y;
          margin = collar;
          if (displacement) heat = displacementColor(distance(position,(modelMatrix*vec4(position,1.)).xyz));
        #endif
        n = normalMatrix * direction;
        height = p.y;
        tex = uv;
        vec4 view = modelViewMatrix * vec4(p,1.);
        eye = view.xyz;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform float selected, detail, collarShadow, biteShadow;
      uniform bool displacement;
      uniform sampler2D albedo, relief, cavity;
      varying vec3 n, eye;
      varying vec2 tex;
      varying float edge, height, margin;
      varying vec3 heat;
      #define USE_NORMALMAP_TANGENTSPACE
      #include <normalmap_pars_fragment>
      void main() {
        vec3 N = normalize(n);
        vec3 V = isOrthographic ? vec3(0.,0.,1.) : normalize(-eye);
        float ao = 1.;
        #ifdef BASE
          N *= gl_FrontFacing ? 1. : -1.;
          vec3 base = mix(vec3(.54,.166,.16),vec3(.34,.078,.083),edge);
        #else
          vec3 pigment = texture2D(albedo,tex).rgb;
          float crease = texture2D(cavity,tex).r - .5;
          vec2 bump = texture2D(relief,tex).rg * 2. - 1.;
          mat3 frame = getTangentFrame(eye,N,tex);
          #ifdef GUM
            // Cooler, deeper rose toward the base. Let the mapped margin
            // stay lighter, with broad, low-intensity wet reflections.
            vec3 base = mix(vec3(.65,.22,.21),vec3(.37,.082,.093),edge);
            base = mix(base,pigment * vec3(.84,.91,1.19),.53 * detail);
            ao = clamp(1. + crease * detail * 1.16,.54,1.11);
            N = normalize(frame * vec3(bump * (.34 * detail),1.));
          #else
            // Warm neck, ivory body, and cooler light at the thin edge.
            float body = smoothstep(.10,.67,edge);
            float tip = smoothstep(.77,.97,edge);
            vec3 base = mix(vec3(.69,.49,.32),vec3(.92,.855,.744),body);
            base = mix(base,pigment * vec3(.99,1.18,1.41),.38 * detail);
            base = mix(base,vec3(.66,.76,.81),.46 * tip);
            ao = clamp(1. + crease * detail * 1.4,.49,1.10);
            ao *= 1. - .44 * margin * collarShadow;
            #ifdef LOWER
              ao *= 1. - .32 * biteShadow * smoothstep(-4.,.25,height);
            #endif
            N = normalize(frame * vec3(bump * (.40 * detail),1.));
          #endif
        #endif
        float forward = max(0.,dot(N,V));
        float key = max(0.,dot(N,normalize(vec3(-.44,.55,1.))));
        float fill = max(0.,dot(N,normalize(vec3(.65,-.25,1.))));
        float light = .12 + .38 * key + .18 * fill + .39 * forward;
        light *= .69 + .31 * smoothstep(.0,.64,forward);
        vec3 R = reflect(-V,N);
        vec2 panel = (R.xy - vec2(-.30,.41)) * vec2(2.6,10.);
        vec2 strip = (R.xy - vec2(.53,-.16)) * vec2(9.,2.9);
        float gloss = (exp(-dot(panel,panel)) + .64 * exp(-dot(strip,strip))) * smoothstep(.0,.55,R.z);
        float rim = (1.-forward)*(1.-forward);
        #if defined(GUM) || defined(BASE)
          vec3 surface = base * light + vec3(.98,.82,.81) * (.11 * gloss + .04 * rim);
        #else
          vec3 surface = base * light + vec3(.92,.97,1.) * (.29 * gloss + .073 * rim);
        #endif
        surface *= ao;
        vec3 selection = mix(vec3(.04,.66,.63),vec3(.58,.98,.93),forward);
        gl_FragColor = vec4(mix(surface,selection,selected*(.78-.53*forward)),1.);
        #include <colorspace_fragment>
        #if !defined(GUM) && !defined(BASE)
          if (displacement) gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(heat,1.)).rgb,.85);
        #endif
      }
    `,
  })
}

export function updateCollar(material: ShaderMaterial, teeth: string[], transforms: Pose) {
  const matrices: Matrix4[] = material.uniforms.crowns.value
  teeth.forEach((id, i) => matrices[i].copy(transforms[id]))
}

// Only the reference model has a known small, indexed set of crowns. Keep
// picking and editing on the original meshes, but draw the transparent
// silhouettes in a single call per arch. No per-stage vertex uploads.
export function archOutline(teeth: Part[]) {
  const geometry = new BufferGeometry()
  const vertices = teeth.reduce((sum,t) => sum + t.geometry.attributes.position.count, 0)
  const indices = teeth.reduce((sum,t) => sum + t.geometry.index!.count, 0)
  const positions = new Float32Array(vertices * 3)
  const normals = new Float32Array(vertices * 3)
  const ids = new Uint8Array(vertices)
  const index = new Uint16Array(indices)
  let vertex = 0, offset = 0
  teeth.forEach(({geometry: g}, i) => {
    const {position, normal} = g.attributes
    positions.set(position.array, vertex * 3)
    normals.set(normal.array, vertex * 3)
    ids.fill(i, vertex, vertex + position.count)
    for (const j of g.index!.array) index[offset++] = vertex + j
    vertex += position.count
  })
  geometry.setAttribute('position',new BufferAttribute(positions,3))
  geometry.setAttribute('normal',new BufferAttribute(normals,3))
  geometry.setAttribute('tooth',new BufferAttribute(ids,1))
  geometry.setIndex(new BufferAttribute(index,1))

  const current = teeth.map(() => new Matrix4())
  const reference = teeth.map(() => new Matrix4())
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    defines: {COUNT: teeth.length},
    uniforms: {current: {value: current}, reference: {value: reference}},
    vertexShader: `
      varying vec3 n;
      varying float moved;
      attribute float tooth;
      uniform mat4 current[COUNT], reference[COUNT];
      void main() {
        int i = int(tooth);
        mat4 start = reference[i];
        if (start[3][3] == 0.) {
          gl_Position = vec4(2.,2.,2.,1.);
          return;
        }
        vec4 p = start * vec4(position,1.);
        moved = length((current[i] * vec4(position,1.) - p).xyz);
        n = normalMatrix * mat3(start) * normal;
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }
    `,
    fragmentShader: `
      varying vec3 n;
      varying float moved;
      void main() {
        float rim = 1. - smoothstep(.05,.6,abs(normalize(n).z));
        float visibility = smoothstep(.0,.35,moved);
        gl_FragColor = vec4(.012,.64,.67,(.042+.78*rim)*visibility);
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new Mesh(geometry,material)
  mesh.frustumCulled = false
  function update(pose: Pose, other: Pose | undefined, shift: number) {
    mesh.visible = false
    if (!other) return
    mesh.position.y = shift
    teeth.forEach(({id}, i) => {
      // The last component is always 1 for a rigid transform. Zero masks
      // unchanged and isolated-out crowns without another uniform array.
      if (!other[id] || !pose[id] || other[id].equals(pose[id])) {
        reference[i].elements[15] = 0
        return
      }
      reference[i].copy(other[id])
      current[i].copy(pose[id])
      mesh.visible = true
    })
  }
  return {mesh, update}
}
