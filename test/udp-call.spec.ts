import {env} from "cloudflare:workers";
import {expect,it} from "vite-plus/test";
import {serve,relayFrame} from "../src/network/gateway";
import schema from "../schema.sql?raw";

it.each(["UDP","XUDP"])("carries a voice-sized %s stream across cold setup and a real D1 lease renewal",async(mode)=>{
  const xudp=mode==="XUDP";
  const command=xudp?3:2;
  const size=xudp?176:162;
  const frame=(n:number,reply=false)=>{
    const bytes=new Uint8Array(size).fill(n & 255);
    if(xudp)bytes.set([0,12,0,0,n===0&&!reply?1:2,1,2,13,150,1,8,8,8,8]);
    bytes.set([0,160,n>>8,n&255],size-162);
    return bytes;
  };
  const db=env.PORTAL_DB;
  const statements=schema.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|DROP VIEW|$)/).filter(Boolean);
  await db.batch(statements.map(s=>db.prepare(s)));
  const uuid=xudp?"11111111-1111-1111-1111-111111111111":"00000000-0000-0000-0000-000000000000";
  await db.prepare("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES (?,'Call',unixepoch())").bind(mode).run();
  await db.prepare("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES (?,?,'trial',unixepoch()+300)").bind(mode,uuid).run();

  const [device,server]=Object.values(new WebSocketPair());
  const [worker,echo]=Object.values(new WebSocketPair());
  device.binaryType=echo.binaryType="arraybuffer";
  device.accept();echo.accept();
  const key="ab".repeat(16);
  let first=true;
  // Simulate a private VLESS peer. Split the length prefix across WebSocket
  // frames as well as accepting multiple datagrams in one frame.
  echo.addEventListener("message",event=>{
    const bytes=new Uint8Array(event.data as ArrayBuffer);
    if(first){
      expect(bytes).toEqual(relayFrame(key,"8.8.8.8",3478,command));
      first=false;
      echo.send(new Uint8Array([0,0]));
    } else {
      if(xudp)bytes[4]=2; // Server replies always use Keep with the source address.
      echo.send(bytes.subarray(0,1));
      echo.send(bytes.subarray(1));
    }
  });
  const count=1600,burst=180;
  const received=new Uint8Array(2+count*size);
  let offset=0;
  const complete=Promise.withResolvers<void>();
  device.addEventListener("message",event=>{
    const bytes=new Uint8Array(event.data as ArrayBuffer);
    received.set(bytes,offset);
    offset+=bytes.length;
    if(offset===received.length)complete.resolve();
  });
  const stub={async fetch(){
    await new Promise(resolve=>setTimeout(resolve,100));
    return new Response(null,{status:101,webSocket:worker,headers:{"X-Relay-Key":key}});
  }};
  const session=serve(server,db,"192.0.2.1",()=>stub as unknown as ReturnType<Parameters<typeof serve>[3]>);
  const header=relayFrame(uuid.replaceAll("-",""),"8.8.8.8",3478,command);
  const firstPacket=new Uint8Array(header.length+size);
  firstPacket.set(header);
  firstPacket.set(frame(0),header.length);
  device.send(firstPacket);
  for(let i=1;i<burst;i++)device.send(frame(i));
  let index=burst;
  const timer=setInterval(()=>{
    if(index<count)device.send(frame(index++));
    if(index===count)clearInterval(timer);
  },22);
  try{
    await Promise.race([complete.promise,session]);
    expect(offset).toBe(received.length);
    const expected=new Uint8Array(received.length);
    for(let i=0;i<count;i++)expected.set(frame(i,true),2+i*size);
    expect(received.every((b,i)=>b===expected[i])).toBe(true);
  }finally{
    clearInterval(timer);
    device.close();
    await session;
  }
  const usage=await db.prepare("SELECT count(*) AS leases, count(spent) AS settled, sum(spent) AS total FROM vpn_leases WHERE uuid=?")
    .bind(uuid).first<{leases:number;settled:number;total:number}>();
  expect(usage!.leases).toBeGreaterThan(1);
  expect(usage!.settled).toBe(usage!.leases);
  expect(usage!.total).toBe(count*size*2+2);
},50000);
