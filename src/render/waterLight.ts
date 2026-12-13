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
  let fogColor=mix(mix(vec3f(.163,.714,.914),vec3f(.102,.553,.701),loom),vec3f(.817,.251,.175),heat);
  let horizon=mix(vec3f(.729,.943,.991),vec3f(1.,.945,.755),loom);
  let fog=1.-exp(-dist*climate.z*(1.+loom*mist*1.6)*(1.-.23*coast));
  let tinted=fogColor+optic.x*vec3f(.42,-.22,.017)+optic.y*vec3f(.481,.016,-.345);
  let rimLight=horizon+optic.x*vec3f(.226,-.155,-.069)+optic.y*vec3f(.143,-.11,-.23);
  // Over hot water, cooler spray tempers the dry ochre in the lower air.
  let spray=coast*heat*(1.-smoothstep(.4,1.94,dist*climate.z));
  let base=mix(tinted,vec3f(.22,.79,.84),.83*spray);
  let haze=mix(base,rimLight,clamp(.45*fog+sundust*.55,0.,1.));
  return vec4f(haze*mix(vec3f(.24,.31,.52),vec3f(1.),climate.y),fog);
}
fn returnLight(amount:f32,optic:vec4f) -> vec3f {
  let deep=vec3f(.012,.103,.288)+optic.z*vec3f(.004,.047,-.124)+optic.w*vec3f(.107,-.034,.081);
  let high=vec3f(.037,.706,.684)+optic.z*vec3f(.218,.12,-.236)+optic.w*vec3f(.171,-.194,.261);
  return mix(deep,high,clamp(amount,0.,1.));
}
fn transmission(lengthM:f32,optic:vec4f) -> vec3f {
  let extinction=vec3f(.061,.018,.012)+optic.z*vec3f(.01,.006,.02)+optic.w*vec3f(-.009,.013,-.003);
  return exp(-lengthM*extinction);
}
`
