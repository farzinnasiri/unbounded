// The same suspended material filters light along every submerged ray.
// Green light survives furthest in eroded estuaries. A mineral basin
// preserves a longer blue path and a short violet surface reflection.
export const waterLight = `
// Distance to the edge of the streamed map is horizontal. The seabed,
// dry rock, and transparent sheet must all disappear at the same range.
fn mapEdge(delta:vec2f,rangeM:f32) -> f32 {
  return smoothstep(.59,.947,length(delta)/rangeM);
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
