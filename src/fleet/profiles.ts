import {canonicalIp,isAllowedDestination} from "../security/destination";
import {HttpError} from "../portal/accounts";

// A starting set of hostname suffixes, not a claim of packet-level detection.
// Keep unrelated publisher properties and shared CDNs out of this list.
export const gameCatalog=[
  ["Mobile Legends: Bang Bang","mobilelegends.com"],
  ["PUBG Mobile","pubgmobile.com"],
  ["Free Fire","freefiremobile.com","ff.garena.com"],
  ["Honor of Kings","honorofkings.com"],
  ["Arena of Valor","arenaofvalor.com"],
  ["Call of Duty: Mobile","codm.com","codm.garena.com"],
  ["Roblox","roblox.com","rbxinfra.net"],
  ["Minecraft","minecraft.net","minecraftservices.com"],
  ["Clash of Clans","clashofclans.com"],
  ["Clash Royale","clashroyaleapp.com","clashroyale.com"],
  ["Brawl Stars","brawlstarsgame.com","brawlstars.com"],
  ["Hay Day","haydaygame.com","hayday.com"],
  ["Genshin Impact","genshinimpact.com","genshin.hoyoverse.com","dispatchosglobal.yuanshen.com"],
  ["Honkai: Star Rail","honkaistarrail.com","hsr.hoyoverse.com"],
  ["Honkai Impact 3rd","honkaiimpact3.com"],
  ["Zenless Zone Zero","zenlesszonezero.com","zenless.hoyoverse.com"],
  ["Wild Rift","wildrift.leagueoflegends.com"],
  ["Teamfight Tactics","teamfighttactics.com","teamfighttactics.leagueoflegends.com"],
  ["Pokémon GO","pokemongo.com","pokemongolive.com","pgorelease.nianticlabs.com"],
  ["Stumble Guys","stumbleguys.com"]
] as const;

export type GameMode="off"|"auto"|"manual";
export type Profile="game"|"payment";
export interface Profiles{
  games:GameMode;
  gameTarget:string;
  gameRules:string[];
  paymentContainer:boolean;
}
export const baseProfiles:Profiles={games:"off",gameTarget:"auto",gameRules:[],paymentContainer:true};
const normalize=(s:string)=>s.trim().toLowerCase().replace(/\.$/,"");
const matches=(host:string,suffix:string)=>host===suffix||host.endsWith("."+suffix);
const payments=["khpay.site","payway.com.kh"];
export function paymentHost(address:string){
  const host=normalize(address);
  return payments.some(s=>matches(host,s));
}
const builtins=gameCatalog.flatMap(([, ...domains])=>domains);
function invalid(message:string):never{throw new HttpError(400,message)}
export function readProfiles(raw:Record<string,unknown>):Profiles{
  const {games="off",gameTarget="auto",gameRules=[],paymentContainer=true}=raw;
  if(games!=="off"&&games!=="manual"&&games!=="auto")invalid("Choose a gaming mode.");
  if(typeof gameTarget!=="string"||!/^(auto|container|[a-f0-9]{24})$/.test(gameTarget))
    invalid("Choose a relay for games.");
  if(typeof paymentContainer!=="boolean")invalid("Choose a payment routing option.");
  if(!Array.isArray(gameRules)||gameRules.length>32)invalid("Add up to 32 game addresses.");
  const clean=gameRules.map(item=>{
    if(typeof item!=="string")invalid("Invalid game address.");
    const name=normalize(item),ip=canonicalIp(name);
    if(!isAllowedDestination(name,443)||(!ip&&(!/\.[a-z]{2,}$/.test(name)||
      /^(co|com|org|net|gov|edu|ac)\.[a-z]{2}$/.test(name)||new URL("https://"+name).hostname!==name))||
      payments.some(d=>matches(name,d)))invalid("Use a game hostname or public IP without a port, URL or wildcard.");
    return ip??name;
  });
  return {games,gameTarget,gameRules:[...new Set(clean)],paymentContainer};
}

export function classifyHost(policy:Profiles,address:string):Profile|undefined{
  const host=normalize(address);
  if(paymentHost(host))return policy.paymentContainer?"payment":undefined;
  if(policy.games==="off")return;
  const ip=canonicalIp(host);
  if(ip)return policy.gameRules.includes(ip)?"game":undefined;
  if(policy.gameRules.some(s=>!canonicalIp(s)&&matches(host,s))||
    policy.games==="auto"&&builtins.some(s=>matches(host,s)))return "game";
}
