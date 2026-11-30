import {createRemoteJWKSet,jwtVerify} from "jose";
import type {Env} from "./types";
const jwksByIssuer=new Map<string,ReturnType<typeof createRemoteJWKSet>>();
function settings(env:Env):{issuer:string;audience:string}|null{
 const domain=env.ACCESS_TEAM_DOMAIN?.trim().replace(/^https?:\/\//,"").replace(/\/$/,"");
 const audience=env.ACCESS_AUD?.trim();if(!domain||!audience||domain.includes("/")||domain.includes(" "))return null;
 return{issuer:`https://${domain}`,audience};
}
export function isAccessConfigured(env:Env):boolean{return settings(env)!==null}
export async function authenticateAccess(request:Request,env:Env):Promise<{subject:string}|null>{
 const config=settings(env);if(!config)return null;
 const token=request.headers.get("Cf-Access-Jwt-Assertion");if(!token)return null;
 try{
  let jwks=jwksByIssuer.get(config.issuer);
  if(!jwks){jwks=createRemoteJWKSet(new URL("/cdn-cgi/access/certs",config.issuer));jwksByIssuer.set(config.issuer,jwks)}
  const {payload}=await jwtVerify(token,jwks,{issuer:config.issuer,audience:config.audience,algorithms:["RS256"]});
  return typeof payload.sub==="string"&&payload.sub?{subject:payload.sub}:null;
 }catch{return null}
}
