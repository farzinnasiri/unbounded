// Shared by the compute atlas, depth and terrain colour. The
// coefficients and triangular interpolation match core/surface.ts.
export const fractureField = `
fn strainAt(ij:vec2i,seed:u32)->f32{
 let c=bitcast<vec2u>(ij);
 var w=seed^(c.x*0x1635d1b3u)^(c.y*0xd8163841u);
 w=(w^(w>>16u))*0x7feb352du;
 w=(w^(w>>15u))*0x846ca68bu;
 return f32(w^(w>>16u))*4.656612873077393e-10-1.;
}
fn stressAt(uv:vec2f,seed:u32)->f32{
 let cell=vec2i(floor(uv));
 let f=fract(uv);
 let side=select(vec2i(0,1),vec2i(1,0),f.x>f.y);
 return strainAt(cell,seed)*(1.-max(f.x,f.y)) + strainAt(cell+side,seed)*abs(f.x-f.y) + strainAt(cell+vec2i(1,1),seed)*min(f.x,f.y);
}
fn coolingJoints(xz:vec2f,seed:u32)->vec3f{
 let x=xz.x;
 let z=xz.y;
 let vein=stressAt(vec2f(.0097*x+.0053*z,.0141*z-.0043*x),seed+83u);
 let chip=stressAt(vec2f(.0223*x-.019*z,.0281*z+.0218*x),seed+84u);
 let cut=abs(vein+.184*chip);
 let branch=1.47*abs(chip)+.089+.156*abs(vein);
 return vec3f(min(cut,branch),vein,chip);
}
`
