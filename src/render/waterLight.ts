// The same suspended material filters light along every submerged ray.
// Green light survives furthest in eroded estuaries. A mineral basin
// preserves a longer blue path and a short violet surface reflection.
export const waterLight = `
// Distance to the edge of the streamed map is horizontal. The seabed,
// dry rock, and transparent sheet must all disappear at the same range.
fn mapEdge(delta:vec2f,rangeM:f32) -> f32 {
  return smoothstep(.59,.947,length(delta)/rangeM);
}
// Path colour and extinction in the layer of air in front of a
// surface. The translucent sheet and the visible bed must return
// the same atmospheric light all the way to the coast.
fn airLayer(dist:f32,mist:f32,climate:vec4f,heat:f32,optic:vec4f,sundust:f32,coast:f32) -> vec4f {
  let loom=climate.x;
  let fogColor=mix(mix(vec3f(.163,.714,.914),vec3f(.274,.603,.656),loom),vec3f(.817,.251,.175),heat);
  let horizon=mix(vec3f(.729,.943,.991),vec3f(1.,.945,.755),loom);
  let fog=1.-exp(-dist*climate.z*(1.+loom*mist*.95)*(1.-.23*coast));
  let tinted=fogColor+optic.x*vec3f(.082,-.036,.059)+optic.y*vec3f(.367,.011,-.21);
  let rimLight=horizon+optic.x*vec3f(.192,-.035,-.048)+optic.y*vec3f(.143,-.11,-.23);
  // Over hot water, cooler spray tempers the dry ochre in the lower air.
  let spray=coast*heat*(1.-smoothstep(.4,1.94,dist*climate.z));
  let base=mix(tinted,vec3f(.22,.79,.84),.83*spray);
  let haze=mix(base,rimLight,clamp(.45*fog+sundust*.55,0.,1.));
  return vec4f(haze*mix(vec3f(.24,.31,.52),vec3f(1.),climate.y),fog);
}
fn returnLight(amount:f32,optic:vec4f) -> vec3f {
  let deep=vec3f(.012,.071,.25)+optic.z*vec3f(.016,.03,-.112)+optic.w*vec3f(.018,.041,.067);
  let high=vec3f(.019,.729,.77)+optic.z*vec3f(.307,.084,-.217)+optic.w*vec3f(.083,.039,.127);
  let a=clamp(amount,0.,1.);
  let turquoise=vec3f(.008,.272,.571)+optic.z*vec3f(.028,.168,-.238)+optic.w*vec3f(.032,.086,.091);
  return mix(mix(deep,turquoise,smoothstep(.04,.51,a)),high,smoothstep(.38,1.,a));
}
fn transmission(lengthM:f32,optic:vec4f) -> vec3f {
  let extinction=vec3f(.034,.016,.013)+optic.z*vec3f(.004,.009,.014)+optic.w*vec3f(-.003,.003,-.003);
  return exp(-lengthM*extinction);
}
`
