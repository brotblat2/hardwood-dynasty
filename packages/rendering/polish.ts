import * as THREE from 'three';
import type { Quality } from './index.ts';

export type ReflectionPart = {
  node: THREE.Object3D;
  color: THREE.Color;
  local: THREE.Matrix4;
};

export function part(node: THREE.Object3D, color: string, x: number, y: number, z: number,
  offsetY = 0, offsetZ = 0): ReflectionPart {
  return {node, color: new THREE.Color(color), local: new THREE.Matrix4().makeScale(x,y,z).setPosition(0,offsetY,offsetZ)};
}

// All reflected anatomy is projected from the live joint transforms. A single
// inexpensive instanced pass gives the lacquer softened moving silhouettes.
export function courtPolish(court: THREE.Mesh<THREE.PlaneGeometry>, renderer: THREE.WebGLRenderer) {
  const objects = new THREE.Scene();
  const mirror = new THREE.PerspectiveCamera();
  mirror.matrixAutoUpdate = false;
  mirror.matrixWorldAutoUpdate = false;
  const plane = new THREE.Matrix4().makeScale(1,-1,1);
  const transform = new THREE.Matrix4();
  const silhouettes = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1,8,6),
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide,toneMapped:false}), 224);
  silhouettes.frustumCulled = false;
  silhouettes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  objects.add(silhouettes);
  const image = new THREE.WebGLRenderTarget(1,1,{depthBuffer:true,generateMipmaps:false});
  let count=0;
  function project(parts: ReflectionPart[]) {
    for (const {node,color,local} of parts) {
      if(count>=silhouettes.instanceMatrix.count) break;
      transform.multiplyMatrices(node.matrixWorld,local);
      silhouettes.setMatrixAt(count,transform);
      silhouettes.setColorAt(count++,color);
    }
  }
  const mat = new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,toneMapped:false,
    uniforms: {
      reflected: {value:image.texture},
      texel: {value:new THREE.Vector2()},
    },
    vertexShader:`
      varying vec3 floorPoint;
      varying vec4 clip;
      void main() {
        vec4 p = modelMatrix * vec4(position,1.);
        floorPoint = p.xyz;
        clip = projectionMatrix * viewMatrix * p;
        gl_Position = clip;
      }`,
    fragmentShader:`
      uniform sampler2D reflected;
      uniform vec2 texel;
      varying vec3 floorPoint;
      varying vec4 clip;
      void main() {
        vec2 uv = clip.xy / clip.w * .5 + .5;
        vec3 ray = normalize(floorPoint - cameraPosition);
        float slope = max(.025, -ray.y);
        float edge = pow(1.-slope, 2.);
        float plank = floor(floorPoint.z * 6.897);
        float grain = fract(53.81*sin(plank*37.18));
        vec2 dy=vec2(0.,texel.y*(1.+grain*1.6));
        vec2 dx=vec2(texel.x*.75,0.);
        uv += (grain-.5)*dy;
        vec4 reflection = .3*texture2D(reflected,uv)
          + .20*(texture2D(reflected,uv-dy)+texture2D(reflected,uv+dy))
          + .15*(texture2D(reflected,uv-dx)+texture2D(reflected,uv+dx));
        // Trace the view ray to both banks of ceiling fixtures. The scale
        // increases at grazing angles as on a satin polyurethane finish.
        vec2 hit = floorPoint.xz + ray.xz*(14.7/slope);
        vec2 bulb = vec2(abs(mod(hit.x+1.25,2.5)-1.25), abs(abs(hit.y)-8.9));
        float falloff = 1.-smoothstep(15.3,19.,abs(hit.x));
        float glare = falloff*(.36*exp(-dot(bulb,bulb)*.55)+.56*exp(-dot(bulb,bulb)*2.8));
        float rim = .09*edge*exp(-abs(abs(hit.y)-15.)*.47);
        float highlight = glare*(.28+.37*edge)*(.78+.26*grain)+rim;
        float a = reflection.a*(.106+.14*edge)*(.87+.22*grain);
        float mixA = a+highlight*(1.-reflection.a);
        vec3 tint = reflection.rgb / max(.001,reflection.a);
        vec3 rgb = mix(vec3(.98,.97,1.),tint,a/max(.001,mixA));
        gl_FragColor = vec4(rgb, mixA);
        #include <colorspace_fragment>
      }`,
  });
  const film = new THREE.Mesh(court.geometry,mat);
  film.rotation.x=-Math.PI/2;
  film.position.y=.002;
  film.renderOrder=-1;
  const clear = new THREE.Color();
  function draw(camera: THREE.PerspectiveCamera, w:number,h:number,quality:Quality) {
    silhouettes.count=count;
    count=0;
    if (!film.visible) return;
    const ratio=Math.min(.55, (quality==='high'?610:354)/Math.max(w,h));
    image.setSize(Math.max(1,Math.round(w*ratio)),Math.max(1,Math.round(h*ratio)));
    mat.uniforms.texel.value.set(1/image.width,1/image.height);
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.matrixWorld.multiplyMatrices(plane,camera.matrixWorld);
    mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();
    silhouettes.instanceMatrix.needsUpdate=true;
    if(silhouettes.instanceColor) silhouettes.instanceColor.needsUpdate=true;
    const previous=renderer.getRenderTarget();
    const alpha=renderer.getClearAlpha();
    renderer.getClearColor(clear);
    renderer.setRenderTarget(image);
    renderer.setClearColor(0,0);
    renderer.render(objects,mirror);
    renderer.setRenderTarget(previous);
    renderer.setClearColor(clear,alpha);
  }
  function dispose(){
    image.dispose();
    silhouettes.geometry.dispose();
    silhouettes.material.dispose();
    silhouettes.dispose();
  }
  return {project,film,draw,dispose};
}
