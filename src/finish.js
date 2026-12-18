import * as T from 'three'
export function finish(){
 // Depth-based contact shading. Sample in screen space so the creases follow the moving crowns.
const depthTarget=new T.WebGLRenderTarget(1,1,{depthTexture:new T.DepthTexture(1,1),samples:4,type:T.HalfFloatType})
const composite=new T.Scene(),ortho=new T.OrthographicCamera(-1,1,1,-1,0,2)
const post=new T.ShaderMaterial({
 uniforms:{surface:{value:depthTarget.texture},depthMap:{value:depthTarget.depthTexture},size:{value:new T.Vector2()},units:{value:1},clip:{value:new T.Vector3()},background:{value:new T.Color(0x303c49)}},
 vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
 fragmentShader:`varying vec2 v;
 uniform highp sampler2D surface,depthMap;
 uniform vec2 size;uniform float units;
 uniform vec3 clip,background;
 float depth(vec2 p){
  float d=texture2D(depthMap,p).r;
  return clip.z>.5 ? mix(clip.x,clip.y,d) : clip.x*clip.y/mix(clip.y,clip.x,d);
 }
 void main(){
 vec4 col=texture2D(surface,v);
 if(col.a<.01){gl_FragColor=vec4(background,1.);
 #include <colorspace_fragment>
 return;}
 float z=depth(v),ao=0.;
 float turn=6.28318*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
 vec2 dx=vec2(2./size.x,0.),dy=vec2(0.,2./size.y);vec2 grad=vec2(depth(v+dx)-depth(v-dx),depth(v+dy)-depth(v-dy))*.25;grad=clamp(grad,vec2(-units*2.),vec2(units*2.));
 for(int i=0;i<24;i++){
 float k=(float(i)+.5)/24.;float dist=.085+3.45*k*k;
 vec2 off=vec2(cos(turn),sin(turn))*dist/units;
 off=floor(off+.5);float diff=z-depth(v+off/size);
 float delta=diff+dot(grad,off)*.84;
 ao+=smoothstep(.04+dist*.09,.19+dist*.65,delta)*(1.-smoothstep(2.6,8.,abs(diff)));
 turn+=2.399963;
 }
 float shade=clamp(1.-ao*.052,.40,1.);
 col.rgb*=vec3(shade*.91+.09,shade,shade);
 // Preserve high luminance detail in the enamel.
 col.rgb=mix(col.rgb,.78+.22*(1.-exp(-max(col.rgb-.78,vec3(0.))/.22)),step(.78,col.rgb));
 gl_FragColor=vec4(col.rgb+(1.-col.a)*background,1.);
 #include <colorspace_fragment>
 }`
})
composite.add(new T.Mesh(new T.PlaneGeometry(2,2),post))

return {depthTarget,post,composite,ortho}
}